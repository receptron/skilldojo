import { withSource, type Config, type Source } from "./config.ts";
import { own } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";

export type Target = { source: string; skill?: string };

export const parseTarget = (text: string): Result<Target> => {
  const [source, skill, ...rest] = text.split("/");
  if (!source || skill === "" || rest.length > 0) return fail(`expected <source> or <source>/<skill>, got "${text}"`);
  return ok(skill === undefined ? { source } : { source, skill });
};

export const knownSkill = (source: Source, skill: string): boolean =>
  Object.hasOwn(source.lastScan, skill) || Object.hasOwn(source.skills, skill);

const knownSkills = (source: Source): string[] => [
  ...new Set([...Object.keys(source.lastScan), ...Object.keys(source.skills)]),
];

const allOff = (source: Source): Source["skills"] =>
  Object.fromEntries(knownSkills(source).map((skill) => [skill, { ...own(source.skills, skill), enabled: false }]));

const switchSkill = (source: Source, skill: string, enabled: boolean): Source => {
  const skills = enabled && !source.enabled ? allOff(source) : source.skills;
  return {
    ...source,
    enabled: enabled || source.enabled,
    skills: { ...skills, [skill]: { ...own(skills, skill), enabled } },
  };
};

export const sourceNamed = (config: Config, name: string): Result<Source> => {
  const source = own(config.sources, name);
  return source
    ? ok(source)
    : fail(`no source named "${name}" (known: ${Object.keys(config.sources).sort().join(", ") || "none"})`);
};

export const toggle = (config: Config, target: Target, enabled: boolean): Result<Config> => {
  const found = sourceNamed(config, target.source);
  if (!found.ok) return found;
  const source = found.value;
  if (target.skill === undefined) return ok(withSource(config, target.source, { ...source, enabled }));
  if (!knownSkill(source, target.skill)) return fail(`source "${target.source}" has no skill "${target.skill}"`);
  return ok(withSource(config, target.source, switchSkill(source, target.skill, enabled)));
};
