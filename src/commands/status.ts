import { outputState } from "../core/output.ts";
import { buildTree } from "../core/tree.ts";
import { loadConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { readOutputOwner } from "../io/output.ts";
import { configPath, outputDir } from "../io/paths.ts";
import { output, type Command } from "./context.ts";
import { currentPlan, planWarnings } from "./plan.ts";

const STATE_TEXT = {
  "not-applied": "not written yet",
  current: "up to date",
  stale: 'behind the config: run "skllz apply"',
};

const statusLocked: Command = async (context) => {
  const config = await loadConfig(context.home);
  const plan = await currentPlan(context.home, config);
  const outDir = outputDir(config.plugin.outDir);
  const owner = await readOutputOwner(outDir);
  const state =
    owner.kind === "foreign"
      ? "foreign"
      : outputState(owner.kind === "ours" ? owner.applied : null, config.plugin.name, plan.copies);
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
    `skills on: ${plan.copies.length}`,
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
    await planWarnings(config, plan, false),
  );
};

export const status: Command = (context, args) => withLock(context.home, () => statusLocked(context, args));
