import { importedSkills, missingWanted, type Origin, type Wanted } from "../core/imported.ts";
import { pluginOrigin } from "../core/import-plugin.ts";
import { lockOrigins, removalCommand } from "../core/import-skills.ts";
import { isBuiltIn, type InstalledPlugin } from "../core/installed.ts";
import { fail, ok, type Result } from "../core/result.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { listInstalledPlugins } from "../io/claude.ts";
import { loadConfig } from "../io/config-store.ts";
import {
  defaultLockFile,
  isProjectLock,
  readKnownMarketplaces,
  readMarketplaceManifest,
  readSkillsLock,
} from "../io/import-files.ts";
import { withSkills } from "../io/loaded.ts";
import { withLock } from "../io/lock.ts";
import { addNamed } from "./add.ts";
import { output, type Command, type CommandOutput, type Context } from "./context.ts";
import { switchCommand } from "./plugins.ts";

const USAGE = "usage: skllz import plugin [<plugin>@<marketplace>...] | skllz import skills [<lock file>]";
const APPLY_NOTE = 'run "skllz apply" to write the plugin';

type Added = { origin: Origin; missing: string[] };
type Imported = { added: Added[]; failures: string[] };

const wantedText = (wanted: Wanted): string =>
  wanted.as === undefined ? wanted.name : `${wanted.name} as ${wanted.as}`;

const originText = (origin: Origin): string => {
  const ref = origin.ref === undefined ? "" : `, ref ${origin.ref}`;
  const skills = origin.only === undefined ? "all skills on" : `on: ${origin.only.map(wantedText).join(", ")}`;
  return `${origin.name} <- ${origin.location} (skills in ${origin.skillsDir || "the top level"}${ref}; ${skills})`;
};

const addOne = async (context: Context, origin: Origin): Promise<Result<Added>> => {
  try {
    const where = {
      location: origin.location,
      skillsDir: origin.skillsDir,
      ...(origin.ref === undefined ? {} : { ref: origin.ref }),
    };
    const source = await addNamed(context, origin.name, where, (fresh) => ({
      ...fresh,
      skills: importedSkills(fresh, origin.only),
    }));
    return ok({ origin, missing: missingWanted(source, origin.only) });
  } catch (error) {
    return fail(`${origin.name}: ${errorMessage(error)}`);
  }
};

const addAll = (context: Context, origins: readonly Origin[]): Promise<Imported> =>
  origins.reduce(
    async (previous, origin) => {
      const done = await previous;
      const added = await addOne(context, origin);
      return added.ok
        ? { ...done, added: [...done.added, added.value] }
        : { ...done, failures: [...done.failures, added.error] };
    },
    Promise.resolve<Imported>({ added: [], failures: [] }),
  );

const addedLines = (imported: Imported): string[] => imported.added.map(({ origin }) => `added ${originText(origin)}`);

const missingWarnings = (imported: Imported): string[] =>
  imported.added.flatMap(({ origin, missing }) =>
    missing.map((name) => `${origin.name}: ${name} is not in the source, so it was not switched on`),
  );

const withFailures = (result: CommandOutput, failures: readonly string[]): CommandOutput =>
  failures.length > 0 ? { ...result, warnings: [...failures, ...result.warnings], failed: true } : result;

const chosenPlugins = (ids: readonly string[], listed: readonly InstalledPlugin[]): string[] =>
  ids.length > 0
    ? [...ids]
    : listed.filter((plugin) => plugin.enabled && !isBuiltIn(plugin)).map((plugin) => plugin.id);

const withoutSkills = async (listed: readonly InstalledPlugin[]): Promise<Set<string>> => {
  const counted = await withSkills(listed.filter((plugin) => !isBuiltIn(plugin)));
  const holding = new Set(counted.filter(({ skills }) => skills.length > 0).map(({ plugin }) => plugin.id));
  return new Set(counted.map(({ plugin }) => plugin.id).filter((id) => !holding.has(id)));
};

const dropEmpty = (origins: Map<string, Origin>, empty: ReadonlySet<string>) => {
  const kept = new Map([...origins].filter(([id, origin]) => origin.only !== undefined || !empty.has(id)));
  const dropped = [...origins.keys()].filter((id) => !kept.has(id));
  return { kept, skipped: dropped.map((id) => `${id}: its installed copy has no skills; left as it is`) };
};

const marketplaceOf = (id: string): string => id.slice(id.lastIndexOf("@") + 1);

const resolvePlugins = async (ids: readonly string[]): Promise<{ origins: Map<string, Origin>; skipped: string[] }> => {
  const known = await readKnownMarketplaces();
  const resolved = await Promise.all(
    ids.map(async (id) => {
      const market = known[marketplaceOf(id)];
      const manifest = market === undefined ? null : await readMarketplaceManifest(market);
      return [id, pluginOrigin(id, known, manifest)] as const;
    }),
  );
  const origins = new Map(resolved.flatMap(([id, origin]) => (origin.ok ? [[id, origin.value] as const] : [])));
  return { origins, skipped: resolved.flatMap(([, origin]) => (origin.ok ? [] : [origin.error])) };
};

