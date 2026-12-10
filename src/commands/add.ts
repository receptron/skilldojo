import { rm } from "node:fs/promises";
import path from "node:path";
import { withSource, type Config, type Source } from "../core/config.ts";
import { recordScan } from "../core/diff.ts";
import { defaultSourceName, isGitLocation } from "../core/location.ts";
import { NAME_RULE, isValidName } from "../core/names.ts";
import { ok } from "../core/result.ts";
import { SkllzError } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { pathExists } from "../io/files.ts";
import { gitClone } from "../io/git.ts";
import { scanSource, type SourceScan } from "../io/scan.ts";
import { sourceRoot } from "../io/paths.ts";
import { output, type Command, type Context } from "./context.ts";
import { APPLY_NOTE } from "../core/notes.ts";

const USAGE = "usage: skllz add <git-url|path> [--name <name>] [--skills-dir <dir>] [--ref <branch>]";

const chosenName = (context: Context, location: string): string => {
  const given = context.options.name;
  if (given !== undefined && !isValidName(given)) throw new SkllzError(`--name "${given}": use ${NAME_RULE}`);
  const named = given === undefined ? defaultSourceName(location) : ok(given);
  if (!named.ok) throw new SkllzError(named.error);
  return named.value;
};

const sourceName = (context: Context, location: string, config: Config): string => {
  const name = chosenName(context, location);
  if (Object.hasOwn(config.sources, name)) throw new SkllzError(`a source named "${name}" already exists`);
  return name;
};

const fetchSource = async (
  context: Context,
  name: string,
  location: string,
): Promise<Pick<Source, "kind" | "location">> => {
  if (!isGitLocation(location)) {
    const resolved = path.resolve(location);
    if (!(await pathExists(resolved))) throw new SkllzError(`${resolved} does not exist`);
    return { kind: "path", location: resolved };
  }
  const root = sourceRoot(context.home, name, { kind: "git", location });
  if (await pathExists(root)) throw new SkllzError(`${root} already exists; remove it or pick another --name`);
  await gitClone(location, root, context.options.ref);
  return { kind: "git", location };
};

const scanNew = async (
  context: Context,
  name: string,
  fetched: Pick<Source, "kind" | "location">,
): Promise<SourceScan> => {
  const scan = await scanSource(sourceRoot(context.home, name, fetched), name, context.options.skillsDir);
  if (Object.keys(scan.dirs).length > 0) return scan;
  throw new SkllzError(
    `no skills found in ${fetched.location} (looked for */SKILL.md under skills/, .claude/skills/, the top level, and SKILL.md itself); pass --skills-dir`,
  );
};

const removeFreshClone = async (context: Context, name: string, fetched: Pick<Source, "kind" | "location">) => {
  if (fetched.kind === "git") await rm(sourceRoot(context.home, name, fetched), { recursive: true, force: true });
};

const newSource = (context: Context, fetched: Pick<Source, "kind" | "location">, scan: SourceScan): Source => {
  const ref = context.options.ref;
  const base: Source = {
    ...fetched,
    ...(ref === undefined ? {} : { ref }),
    skillsDir: scan.skillsDir,
    enabled: true,
    newSkills: "off",
    skills: {},
    lastScan: {},
  };
  return recordScan(base, scan.hashes, true);
};

type Adjust = (source: Source) => Source;

const addFetched = async (
  context: Context,
  config: Config,
  name: string,
  fetched: Pick<Source, "kind" | "location">,
  adjust: Adjust = (source) => source,
) => {
  try {
    const source = adjust(newSource(context, fetched, await scanNew(context, name, fetched)));
    await saveConfig(context.home, withSource(config, name, source));
    return source;
  } catch (error) {
    await removeFreshClone(context, name, fetched);
    throw error;
  }
};

const addLocked: Command = async (context, args) => {
  const [location] = args;
  if (location === undefined || args.length > 1) throw new SkllzError(USAGE);
  const config = await loadConfig(context.home);
  const name = sourceName(context, location, config);
  const fetched = await fetchSource(context, name, location);
  const source = await addFetched(context, config, name, fetched);
  const count = Object.keys(source.lastScan).length;
  return output({ name, source }, [
    `added ${name}: ${count} skill(s), all on (${fetched.kind} ${fetched.location})`,
    APPLY_NOTE,
  ]);
};

export type Where = { location: string; ref?: string; skillsDir?: string };

const scopedTo = (context: Context, where: Where): Context => {
  const { ref: __ref, skillsDir: __dir, name: __name, ...rest } = context.options;
  return {
    ...context,
    options: {
      ...rest,
      ...(where.ref === undefined ? {} : { ref: where.ref }),
      ...(where.skillsDir === undefined ? {} : { skillsDir: where.skillsDir }),
    },
  };
};

export const addNamed = async (context: Context, name: string, where: Where, adjust?: Adjust): Promise<Source> => {
  const config = await loadConfig(context.home);
  if (Object.hasOwn(config.sources, name)) throw new SkllzError(`a source named "${name}" already exists`);
  const scoped = scopedTo(context, where);
  return addFetched(scoped, config, name, await fetchSource(scoped, name, where.location), adjust);
};

export const add: Command = (context, args) => withLock(context.home, () => addLocked(context, args));
