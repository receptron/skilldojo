import type { Config, Source } from "./config.ts";
import { own } from "./names.ts";

export type SourceState = "on" | "off" | "partial";
export type TreeSkill = { name: string; enabled: boolean; as?: string };
export type TreeSource = {
  name: string;
  kind: Source["kind"];
  location: string;
  state: SourceState;
  enabledCount: number;
  skills: TreeSkill[];
};

export const isSkillEnabled = (source: Source, skill: string): boolean =>
  source.enabled && own(source.skills, skill)?.enabled === true;

const stateOf = (source: Source, enabledCount: number, total: number): SourceState => {
  if (!source.enabled || enabledCount === 0) return "off";
  return enabledCount === total ? "on" : "partial";
};

const treeSkill = (source: Source, name: string): TreeSkill => {
  const as = own(source.skills, name)?.as;
  return as === undefined
    ? { name, enabled: isSkillEnabled(source, name) }
    : { name, enabled: isSkillEnabled(source, name), as };
};

const treeSource = (name: string, source: Source): TreeSource => {
  const skills = Object.keys(source.lastScan)
    .sort()
    .map((skill) => treeSkill(source, skill));
  const enabledCount = skills.filter((skill) => skill.enabled).length;
  const state = stateOf(source, enabledCount, skills.length);
  return { name, kind: source.kind, location: source.location, state, enabledCount, skills };
};

export const buildTree = (config: Config): TreeSource[] =>
  Object.entries(config.sources)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, source]) => treeSource(name, source));