const notTaken = async (
  context: Context,
  origins: Map<string, Origin>,
): Promise<{ fresh: Map<string, Origin>; taken: string[] }> => {
  const config = await loadConfig(context.home);
  const seen = new Set(Object.keys(config.sources));
  const fresh = new Map<string, Origin>();
  const taken = [...origins].flatMap(([id, origin]) => {
    if (seen.has(origin.name)) return [`${id}: a source named "${origin.name}" already exists; left as it is`];
    seen.add(origin.name);
    fresh.set(id, origin);
    return [];
  });
  return { fresh, taken };
};

type PluginPlan = { fresh: Map<string, Origin>; skipped: string[] };

const planPlugins = async (context: Context, ids: readonly string[]): Promise<PluginPlan> => {
  const listed = await listInstalledPlugins();
  if (!listed.ok) throw new SkllzError(listed.error);
  const chosen = chosenPlugins(ids, listed.value);
  if (chosen.length === 0) return { fresh: new Map(), skipped: [] };
  const resolved = await resolvePlugins(chosen);
  const holding = dropEmpty(resolved.origins, await withoutSkills(listed.value));
  const { fresh, taken } = await notTaken(context, holding.kept);
  return { fresh, skipped: [...resolved.skipped, ...holding.skipped, ...taken] };
};

const orNothing = (lines: string[], none: string): string[] => (lines.length > 0 ? lines : [none]);

const previewPlugins = ({ fresh, skipped }: PluginPlan): CommandOutput => {
  const lines = [...fresh].flatMap(([id, origin]) => [`would add ${originText(origin)}`, `would switch off ${id}`]);
  return output({ imported: [...fresh.values()], skipped }, orNothing(lines, "nothing to import"), skipped);
};

const addedIds = (fresh: Map<string, Origin>, imported: Imported): string[] =>
  [...fresh].filter(([, origin]) => imported.added.some((added) => added.origin === origin)).map(([id]) => id);

const switchOffAdded = async (context: Context, ids: readonly string[]): Promise<CommandOutput> =>
  ids.length > 0 ? switchCommand(context, "off", ids) : output(null, []);

const importPlugins = async (context: Context, ids: readonly string[]): Promise<CommandOutput> => {
  const plan = await planPlugins(context, ids);
  if (context.options.dryRun) return previewPlugins(plan);
  const imported = await addAll(context, [...plan.fresh.values()]);
  const switched = await switchOffAdded(context, addedIds(plan.fresh, imported));
  const result = output(
    { imported: imported.added.map((added) => added.origin), skipped: plan.skipped, switched: switched.data },
    orNothing([...addedLines(imported), ...switched.lines], "nothing imported"),
    [...plan.skipped, ...missingWarnings(imported), ...switched.warnings],
    imported.added.length > 0 ? [APPLY_NOTE, ...switched.notes] : [],
  );
  return withFailures(switched.failed === true ? { ...result, failed: true } : result, imported.failures);
};

const installedNames = (imported: Imported): string[] =>
  imported.added.flatMap(({ origin }) => (origin.only ?? []).map((wanted) => wanted.as ?? wanted.name));

const removalNotes = (imported: Imported, file: string): string[] => {
  const names = installedNames(imported);
  if (names.length === 0) return [];
  const command = removalCommand(names, !isProjectLock(file));
  return [APPLY_NOTE, `the copies "npx skills" installed still load; remove them with: ${command}`];
};

const importSkills = async (context: Context, args: readonly string[]): Promise<CommandOutput> => {
  if (args.length > 1) throw new SkllzError(USAGE);
  const file = args[0] ?? defaultLockFile();
  const planned = lockOrigins(await readSkillsLock(file), (await loadConfig(context.home)).sources);
  const data = { lock: file, skipped: planned.skipped };
  if (context.options.dryRun) {
    const lines = planned.origins.map((origin) => `would add ${originText(origin)}`);
    return output({ ...data, imported: planned.origins }, orNothing(lines, "nothing to import"), planned.skipped);
  }
  const imported = await addAll(context, planned.origins);
  const result = output(
    { ...data, imported: imported.added.map((added) => added.origin) },
    orNothing(addedLines(imported), "nothing imported"),
    [...planned.skipped, ...missingWarnings(imported)],
    removalNotes(imported, file),
  );
  return withFailures(result, imported.failures);
};

const importLocked: Command = (context, args) => {
  const [kind, ...rest] = args;
  if (kind === "plugin") return importPlugins(context, rest);
  if (kind === "skills") return importSkills(context, rest);
  throw new SkllzError(USAGE);
};

export const importCommand: Command = (context, args) => withLock(context.home, () => importLocked(context, args));
