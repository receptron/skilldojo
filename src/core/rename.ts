import { withSource, type Config, type Source } from "./config.ts";
import { outputKey } from "./manifest.ts";
import { isValidName, NAME_RULE, own } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";
import { knownSkill, sourceNamed, type Target } from "./toggle.ts";
import { isSkillEnabled } from "./tree.ts";

export type Renamed = { config: Config; as: string | null; sharedWithOff: string[] };

type Written = { key: string; name: string; on: boolean };

const writtenBy = (sourceName: string, source: Source): Written[] =>
  Object.keys(source.lastScan).map((skill) => ({
    key: `${sourceName}/${skill}`,
    name: own(source.skills, skill)?.as ?? skill,
    on: isSkillEnabled(source, skill),
  }));

const othersWriting = (config: Config, key: string, name: string): Written[] =>
  Object.entries(config.sources)
    .flatMap(([sourceName, source]) => writtenBy(sourceName, source))
    .filter((written) => written.key !== key && outputKey(written.name) === outputKey(name))
    .sort((a, b) => a.key.localeCompare(b.key));

const keysOf = (written: readonly Written[]): string => written.map((item) => item.key).join(", ");

const withName = (source: Source, skill: string, as: string | null): Source => {
  const enabled = own(source.skills, skill)?.enabled ?? false;
  return { ...source, skills: { ...source.skills, [skill]: { enabled, ...(as === null ? {} : { as }) } } };
};

const checkedName = (skill: string, as: string | null): Result<string | null> => {
  if (as === null || as === skill) return ok(null);
  return isValidName(as) ? ok(as) : fail(`"${as}" is not a valid skill name: ${NAME_RULE}`);
};

export const rename = (config: Config, target: Target, requested: string | null): Result<Renamed> => {
  const { skill } = target;
  if (skill === undefined) return fail(`expected <source>/<skill>, got "${target.source}"`);
  const found = sourceNamed(config, target.source);
  if (!found.ok) return found;
  if (!knownSkill(found.value, skill)) return fail(`source "${target.source}" has no skill "${skill}"`);
  const as = checkedName(skill, requested);
  if (!as.ok) return as;
  const others = as.value === null ? [] : othersWriting(config, `${target.source}/${skill}`, as.value);
  const on = others.filter((written) => written.on);
  if (on.length > 0) return fail(`"${as.value}" is already the name of ${keysOf(on)}, which is on`);
  const next = withSource(config, target.source, withName(found.value, skill, as.value));
  return ok({ config: next, as: as.value, sharedWithOff: others.map((written) => written.key) });
};
