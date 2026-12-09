import { cp, mkdir, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { MARKER_FILE, appliedRecord, appliedSchema, pluginManifest, type Applied } from "../core/output.ts";
import type { Copy } from "../core/plan.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { entryKind, parseJsonText, pathExists, readTextIfExists, writeJsonAtomic } from "./files.ts";
import { gitWorkTree } from "./git.ts";

export type OutputOwner = { kind: "absent" } | { kind: "ours"; applied: Applied } | { kind: "foreign" };

export const readOutputOwner = async (outDir: string): Promise<OutputOwner> => {
  const kind = await entryKind(outDir);
  if (kind !== "other") return { kind: kind === "absent" ? "absent" : "foreign" };
  const markerFile = path.join(outDir, MARKER_FILE);
  const text = await readTextIfExists(markerFile);
  if (text === null) return { kind: "foreign" };
  const parsed = appliedSchema.safeParse(parseJsonText(text, markerFile));
  return parsed.success ? { kind: "ours", applied: parsed.data } : { kind: "foreign" };
};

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

type SiblingRole = "staging" | "previous";
const SIBLING_ROLES: readonly SiblingRole[] = ["staging", "previous"];

const sibling = (outDir: string, role: SiblingRole): string =>
  path.join(path.dirname(outDir), `.${path.basename(outDir)}.skllz-${role}`);

const removeIfOurs = async (dir: string): Promise<void> => {
  const owner = await readOutputOwner(dir);
  if (owner.kind === "foreign")
    throw new SkllzError(`${dir} exists and was not written by skllz; move it away and run again`);
  if (owner.kind === "ours") await rm(dir, { recursive: true, force: true });
};

export const pendingRecovery = async (outDir: string): Promise<string[]> => {
  const dirs = SIBLING_ROLES.map((role) => sibling(outDir, role));
  const present = await Promise.all(dirs.map(async (dir) => (await entryKind(dir)) !== "absent"));
  return dirs
    .filter((__dir, index) => present[index])
    .map((dir) => `${dir} is left from an interrupted apply; "skllz apply" will clean it up`);
};

export const recoverOutput = async (outDir: string): Promise<string[]> => {
  await removeIfOurs(sibling(outDir, "staging"));
  const previous = sibling(outDir, "previous");
  const owner = await readOutputOwner(previous);
  if (owner.kind === "absent") return [];
  if (owner.kind === "foreign")
    throw new SkllzError(`${previous} exists and was not written by skllz; move it away and run again`);
  const current = await readOutputOwner(outDir);
  if (current.kind === "foreign")
    throw new SkllzError(`${outDir} exists and was not written by skllz; refusing to replace it`);
  if (current.kind === "ours") {
    await removeIfOurs(previous);
    return [];
  }
  await rename(previous, outDir);
  return [`restored ${outDir} from an apply that was interrupted`];
};

const build = async (staging: string, plugin: string, copies: readonly Copy[], rootOf: (source: string) => string) => {
  await mkdir(path.dirname(staging), { recursive: true });
  await mkdir(staging);
  await writeJsonAtomic(path.join(staging, MARKER_FILE), appliedRecord(plugin, copies));
  await Promise.all(copies.map((copy) => copySkill(rootOf(copy.source), copy, staging)));
  await writeJsonAtomic(path.join(staging, ".claude-plugin", "plugin.json"), pluginManifest(plugin));
};

const swapInto = async (staging: string, outDir: string): Promise<void> => {
  const previous = sibling(outDir, "previous");
  const existed = (await entryKind(outDir)) !== "absent";
  if (existed) await rename(outDir, previous);
  try {
    await rename(staging, outDir);
  } catch (error) {
    if (existed) await rename(previous, outDir);
    throw error;
  }
  if (existed) await removeIfOurs(previous);
};

const discardStaging = (staging: string): Promise<void> => removeIfOurs(staging).catch(() => undefined);

export const writeOutput = async (
  outDir: string,
  plugin: string,
  copies: readonly Copy[],
  rootOf: (source: string) => string,
): Promise<void> => {
  const staging = sibling(outDir, "staging");
  try {
    await build(staging, plugin, copies, rootOf);
    await swapInto(staging, outDir);
  } catch (error) {
    await discardStaging(staging);
    throw new SkllzError(`cannot write the plugin to ${outDir}: ${errorMessage(error)}`);
  }
};
