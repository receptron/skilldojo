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
import { loadLinks, takenNames } from "../io/links.ts";
import type { Link } from "../core/layout.ts";
import { outputKey } from "../core/manifest.ts";
import path from "node:path";

export const rootOf =
  (home: string, config: Config) =>
  (name: string): string => {
    const source = config.sources[name];
    return source === undefined ? name : sourceRoot(home, name, source);
  };

export const linksDir = (config: Config): string => path.dirname(outputDir(config.plugin.outDir));

const takenFor = async (home: string, config: Config): Promise<Set<string>> => {
  if (config.plugin.layout !== "links") return new Set();
  const taken = await takenNames(linksDir(config), await loadLinks(home));
  return new Set([...taken, outputKey(path.basename(outputDir(config.plugin.outDir)))]);
};

const factsFor = async (home: string, config: Config, scanned: readonly ScannedSkill[]): Promise<Facts> => {
  const { selected } = resolveClosure(config, scanned);
  return {
    entries: await inspectEntries(requestsOf(selected), rootOf(home, config)),
    commands: await commandsOnPath(commandsOf(selected)),
    taken: await takenFor(home, config),
  };
};

export const wantedLinks = (home: string, config: Config, plan: ApplyPlan): Link[] =>
  plan.copies
    .filter((copy) => copy.via === "link")
    .map((copy) => ({
      name: copy.to,
      target: path.resolve(rootOf(home, config)(copy.source), ...copy.dir.split("/")),
      source: copy.source,
      skill: copy.skill,
    }));

export const pluginCopies = (plan: ApplyPlan): ApplyPlan["copies"] =>
  plan.copies.filter((copy) => copy.via === "plugin");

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
