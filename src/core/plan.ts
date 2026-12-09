import type { Config } from "./config.ts";
import { own } from "./names.ts";
import { isSkillEnabled } from "./tree.ts";

export type ScannedSkill = { source: string; skill: string; dir: string; hash: string; text: string };
export type Copy = { source: string; skill: string; dir: string; hash: string; to: string };
export type Collision = { to: string; from: string[] };
export type Reference = { to: string; paths: string[] };
export type ApplyPlan = { copies: Copy[]; collisions: Collision[]; references: Reference[]; missing: string[] };

const PLUGIN_ROOT_REFERENCE = /\$\{CLAUDE_PLUGIN_ROOT\}[^\s"'`)\]]*/g;

export const pluginRootReferences = (text: string): string[] =>
  [...new Set(text.match(PLUGIN_ROOT_REFERENCE) ?? [])].sort();

const isEnabled = (config: Config, scanned: ScannedSkill): boolean => {
  const source = own(config.sources, scanned.source);
  return source !== undefined && isSkillEnabled(source, scanned.skill);
};

const outputName = (config: Config, scanned: ScannedSkill): string =>
  own(config.sources, scanned.source)?.skills[scanned.skill]?.as ?? scanned.skill;

const collisionsOf = (copies: readonly Copy[]): Collision[] => {
  const byName = Map.groupBy(copies, (copy) => copy.to);
  return [...byName.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([to, group]) => ({ to, from: group.map((copy) => `${copy.source}/${copy.skill}`) }));
};

const missingOf = (config: Config, scanned: readonly ScannedSkill[]): string[] => {
  const found = new Set(scanned.map((item) => `${item.source}/${item.skill}`));
  return Object.entries(config.sources)
    .flatMap(([name, source]) =>
      Object.keys(source.skills)
        .filter((skill) => isSkillEnabled(source, skill))
        .map((skill) => `${name}/${skill}`),
    )
    .filter((key) => !found.has(key))
    .sort();
};

export const buildPlan = (config: Config, scanned: readonly ScannedSkill[]): ApplyPlan => {
  const enabled = scanned.filter((item) => isEnabled(config, item));
  const named = enabled.map((item) => ({ item, to: outputName(config, item) }));
  const copies = named
    .map(({ item, to }) => ({ source: item.source, skill: item.skill, dir: item.dir, hash: item.hash, to }))
    .sort((a, b) => a.to.localeCompare(b.to) || a.source.localeCompare(b.source));
  const references = named
    .map(({ item, to }) => ({ to, paths: pluginRootReferences(item.text) }))
    .filter((reference) => reference.paths.length > 0)
    .sort((a, b) => a.to.localeCompare(b.to));
  return { copies, collisions: collisionsOf(copies), references, missing: missingOf(config, scanned) };
};
