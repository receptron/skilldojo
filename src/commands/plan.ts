import { resolveClosure } from "../core/closure.ts";
import type { Config } from "../core/config.ts";
import { commandsOf, requestsOf, type Facts } from "../core/facts.ts";
import { buildPlan, type ApplyPlan } from "../core/plan.ts";
import type { ScannedSkill } from "../core/scanned.ts";
import { inspectEntries } from "../io/declared.ts";
import { enclosingWorkTree } from "../io/output.ts";
import { commandsOnPath } from "../io/path-lookup.ts";
import { outputDir, sourceRoot } from "../io/paths.ts";
import { scanEnabledSources } from "../io/scan.ts";

export const rootOf =
  (home: string, config: Config) =>
  (name: string): string => {
    const source = config.sources[name];
    return source === undefined ? name : sourceRoot(home, name, source);
  };

const factsFor = async (home: string, config: Config, scanned: readonly ScannedSkill[]): Promise<Facts> => {
  const { selected } = resolveClosure(config, scanned);
  return {
    entries: await inspectEntries(requestsOf(selected), rootOf(home, config)),
    commands: await commandsOnPath(commandsOf(selected)),
  };
};

export const currentPlan = async (home: string, config: Config): Promise<ApplyPlan> => {
  const scanned = await scanEnabledSources(home, config);
  return buildPlan(config, scanned, await factsFor(home, config, scanned));
};

const referenceSummary = (plan: ApplyPlan): string[] =>
  plan.references.length === 0
    ? []
    : [
        `${plan.references.length} skill(s) refer to plugin files that are not copied; "skllz apply --dry-run" lists them`,
      ];

export const planWarnings = async (config: Config, plan: ApplyPlan, detailed: boolean): Promise<string[]> => {
  const workTree = await enclosingWorkTree(outputDir(config.plugin.outDir));
  return [
    ...(workTree === null
      ? []
      : [`the output folder is inside the git work tree ${workTree}; its files will show there as untracked`]),
    ...plan.missing.map((key) => `${key} is on but no longer exists in its source`),
    ...plan.warnings,
    ...(detailed
      ? plan.references.map((ref) => `${ref.to} refers to plugin files that are not copied: ${ref.paths.join(", ")}`)
      : referenceSummary(plan)),
  ];
};
