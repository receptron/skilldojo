import type { Config } from "../core/config.ts";
import { buildPlan, type ApplyPlan } from "../core/plan.ts";
import { enclosingWorkTree } from "../io/output.ts";
import { outputDir, sourceRoot } from "../io/paths.ts";
import { scanEnabled } from "../io/scan.ts";

export const currentPlan = async (home: string, config: Config): Promise<ApplyPlan> =>
  buildPlan(config, await scanEnabled(home, config));

export const rootOf =
  (home: string, config: Config) =>
  (name: string): string => {
    const source = config.sources[name];
    return source === undefined ? name : sourceRoot(home, name, source);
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
    ...(detailed
      ? plan.references.map((ref) => `${ref.to} refers to plugin files that are not copied: ${ref.paths.join(", ")}`)
      : referenceSummary(plan)),
  ];
};
