import { posix } from "node:path";
import { z } from "zod";
import { relativeDir, type Origin, type Planned, type Wanted } from "./imported.ts";
import { SINGLE_SKILL } from "./discover.ts";
import { defaultSourceName } from "./location.ts";
import { isValidName } from "./names.ts";
import { fail, ok, type Result } from "./result.ts";

const lockEntrySchema = z
  .object({
    source: z.string().min(1),
    sourceType: z.string().min(1),
    sourceUrl: z.string().min(1).optional(),
    ref: z.string().min(1).optional(),
    skillPath: z.string().min(1).optional(),
    skillName: z.string().min(1).optional(),
  })
  .loose();
export const skillsLockSchema = z.object({ skills: z.record(z.string(), lockEntrySchema) }).loose();
export type SkillsLock = z.infer<typeof skillsLockSchema>;
type LockEntry = z.infer<typeof lockEntrySchema>;

const SKILL_FILE_TAIL = /(^|\/)SKILL\.md$/;
const GIT_TYPES = new Set(["gitlab", "git"]);

type Where = Pick<Origin, "kind" | "location" | "ref">;
type Located = { where: Where; parent: string; wanted: Wanted };

const whereOf = (entry: LockEntry): Result<Where> => {
  const ref = entry.ref === undefined ? {} : { ref: entry.ref };
  if (entry.sourceType === "github")
    return ok({ kind: "git", location: entry.sourceUrl ?? `https://github.com/${entry.source}.git`, ...ref });
  if (GIT_TYPES.has(entry.sourceType) && entry.sourceUrl !== undefined)
    return ok({ kind: "git", location: entry.sourceUrl, ...ref });
  if (entry.sourceType === "local") return ok({ kind: "path", location: entry.sourceUrl ?? entry.source });
  return fail(`its source type "${entry.sourceType}" is not a git repository or a local folder`);
};

const folderOf = (installed: string, entry: LockEntry): Result<{ parent: string; folder: string }> => {
  if (entry.skillPath === undefined) return fail("the lock does not say where the skill is in its source");
  const dir = relativeDir(entry.skillPath.replaceAll("\\", "/").replace(SKILL_FILE_TAIL, ""));
  if (dir === null) return fail(`its path ${entry.skillPath} leaves the source`);
  if (dir === "") return ok({ parent: SINGLE_SKILL, folder: installed });
  const parent = posix.dirname(dir);
  return ok({ parent: parent === "." ? "" : parent, folder: posix.basename(dir) });
};

const wantedOf = (installed: string, folder: string): Result<Wanted> => {
  if (!isValidName(folder)) return fail(`its folder "${folder}" is not a name skllz can use`);
  if (installed === folder) return ok({ name: folder });
  return isValidName(installed)
    ? ok({ name: folder, as: installed })
    : fail(`"${installed}" is not a name skllz can use`);
};

const locate = (installed: string, entry: LockEntry): Result<Located> => {
  const where = whereOf(entry);
  if (!where.ok) return fail(`${installed}: ${where.error}`);
  const found = folderOf(installed, entry);
  if (!found.ok) return fail(`${installed}: ${found.error}`);
  const wanted = wantedOf(installed, found.value.folder);
  return wanted.ok
    ? ok({ where: where.value, parent: found.value.parent, wanted: wanted.value })
    : fail(`${installed}: ${wanted.error}`);
};

type Existing = Readonly<Record<string, Pick<Origin, "kind" | "location" | "ref" | "skillsDir">>>;

const groupKey = ({ where, parent }: Located): string =>
  JSON.stringify([where.kind, where.location, where.ref, parent]);

const nameFor = (located: Located, taken: ReadonlySet<string>): string => {
  const base = defaultSourceName(located.where.location);
  const stem = base.ok ? base.value : "imported";
  const candidates = [stem, ...Array.from({ length: taken.size + 1 }, (_, index) => `${stem}-${index + 2}`)];
  return candidates.find((candidate) => !taken.has(candidate)) ?? stem;
};

const installedName = (wanted: Wanted): string => wanted.as ?? wanted.name;

const singleSkillAs = (name: string, wanted: Wanted): Wanted =>
  installedName(wanted) === name ? { name } : { name, as: installedName(wanted) };

const sameSource = (located: Located, source: Existing[string]): boolean =>
  source.kind === located.where.kind &&
  source.location === located.where.location &&
  source.ref === located.where.ref &&
  source.skillsDir === located.parent;

const alreadyThere = (members: readonly Located[], existing: Existing): string | null => {
  const [first] = members;
  const found =
    first === undefined ? undefined : Object.entries(existing).find(([, source]) => sameSource(first, source));
  if (found === undefined) return null;
  const switches = members.map((member) => `${found[0]}/${member.wanted.name}`).join(" ");
  return `${members.map((member) => installedName(member.wanted)).join(", ")}: already a source (${found[0]}); run "skllz on ${switches}"`;
};

const originOf = (members: readonly Located[], name: string): Origin | null => {
  const [first] = members;
  if (first === undefined) return null;
  const wanted = members.map((member) => member.wanted);
  const only = first.parent === SINGLE_SKILL ? wanted.map((each) => singleSkillAs(name, each)) : wanted;
  return { name, ...first.where, skillsDir: first.parent, only };
};

const planGroups = (groups: ReadonlyMap<string, Located[]>, existing: Existing): Planned =>
  [...groups.values()].reduce<Planned>(
    (planned, members) => {
      const there = alreadyThere(members, existing);
      if (there !== null) return { ...planned, skipped: [...planned.skipped, there] };
      const taken = new Set([...Object.keys(existing), ...planned.origins.map((origin) => origin.name)]);
      const [first] = members;
      const origin = first === undefined ? null : originOf(members, nameFor(first, taken));
      return origin === null ? planned : { ...planned, origins: [...planned.origins, origin] };
    },
    { origins: [], skipped: [] },
  );

export const lockOrigins = (lock: SkillsLock, existing: Existing): Planned => {
  const located = Object.entries(lock.skills).map(([installed, entry]) => locate(installed, entry));
  const groups = new Map<string, Located[]>();
  located.forEach((result) => {
    if (result.ok) groups.set(groupKey(result.value), [...(groups.get(groupKey(result.value)) ?? []), result.value]);
  });
  const planned = planGroups(groups, existing);
  return {
    ...planned,
    skipped: [...located.flatMap((result) => (result.ok ? [] : [result.error])), ...planned.skipped],
  };
};

export const removalCommand = (names: readonly string[], global: boolean): string =>
  ["npx skills remove", ...(global ? ["-g"] : []), ...names].join(" ");
