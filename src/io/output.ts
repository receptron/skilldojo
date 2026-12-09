import { cp, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { MARKER_FILE, appliedRecord, appliedSchema, pluginManifest, type Applied } from "../core/output.ts";
import type { Copy } from "../core/plan.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { parseJsonText, pathExists, readTextIfExists, writeJsonAtomic } from "./files.ts";
import { gitWorkTree } from "./git.ts";

export type OutputOwner = { kind: "absent" } | { kind: "ours"; applied: Applied } | { kind: "foreign" };

export const readOutputOwner = async (outDir: string): Promise<OutputOwner> => {
  if (!(await pathExists(outDir))) return { kind: "absent" };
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

const build = async (staging: string, plugin: string, copies: readonly Copy[], rootOf: (source: string) => string) => {
  await Promise.all(copies.map((copy) => copySkill(rootOf(copy.source), copy, staging)));
  await writeJsonAtomic(path.join(staging, ".claude-plugin", "plugin.json"), pluginManifest(plugin));
  await writeJsonAtomic(path.join(staging, MARKER_FILE), appliedRecord(plugin, copies));
};

const sibling = (outDir: string, role: "staging" | "previous"): string =>
  path.join(path.dirname(outDir), `.${path.basename(outDir)}.skllz-${role}`);

const isOurs = async (dir: string): Promise<boolean> => (await readOutputOwner(dir)).kind === "ours";

export const recoverOutput = async (outDir: string): Promise<string[]> => {
  const previous = sibling(outDir, "previous");
  await rm(sibling(outDir, "staging"), { recursive: true, force: true });
  if (!(await isOurs(previous))) return [];
  if (await pathExists(outDir)) {
    await rm(previous, { recursive: true, force: true });
    return [];
  }
  await rename(previous, outDir);
  return [`restored ${outDir} from an apply that was interrupted`];
};

const swapInto = async (staging: string, outDir: string): Promise<void> => {
  const previous = sibling(outDir, "previous");
  const existed = await pathExists(outDir);
  if (existed) await rename(outDir, previous);
  try {
    await rename(staging, outDir);
  } catch (error) {
    if (existed) await rename(previous, outDir);
    throw error;
  }
  if (existed) await rm(previous, { recursive: true, force: true });
};

export const writeOutput = async (
  outDir: string,
  plugin: string,
  copies: readonly Copy[],
  rootOf: (source: string) => string,
): Promise<void> => {
  const staging = sibling(outDir, "staging");
  try {
    await rm(staging, { recursive: true, force: true });
    await build(staging, plugin, copies, rootOf);
    await swapInto(staging, outDir);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw new SkllzError(`cannot write the plugin to ${outDir}: ${errorMessage(error)}`);
  }
};
