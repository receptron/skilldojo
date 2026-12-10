import { lstat, readdir, readlink, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { linkChanges, linkRecordSchema, type Link } from "../core/layout.ts";
import { describeIssues } from "../core/issues.ts";
import { outputKey } from "../core/manifest.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { isMissing, parseJsonText, readTextIfExists, writeJsonAtomic } from "./files.ts";

const LONG_PATH_PREFIX = /^\\\\\?\\/;
const SKLLZ_WORKING = /^\..+\.skllz-(staging|previous)$/;

export const linkedNames = async (home: string): Promise<Set<string>> =>
  new Set((await loadLinks(home)).map((link) => outputKey(link.name)));

export const linksPath = (home: string): string => path.join(home, "links.json");

export const loadLinks = async (home: string): Promise<Link[]> => {
  const file = linksPath(home);
  const text = await readTextIfExists(file);
  if (text === null) return [];
  const parsed = linkRecordSchema.safeParse(parseJsonText(text, file));
  if (!parsed.success) throw new SkllzError(`${file}: ${describeIssues(parsed.error)}`);
  return parsed.data.links;
};

const saveLinks = (home: string, links: readonly Link[]): Promise<void> =>
  writeJsonAtomic(linksPath(home), { version: 1, links: [...links].sort((a, b) => a.name.localeCompare(b.name)) });

type AtPath = { kind: "absent" } | { kind: "link"; target: string } | { kind: "other" };

const comparable = (target: string): string => {
  const resolved = path.resolve(target.replace(LONG_PATH_PREFIX, "")).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

const inspect = async (at: string): Promise<AtPath> => {
  try {
    if (!(await lstat(at)).isSymbolicLink()) return { kind: "other" };
    return { kind: "link", target: comparable(path.resolve(path.dirname(at), await readlink(at))) };
  } catch (error) {
    if (isMissing(error)) return { kind: "absent" };
    throw new SkllzError(`cannot check ${at}: ${errorMessage(error)}`);
  }
};

const isLinkTo = (found: AtPath, target: string): boolean =>
  found.kind === "link" && found.target === comparable(target);

const removeLink = async (dir: string, link: Link): Promise<string[]> => {
  const at = path.join(dir, link.name);
  const found = await inspect(at);
  if (found.kind === "absent") return [];
  if (!isLinkTo(found, link.target)) return [`${at} is no longer the link skllz made; left as it is`];
  await rm(at);
  return [];
};

const createLink = async (dir: string, link: Link): Promise<void> => {
  const at = path.join(dir, link.name);
  const found = await inspect(at);
  if (isLinkTo(found, link.target)) return;
  if (found.kind !== "absent")
    throw new SkllzError(`${at} exists and was not made by skllz; move it away and run again`);
  await symlink(link.target, at, process.platform === "win32" ? "junction" : "dir");
};

export type LinkOutcome = { created: Link[]; removed: Link[]; warnings: string[] };

const removeAll = async (dir: string, links: readonly Link[]): Promise<string[]> =>
  links.reduce<Promise<string[]>>(
    async (previous, link) => [...(await previous), ...(await removeLink(dir, link))],
    Promise.resolve([]),
  );

const createAll = async (dir: string, links: readonly Link[], done: Link[]): Promise<void> =>
  links.reduce<Promise<void>>(async (previous, link) => {
    await previous;
    await createLink(dir, link);
    done.push(link);
  }, Promise.resolve());

export const applyLinks = async (
  home: string,
  dir: string,
  wanted: readonly Link[],
  recorded: readonly Link[],
): Promise<LinkOutcome> => {
  const changes = linkChanges(wanted, recorded);
  const warnings = await removeAll(dir, changes.remove);
  await saveLinks(home, changes.keep);
  const created: Link[] = [];
  try {
    await createAll(dir, changes.create, created);
  } finally {
    await saveLinks(home, [...changes.keep, ...created]);
  }
  return { created, removed: changes.remove, warnings };
};

export const takenNames = async (dir: string, recorded: readonly Link[]): Promise<Set<string>> => {
  const ours = new Set(recorded.map((link) => outputKey(link.name)));
  const names = await readdir(dir).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw new SkllzError(`cannot read ${dir}: ${errorMessage(error)}`);
  });
  return new Set(
    names
      .filter((name) => !SKLLZ_WORKING.test(name))
      .map(outputKey)
      .filter((key) => !ours.has(key)),
  );
};
