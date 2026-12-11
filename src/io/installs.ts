import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { lstat, readFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import {
  INSTALL_DIR,
  PACKAGE_FILES,
  carryFailedLine,
  installLines,
  planInstalls,
  type FoundInstall,
  type NextFolder,
} from "../core/installs.ts";
import { errorMessage } from "../errors.ts";
import { pathExists } from "./files.ts";

const NOT_SEARCHED = new Set([INSTALL_DIR, ".git"]);

const join = (root: string, dir: string): string => path.join(root, ...dir.split("/").filter(Boolean));

const isInstall = (entry: Dirent): boolean =>
  entry.name === INSTALL_DIR && (entry.isDirectory() || entry.isSymbolicLink());

const childPath = (dir: string, name: string): string => (dir === "" ? name : `${dir}/${name}`);

const foldersWithInstall = async (root: string, dir: string): Promise<string[]> => {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  const here = entries.some(isInstall) ? [dir] : [];
  const below = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !NOT_SEARCHED.has(entry.name))
      .map((entry) => foldersWithInstall(root, childPath(dir, entry.name))),
  );
  return [...here, ...below.flat()];
};

const entryExists = async (target: string): Promise<boolean> => {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
};

const readOrNull = async (file: string): Promise<Buffer | null> => {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
};

const fingerprint = async (folder: string): Promise<string | null> => {
  const contents = await Promise.all(PACKAGE_FILES.map((name) => readOrNull(path.join(folder, name))));
  if (contents[0] === null) return null;
  const hash = createHash("sha256");
  contents.forEach((content, index) =>
    hash.update(`${PACKAGE_FILES[index]}:${content === null ? "-" : content.toString("base64")}\n`),
  );
  return hash.digest("hex");
};

const findInstalls = async (root: string): Promise<FoundInstall[]> => {
  const dirs = await foldersWithInstall(root, "");
  return Promise.all(dirs.map(async (dir) => ({ dir, fingerprint: await fingerprint(join(root, dir)) })));
};

const nextFolder = async (root: string, dir: string): Promise<NextFolder | undefined> => {
  const folder = join(root, dir);
  if (!(await pathExists(folder))) return undefined;
  return { fingerprint: await fingerprint(folder), installed: await entryExists(path.join(folder, INSTALL_DIR)) };
};

const nextFolders = async (root: string, dirs: readonly string[]): Promise<Map<string, NextFolder>> => {
  const results = await Promise.all(dirs.map((dir) => nextFolder(root, dir)));
  const folders = new Map<string, NextFolder>();
  dirs.forEach((dir, index) => {
    const next = results[index];
    if (next !== undefined) folders.set(dir, next);
  });
  return folders;
};

const moveInstall = async (previous: string, next: string, dir: string): Promise<string | null> => {
  try {
    await rename(path.join(join(previous, dir), INSTALL_DIR), path.join(join(next, dir), INSTALL_DIR));
    return null;
  } catch (error) {
    return errorMessage(error);
  }
};

const carryPlanned = async (previous: string, next: string): Promise<string[]> => {
  const found = await findInstalls(previous);
  const plan = planInstalls(
    found,
    await nextFolders(
      next,
      found.map((install) => install.dir),
    ),
  );
  const failures = await Promise.all(plan.keep.map((dir) => moveInstall(previous, next, dir)));
  const kept = plan.keep.filter((__dir, index) => failures[index] === null);
  const failed = plan.keep.flatMap((dir, index) => {
    const failure = failures[index];
    return failure === null || failure === undefined ? [] : [carryFailedLine(dir, failure)];
  });
  return [...installLines({ keep: kept, reinstall: plan.reinstall }), ...failed];
};

// The plugin is already written when this runs, so a failure here is reported rather than failing apply.
export const carryInstalls = async (previous: string, next: string): Promise<string[]> => {
  try {
    return await carryPlanned(previous, next);
  } catch (error) {
    return [`could not look for installed dependencies to keep: ${errorMessage(error)}; install them again`];
  }
};
