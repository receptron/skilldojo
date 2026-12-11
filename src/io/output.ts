import { copyFile, cp, mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { MARKER_FILE, appliedRecord, pluginManifest, type Planned } from "../core/output.ts";
import type { Copy, FileCopy, FolderCopy } from "../core/plan.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { hashFile, pathExists, writeJsonAtomic } from "./files.ts";
import { moveOwned, readOwner, removeOwned } from "./owned.ts";
import { gitWorkTree } from "./git.ts";
import { carryInstalls } from "./installs.ts";

const nearestExisting = async (target: string): Promise<string> => {
  const parent = path.dirname(target);
  if ((await pathExists(target)) || parent === target) return target;
  return nearestExisting(parent);
};

export const enclosingWorkTree = async (outDir: string): Promise<string | null> => {
  const existing = await realpath(await nearestExisting(outDir));
  return gitWorkTree(existing);
};

const copySkill = (root: string, copy: Copy, staging: string): Promise<void> =>
  cp(path.join(root, copy.dir), path.join(staging, "skills", copy.to), {
    recursive: true,
    filter: (source) => path.basename(source) !== ".git",
  });

const copyDeclared = async (root: string, file: FileCopy, staging: string): Promise<void> => {
  const target = path.join(staging, ...file.to.split("/"));
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, ...file.from.split("/")), target);
  if ((await hashFile(target)) !== file.hash)
    throw new SkllzError(`${file.source}/${file.from} changed while it was being copied; run "skllz apply" again`);
};

type Writable = Planned & { folders: readonly FolderCopy[] };

type SiblingRole = "staging" | "previous";
const SIBLING_ROLES: readonly SiblingRole[] = ["staging", "previous"];

const sibling = (outDir: string, role: SiblingRole): string =>
  path.join(path.dirname(outDir), `.${path.basename(outDir)}.skllz-${role}`);

export const pendingRecovery = async (outDir: string): Promise<string[]> => {
  const dirs = SIBLING_ROLES.map((role) => sibling(outDir, role));
  const present = await Promise.all(dirs.map(async (dir) => (await readOwner(dir)).kind !== "absent"));
  return dirs
    .filter((__dir, index) => present[index])
    .map((dir) => `${dir} is left from an interrupted apply; "skllz apply" will clean it up`);
};

export const recoverOutput = async (outDir: string): Promise<string[]> => {
  await removeOwned(sibling(outDir, "staging"));
  const previous = sibling(outDir, "previous");
  if ((await readOwner(previous)).kind === "absent") return [];
  const current = await readOwner(outDir);
  if (current.kind === "foreign")
    throw new SkllzError(`${outDir} exists and was not written by skllz; refusing to replace it`);
  if (current.kind === "ours") {
    const lines = await carryInstalls(previous, outDir);
    await removeOwned(previous);
    return lines;
  }
  await moveOwned(previous, outDir);
  return [`restored ${outDir} from an apply that was interrupted`];
};

const build = async (staging: string, plugin: string, planned: Writable, rootOf: (source: string) => string) => {
  await mkdir(path.dirname(staging), { recursive: true });
  await mkdir(staging);
  await writeJsonAtomic(path.join(staging, MARKER_FILE), appliedRecord(plugin, planned));
  await Promise.all(planned.copies.map((copy) => copySkill(rootOf(copy.source), copy, staging)));
  await Promise.all(
    planned.folders.map((folder) => mkdir(path.join(staging, ...folder.to.split("/")), { recursive: true })),
  );
  await Promise.all(planned.files.map((file) => copyDeclared(rootOf(file.source), file, staging)));
  await writeJsonAtomic(path.join(staging, ".claude-plugin", "plugin.json"), pluginManifest(plugin));
};

const swapInto = async (staging: string, outDir: string): Promise<string[]> => {
  const previous = sibling(outDir, "previous");
  const existed = (await readOwner(outDir)).kind !== "absent";
  if (!existed) {
    await moveOwned(staging, outDir);
    return [];
  }
  await moveOwned(outDir, previous);
  try {
    await moveOwned(staging, outDir);
  } catch (error) {
    await moveOwned(previous, outDir);
    throw error;
  }
  const lines = await carryInstalls(previous, outDir);
  await removeOwned(previous);
  return lines;
};

const discardStaging = (staging: string): Promise<void> => removeOwned(staging).catch(() => undefined);

export const writeOutput = async (
  outDir: string,
  plugin: string,
  planned: Writable,
  rootOf: (source: string) => string,
): Promise<string[]> => {
  const staging = sibling(outDir, "staging");
  try {
    await build(staging, plugin, planned, rootOf);
    return await swapInto(staging, outDir);
  } catch (error) {
    await discardStaging(staging);
    throw new SkllzError(`cannot write the plugin to ${outDir}: ${errorMessage(error)}`);
  }
};
