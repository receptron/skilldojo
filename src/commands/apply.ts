import type { Config } from "../core/config.ts";
import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { pendingRecovery, recoverOutput, writeOutput } from "../io/output.ts";
import { readOwner } from "../io/owned.ts";
import { outputDir } from "../io/paths.ts";
import { SkllzError } from "../errors.ts";
import { output, type Command, type CommandOutput, type Context } from "./context.ts";
import type { ApplyPlan, Collision, FileCopy } from "../core/plan.ts";
import { currentPlan, planWarnings, rootOf } from "./plan.ts";

const listed = (collisions: readonly Collision[]): string =>
  collisions.map((collision) => `${collision.to} (${collision.from.join(", ")})`).join("; ");

const blockersOf = (plan: ApplyPlan): string[] => [
  ...(plan.collisions.length === 0
    ? []
    : [
        `two skills would share a name: ${listed(plan.collisions)}. Turn one off, or give one another name with "skllz rename <source>/<skill> <new-name>"`,
      ]),
  ...(plan.conflicts.length === 0
    ? []
    : [`two different things would be written to one path: ${listed(plan.conflicts)}. Turn one of the skills off`]),
  ...plan.errors,
];

const declaredLines = (files: readonly FileCopy[]): string[] =>
  [...Map.groupBy(files, (file) => `${file.source}\0${file.entry}`).values()].flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    const count = first.entry.endsWith("/") ? ` (${group.length} file(s))` : "";
    return [`  ${first.entry}  <- ${first.source}/${first.entryFrom}${count}`];
  });

const planLines = (plan: ApplyPlan): string[] => [
  ...plan.copies.map(
    (copy) =>
      `  ${copy.to}  <- ${copy.source}/${copy.skill}${copy.pulledBy.length === 0 ? "" : ` (needed by ${copy.pulledBy.join(", ")})`}`,
  ),
  ...declaredLines(plan.files),
];

const written = (plan: ApplyPlan): string =>
  `${plan.copies.length} skill(s)${plan.files.length === 0 ? "" : ` and ${plan.files.length} file(s)`}`;

export type PreparedApply = { config: Config; plan: ApplyPlan; outDir: string; warnings: string[]; notes: string[] };

export const prepareApply = async (context: Context, config: Config): Promise<PreparedApply> => {
  const plan = await currentPlan(context.home, config);
  const blockers = blockersOf(plan);
  if (blockers.length > 0) throw new SkllzError(blockers.join("\n"));
  const outDir = outputDir(config.plugin.outDir);
  const recovered = context.options.dryRun ? await pendingRecovery(outDir) : await recoverOutput(outDir);
  const owner = await readOwner(outDir);
  if (owner.kind === "foreign")
    throw new SkllzError(`${outDir} exists and was not written by skllz; refusing to replace it`);
  const warnings = [...recovered, ...(context.options.yes ? [] : await planWarnings(config, plan, true))];
  const notes = context.options.yes ? [] : plan.notes;
  return { config, plan, outDir, warnings, notes };
};

const dataOf = (prepared: PreparedApply, dryRun: boolean) => ({
  plugin: prepared.config.plugin.name,
  outDir: prepared.outDir,
  dryRun,
  plan: prepared.plan,
});

export const previewOutput = (prepared: PreparedApply): CommandOutput =>
  output(
    dataOf(prepared, true),
    [`would write ${written(prepared.plan)} to ${prepared.outDir}`, ...planLines(prepared.plan)],
    prepared.warnings,
    prepared.notes,
  );

export const writePrepared = async (context: Context, prepared: PreparedApply): Promise<CommandOutput> => {
  const { config, plan, outDir } = prepared;
  await writeOutput(outDir, config.plugin.name, plan, rootOf(context.home, config));
  const loaded = `Claude Code loads it in the next session as ${config.plugin.name}@skills-dir`;
  return output(
    dataOf(prepared, false),
    [`wrote ${written(plan)} to ${outDir}`, loaded],
    prepared.warnings,
    prepared.notes,
  );
};

const applyLocked: Command = async (context) => {
  const prepared = await prepareApply(context, await loadConfig(context.home));
  return context.options.dryRun ? previewOutput(prepared) : writePrepared(context, prepared);
};

export const apply: Command = (context, args) => withLock(context.home, () => applyLocked(context, args));
