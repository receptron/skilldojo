import { lstat, rename, rm } from "node:fs/promises";
import path from "node:path";
import { MARKER_FILE, appliedSchema, type Applied } from "../core/output.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { parseJsonText, readTextIfExists } from "./files.ts";

export type OutputOwner = { kind: "absent" } | { kind: "ours"; applied: Applied } | { kind: "foreign" };

const isMissing = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

const isRealDirectory = async (target: string): Promise<boolean | null> => {
  try {
    const entry = await lstat(target);
    return entry.isDirectory() && !entry.isSymbolicLink();
  } catch (error) {
    if (isMissing(error)) return null;
    throw new SkllzError(`cannot check ${target}: ${errorMessage(error)}`);
  }
};

const isRegularFile = async (target: string): Promise<boolean> => {
  try {
    return (await lstat(target)).isFile();
  } catch (error) {
    if (isMissing(error)) return false;
    throw new SkllzError(`cannot check ${target}: ${errorMessage(error)}`);
  }
};

const readMarker = async (dir: string): Promise<Applied | null> => {
  const file = path.join(dir, MARKER_FILE);
  if (!(await isRegularFile(file))) return null;
  const text = await readTextIfExists(file);
  if (text === null) return null;
  const parsed = appliedSchema.safeParse(parseJsonText(text, file));
  return parsed.success ? parsed.data : null;
};

export const readOwner = async (target: string): Promise<OutputOwner> => {
  const realDirectory = await isRealDirectory(target);
  if (realDirectory === null) return { kind: "absent" };
  const applied = realDirectory ? await readMarker(target) : null;
  return applied === null ? { kind: "foreign" } : { kind: "ours", applied };
};

const foreign = (target: string): SkllzError =>
  new SkllzError(`${target} exists and was not written by skllz; move it away and run again`);

const assertOurs = async (target: string): Promise<void> => {
  if ((await readOwner(target)).kind !== "ours") throw foreign(target);
};

const assertAbsent = async (target: string): Promise<void> => {
  if ((await readOwner(target)).kind !== "absent") throw foreign(target);
};

export const removeOwned = async (target: string): Promise<void> => {
  const owner = await readOwner(target);
  if (owner.kind === "absent") return;
  if (owner.kind === "foreign") throw foreign(target);
  await rm(target, { recursive: true, force: true });
};

export const moveOwned = async (from: string, to: string): Promise<void> => {
  await assertOurs(from);
  await assertAbsent(to);
  await rename(from, to);
};
