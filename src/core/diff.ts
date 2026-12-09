import type { Source } from "./config.ts";

export type ScanDiff = { appeared: string[]; disappeared: string[]; changed: string[] };

export const diffScans = (
  previous: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string>>,
): ScanDiff => ({
  appeared: Object.keys(current)
    .filter((name) => !Object.hasOwn(previous, name))
    .sort(),
  disappeared: Object.keys(previous)
    .filter((name) => !Object.hasOwn(current, name))
    .sort(),
  changed: Object.keys(current)
    .filter((name) => Object.hasOwn(previous, name) && previous[name] !== current[name])
    .sort(),
});

export const recordScan = (source: Source, current: Readonly<Record<string, string>>, appearedOn: boolean): Source => {
  const unknown = diffScans(source.lastScan, current).appeared.filter((name) => !Object.hasOwn(source.skills, name));
  const added = Object.fromEntries(unknown.map((name) => [name, { enabled: appearedOn }]));
  return { ...source, skills: { ...source.skills, ...added }, lastScan: { ...current } };
};
