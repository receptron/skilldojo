import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { pendingRecovery, recoverOutput, writeOutput } from "../io/output.ts";
import { readOwner } from "../io/owned.ts";
import { outputDir } from "../io/paths.ts";
import { SkllzError } from "../errors.ts";
import { output, type Command } from "./context.ts";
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

const applyLocked: Command = async (context) => {
  const config = await loadConfig(context.home);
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
  const data = { plugin: config.plugin.name, outDir, dryRun: context.options.dryRun, plan };
  if (context.options.dryRun)
    return output(data, [`would write ${written(plan)} to ${outDir}`, ...planLines(plan)], warnings, notes);
  await writeOutput(outDir, config.plugin.name, plan, rootOf(context.home, config));
  const loaded = `Claude Code loads it in the next session as ${config.plugin.name}@skills-dir`;
  return output(data, [`wrote ${written(plan)} to ${outDir}`, loaded], warnings, notes);
};

export const apply: Command = (context, args) => withLock(context.home, () => applyLocked(context, args));
