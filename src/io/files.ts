import { createHash } from "node:crypto";
import { createReadStream, type Dirent } from "node:fs";
import { lstat, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { SkllzError, errorMessage } from "../errors.ts";

const SKIPPED_DIRS = new Set([".git", "node_modules"]);

const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");

export const pathExists = async (target: string): Promise<boolean> => {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw new SkllzError(`cannot check ${target}: ${errorMessage(error)}`);
  }
};

export type EntryKind = "absent" | "symlink" | "other";

export const entryKind = async (target: string): Promise<EntryKind> => {
  try {
    return (await lstat(target)).isSymbolicLink() ? "symlink" : "other";
  } catch (error) {
    if (isMissing(error)) return "absent";
    throw new SkllzError(`cannot check ${target}: ${errorMessage(error)}`);
  }
};

export const readTextIfExists = async (file: string): Promise<string | null> => {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw new SkllzError(`cannot read ${file}: ${errorMessage(error)}`);
  }
};

export const parseJsonText = (text: string, file: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new SkllzError(`${file} is not valid JSON: ${errorMessage(error)}`);
  }
};

export const writeJsonAtomic = async (file: string, value: unknown): Promise<void> => {
  const staging = `${file}.${process.pid}.tmp`;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(staging, `${JSON.stringify(value, null, 2)}\n`);
    await rename(staging, file);
  } catch (error) {
    throw new SkllzError(`cannot write ${file}: ${errorMessage(error)}`);
  }
};

const visit = async (root: string, relative: string, entry: Dirent): Promise<string[]> => {
  const child = relative === "" ? entry.name : `${relative}/${entry.name}`;
  if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : walk(root, child);
  return entry.isFile() ? [child] : [];
};

const walk = async (root: string, relative: string): Promise<string[]> => {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => visit(root, relative, entry)));
  return nested.flat();
};

export const listFiles = async (root: string): Promise<string[]> => {
  try {
    return (await walk(root, "")).sort();
  } catch (error) {
    throw new SkllzError(`cannot read the source folder ${root}: ${errorMessage(error)}`);
  }
};

const hashFile = (file: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", (error) => reject(new SkllzError(`cannot read ${file}: ${errorMessage(error)}`)));
  });

export const hashSkill = async (root: string, files: readonly string[], dir: string): Promise<string> => {
  const prefix = dir === "" ? "" : `${dir}/`;
  const inside = files.filter((file) => file.startsWith(prefix));
  const lines = await Promise.all(
    inside.map(async (file) => `${file.slice(prefix.length)}\0${await hashFile(path.join(root, file))}`),
  );
  return createHash("sha256").update(lines.join("\n")).digest("hex");
};
