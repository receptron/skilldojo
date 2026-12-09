import type { Config, Source } from "./config.ts";
import { own } from "./names.ts";

export type SourceState = "on" | "off" | "partial";
export type TreeSkill = { name: string; enabled: boolean; as?: string; pulledBy?: string[] };
export type PulledIn = ReadonlyMap<string, readonly string[]>;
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

const treeSkill = (source: Source, name: string, pulledBy: readonly string[] = []): TreeSkill => {
  const as = own(source.skills, name)?.as;
  return {
    name,
    enabled: isSkillEnabled(source, name),
    ...(as === undefined ? {} : { as }),
    ...(pulledBy.length === 0 ? {} : { pulledBy: [...pulledBy] }),
  };
};

const pulledFrom = (name: string, pulled: PulledIn): string[] =>
  [...pulled.keys()].filter((key) => key.startsWith(`${name}/`)).map((key) => key.slice(name.length + 1));

const treeSource = (name: string, source: Source, pulled: PulledIn): TreeSource => {
  const skills = [...new Set([...Object.keys(source.lastScan), ...pulledFrom(name, pulled)])]
    .sort()
    .map((skill) => treeSkill(source, skill, pulled.get(`${name}/${skill}`)));
  const enabledCount = skills.filter((skill) => skill.enabled).length;
  const state = stateOf(source, enabledCount, skills.length);
  return { name, kind: source.kind, location: source.location, state, enabledCount, skills };
};

export const buildTree = (config: Config, pulled: PulledIn = new Map()): TreeSource[] =>
  Object.entries(config.sources)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, source]) => treeSource(name, source, pulled));
