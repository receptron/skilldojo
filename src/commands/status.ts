import { sharedNames } from "../core/loaded.ts";
import { outputState } from "../core/output.ts";
import { buildTree } from "../core/tree.ts";
import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { readOwner } from "../io/owned.ts";
import { gatherStandalone } from "../io/loaded.ts";
import { linkedNames, loadLinks } from "../io/links.ts";
import { linksCurrent, type Link } from "../core/layout.ts";
import type { OutputState } from "../core/output.ts";
import type { OutputOwner } from "../io/owned.ts";
import type { Config } from "../core/config.ts";
import { configPath, outputDir } from "../io/paths.ts";
import { output, type Command } from "./context.ts";
import type { ApplyPlan } from "../core/plan.ts";
import { currentPlan, linksDir, planWarnings, pluginCopies, wantedLinks } from "./plan.ts";

const STATE_TEXT = {
  "not-applied": "not written yet",
  current: "up to date",
  stale: 'behind the config: run "skllz apply"',
};

const skillsOnLine = (plan: ApplyPlan): string => {
  const pulled = plan.copies.filter((copy) => copy.pulledBy.length > 0).length;
  const pulledText = pulled === 0 ? "" : ` (${pulled} pulled in by others)`;
  const filesText = plan.files.length === 0 ? "" : `, ${plan.files.length} declared file(s)`;
  return `skills on: ${plan.copies.length}${pulledText}${filesText}`;
};

const pluginState = (owner: OutputOwner, config: Config, plan: ApplyPlan): OutputState => {
  const copies = pluginCopies(plan);
  if (copies.length === 0) return owner.kind === "ours" ? "stale" : "current";
  return outputState(owner.kind === "ours" ? owner.applied : null, config.plugin.name, { ...plan, copies });
};

const linkState = (wanted: readonly Link[], recorded: readonly Link[]): OutputState => {
  if (linksCurrent(wanted, recorded)) return "current";
  return recorded.length === 0 ? "not-applied" : "stale";
};

const combined = (states: readonly OutputState[], wrote: boolean): OutputState => {
  if (states.every((state) => state === "current")) return "current";
  return wrote ? "stale" : "not-applied";
};

const stateOf = async (home: string, config: Config, plan: ApplyPlan, owner: OutputOwner) => {
  if (owner.kind === "foreign" && pluginCopies(plan).length > 0) return "foreign";
  const recorded = await loadLinks(home);
  const wrote = owner.kind === "ours" || recorded.length > 0;
  return combined([pluginState(owner, config, plan), linkState(wantedLinks(home, config, plan), recorded)], wrote);
};

const linkLine = (config: Config, plan: ApplyPlan): string[] =>
  config.plugin.layout === "links"
    ? [`links: ${plan.copies.length - pluginCopies(plan).length} skill(s) in ${linksDir(config)}`]
    : [];

const statusLocked: Command = async (context) => {
  const config = await loadConfig(context.home);
  const plan = await currentPlan(context.home, config);
  const outDir = outputDir(config.plugin.outDir);
  const owner = await readOwner(outDir);
  const seen = await gatherStandalone(await linkedNames(context.home));
  const state = await stateOf(context.home, config, plan, owner);
  const sources = buildTree(config).map(({ name, kind, state: sourceState, enabledCount, skills }) => ({
    name,
    kind,
    state: sourceState,
    on: enabledCount,
    total: skills.length,
  }));
  const lines = [
    `config: ${configPath(context.home)}`,
    `plugin: ${config.plugin.name} -> ${outDir} (${state === "foreign" ? "folder exists and is not skllz's" : STATE_TEXT[state]})`,
    ...linkLine(config, plan),
    skillsOnLine(plan),
    ...sources.map(
      (source) => `  ${source.name}: ${source.on}/${source.total} on${source.state === "off" ? " (source off)" : ""}`,
    ),
  ];
  return output(
    {
      config: configPath(context.home),
      plugin: config.plugin.name,
      outDir,
      output: state,
      skillsOn: plan.copies.length,
      sources,
    },
    lines,
    [
      ...plan.errors,
      ...(await planWarnings(config, plan, false)),
      ...seen.warnings,
      ...sharedNames(plan.copies, seen.elsewhere),
    ],
    plan.notes,
  );
};

export const status: Command = (context, args) => withLock(context.home, () => statusLocked(context, args));
