import type { Config } from "./config.ts";
import { own } from "./names.ts";
import { buildPlan, type ApplyPlan } from "./plan.ts";
import { skillKey, type ScannedSkill } from "./scanned.ts";

export type TuiView = {
  pulled: ReadonlyMap<string, string[]>;
  shared: ReadonlyMap<string, string[]>;
  renamed: ReadonlyMap<string, string>;
};

const inEnabledSources = (config: Config, scanned: readonly ScannedSkill[]): ScannedSkill[] =>
  scanned.filter((item) => own(config.sources, item.source)?.enabled === true);

const pulledOf = (plan: ApplyPlan): Map<string, string[]> =>
  new Map(plan.copies.filter((copy) => copy.pulledBy.length > 0).map((copy) => [skillKey(copy), copy.pulledBy]));

const sharedOf = (plan: ApplyPlan): Map<string, string[]> =>
  new Map(
    plan.collisions.flatMap((collision) =>
      collision.from.map((key): [string, string[]] => [key, collision.from.filter((other) => other !== key).sort()]),
    ),
  );

export const viewOf = (config: Config, scanned: readonly ScannedSkill[]): TuiView => {
  const plan = buildPlan(config, inEnabledSources(config, scanned));
  return {
    pulled: pulledOf(plan),
    shared: sharedOf(plan),
    renamed: new Map(plan.renamed.map((item) => [item.key, item.to])),
  };
};
