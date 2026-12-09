import type { Config, Source } from "./config.ts";
import { outputKey } from "./manifest.ts";
import { own } from "./names.ts";
import { isSkillEnabled } from "./tree.ts";

export type Written = { key: string; name: string; on: boolean };

const writtenBy = (sourceName: string, source: Source): Written[] =>
  Object.keys(source.lastScan).map((skill) => ({
    key: `${sourceName}/${skill}`,
    name: own(source.skills, skill)?.as ?? skill,
    on: isSkillEnabled(source, skill),
  }));

export const writtenNames = (config: Config): Written[] =>
  Object.entries(config.sources).flatMap(([sourceName, source]) => writtenBy(sourceName, source));

export const sameWrittenName = (a: string, b: string): boolean => outputKey(a) === outputKey(b);
