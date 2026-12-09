import { posix } from "node:path";
import type { Source } from "./config.ts";

export type Wanted = { name: string; as?: string };

export type Origin = {
  name: string;
  kind: Source["kind"];
  location: string;
  ref?: string;
  skillsDir: string;
  only?: Wanted[];
};

export type Planned = { origins: Origin[]; skipped: string[] };

export const relativeDir = (value: string): string | null => {
  const normalized = posix.normalize(value.replaceAll("\\", "/")).replace(/\/+$/, "");
  if (normalized === "." || normalized === "") return "";
  if (normalized.startsWith("/") || normalized === ".." || normalized.startsWith("../")) return null;
  return normalized;
};

export const joinDir = (...parts: string[]): string =>
  relativeDir(posix.join(...parts.map((part) => part || "."))) ?? "";

const settingOf = (wanted: Wanted | undefined): Source["skills"][string] =>
  wanted?.as === undefined ? { enabled: wanted !== undefined } : { enabled: true, as: wanted.as };

export const importedSkills = (source: Source, only: readonly Wanted[] | undefined): Source["skills"] => {
  if (only === undefined) return source.skills;
  const byName = new Map(only.map((wanted) => [wanted.name, wanted]));
  return Object.fromEntries(Object.keys(source.lastScan).map((name) => [name, settingOf(byName.get(name))]));
};

export const missingWanted = (source: Source, only: readonly Wanted[] | undefined): string[] =>
  (only ?? []).map((wanted) => wanted.name).filter((name) => !Object.hasOwn(source.lastScan, name));
