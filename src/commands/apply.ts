import type { Config } from "../core/config.ts";
import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { pendingRecovery, recoverOutput, writeOutput } from "../io/output.ts";
import { readOwner, removeOwned } from "../io/owned.ts";
import { applyLinks, loadLinks } from "../io/links.ts";
import { outputDir } from "../io/paths.ts";
import { SkllzError } from "../errors.ts";
import { output, type Command, type CommandOutput, type Context } from "./context.ts";
import type { ApplyPlan, Collision, FileCopy } from "../core/plan.ts";
import { currentPlan, linksDir, planWarnings, pluginCopies, rootOf, wantedLinks } from "./plan.ts";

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

const copyLine = (copy: ApplyPlan["copies"][number]): string => {
  const pulled = copy.pulledBy.length === 0 ? "" : ` (needed by ${copy.pulledBy.join(", ")})`;
  return `  ${copy.to}  <- ${copy.source}/${copy.skill}${pulled}`;
};

const renamedLines = (plan: ApplyPlan): string[] =>
  plan.renamed.map((item) => `${item.key} is written as ${item.to}: ${item.from} is already taken`);

const pluginLines = (plan: ApplyPlan): string[] => [...pluginCopies(plan).map(copyLine), ...declaredLines(plan.files)];

const linkLines = (plan: ApplyPlan): string[] => plan.copies.filter((copy) => copy.via === "link").map(copyLine);

const written = (plan: ApplyPlan): string => {
  const copies = pluginCopies(plan).length;
  return `${copies} skill(s)${plan.files.length === 0 ? "" : ` and ${plan.files.length} file(s)`}`;
};

const linkedCount = (plan: ApplyPlan): number => plan.copies.length - pluginCopies(plan).length;

const summaryLines = (prepared: PreparedApply, dryRun: boolean): string[] => {
  const { plan, outDir } = prepared;
  const dir = linksDir(prepared.config);
  const links =
    linkedCount(plan) === 0 ? [] : [`${dryRun ? "would link" : "linked"} ${linkedCount(plan)} skill(s) into ${dir}`];
  const plugin =
    pluginCopies(plan).length === 0 ? [] : [`${dryRun ? "would write" : "wrote"} ${written(plan)} to ${outDir}`];
  return [...links, ...(dryRun ? linkLines(plan) : []), ...plugin, ...(dryRun ? pluginLines(plan) : [])];
};

export type PreparedApply = { config: Config; plan: ApplyPlan; outDir: string; warnings: string[]; notes: string[] };

export const prepareApply = async (context: Context, config: Config): Promise<PreparedApply> => {
  const plan = await currentPlan(context.home, config);
  const blockers = blockersOf(plan);
  if (blockers.length > 0) throw new SkllzError(blockers.join("\n"));
  const outDir = outputDir(config.plugin.outDir);
  const recovered = context.options.dryRun ? await pendingRecovery(outDir) : await recoverOutput(outDir);
  const owner = await readOwner(outDir);
  if (owner.kind === "foreign" && pluginCopies(plan).length > 0)
    throw new SkllzError(`${outDir} exists and was not written by skllz; refusing to replace it`);
  const warnings = [...recovered, ...(context.options.yes ? [] : await planWarnings(config, plan, true))];
  const notes = [...renamedLines(plan), ...(context.options.yes ? [] : plan.notes)];
  return { config, plan, outDir, warnings, notes };
};

const dataOf = (prepared: PreparedApply, dryRun: boolean) => ({
  plugin: prepared.config.plugin.name,
  outDir: prepared.outDir,
  dryRun,
  plan: prepared.plan,
});

export const previewOutput = (prepared: PreparedApply): CommandOutput =>
  output(dataOf(prepared, true), orNothing(summaryLines(prepared, true)), prepared.warnings, prepared.notes);

const orNothing = (lines: string[]): string[] => (lines.length > 0 ? lines : ["no skill is on; nothing to write"]);

const writePlugin = async (context: Context, prepared: PreparedApply): Promise<string[]> => {
  const { config, plan, outDir } = prepared;
  const copies = pluginCopies(plan);
  if (copies.length === 0) {
    if ((await readOwner(outDir)).kind === "ours") await removeOwned(outDir);
    return [];
  }
  const installs = await writeOutput(outDir, config.plugin.name, { ...plan, copies }, rootOf(context.home, config));
  return [`Claude Code loads it in the next session as ${config.plugin.name}@skills-dir`, ...installs];
};

const writeLinks = async (context: Context, prepared: PreparedApply): Promise<string[]> => {
  const wanted = wantedLinks(context.home, prepared.config, prepared.plan);
  const outcome = await applyLinks(context.home, linksDir(prepared.config), wanted, await loadLinks(context.home));
  return outcome.warnings;
};

export const writePrepared = async (context: Context, prepared: PreparedApply): Promise<CommandOutput> => {
  const loaded = await writePlugin(context, prepared);
  const linkWarnings = await writeLinks(context, prepared);
  return output(
    dataOf(prepared, false),
    orNothing([...summaryLines(prepared, false), ...loaded]),
    [...prepared.warnings, ...linkWarnings],
    prepared.notes,
  );
};

const applyLocked: Command = async (context) => {
  const prepared = await prepareApply(context, await loadConfig(context.home));
  return context.options.dryRun ? previewOutput(prepared) : writePrepared(context, prepared);
};

export const apply: Command = (context, args) => withLock(context.home, () => applyLocked(context, args));
