import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { entryKey, type DeclaredFile, type EntryFacts, type EntryRequest } from "../core/facts.ts";
import { isFolderPath, segmentsOf } from "../core/manifest.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { hashFile, isMissing } from "./files.ts";

const SKIPPED_DIRS = new Set([".git", "node_modules"]);
const MISSING: EntryFacts = { present: false };

type Kind = "file" | "folder" | "other" | "absent";

const kindOf = async (target: string): Promise<Kind> => {
  try {
    const stats = await lstat(target);
    if (stats.isDirectory()) return "folder";
    return stats.isFile() ? "file" : "other";
  } catch (error) {
    if (isMissing(error)) return "absent";
    throw new SkllzError(`cannot check ${target}: ${errorMessage(error)}`);
  }
};

const prefixes = (relative: string): string[] => {
  const segments = relative.split("/").filter((segment) => segment !== "");
  return segments.map((__segment, index) => segments.slice(0, index + 1).join("/"));
};

const realFoldersOnTheWay = async (root: string, relative: string): Promise<boolean> => {
  const kinds = await Promise.all(prefixes(relative).map((prefix) => kindOf(path.join(root, prefix))));
  return kinds.every((kind) => kind === "folder");
};

type Walked = { files: string[]; clean: boolean };

const walkFolder = async (root: string, relative: string): Promise<Walked> => {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  const children = await Promise.all(
    entries.map(async (entry): Promise<Walked> => {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory())
        return SKIPPED_DIRS.has(entry.name) ? { files: [], clean: true } : walkFolder(root, child);
      return entry.isFile() ? { files: [child], clean: true } : { files: [], clean: false };
    }),
  );
  return { files: children.flatMap((walked) => walked.files), clean: children.every((walked) => walked.clean) };
};

const hashed = (root: string, pluginRoot: string, files: readonly string[]): Promise<DeclaredFile[]> =>
  Promise.all(
    files.map(async (file) => ({
      path: pluginRoot === "" ? file : file.slice(pluginRoot.length + 1),
      hash: await hashFile(path.join(root, file)),
    })),
  );

const inspectEntry = async (root: string, request: EntryRequest): Promise<EntryFacts> => {
  const inSource = [request.pluginRoot, ...segmentsOf(request.path)].filter((part) => part !== "").join("/");
  const parent = inSource.includes("/") ? inSource.slice(0, inSource.lastIndexOf("/")) : "";
  if (!(await realFoldersOnTheWay(root, parent))) return MISSING;
  const kind = await kindOf(path.join(root, inSource));
  if (kind === "file" && !isFolderPath(request.path))
    return { present: true, files: await hashed(root, request.pluginRoot, [inSource]) };
  if (kind !== "folder" || !isFolderPath(request.path)) return MISSING;
  const walked = await walkFolder(root, inSource);
  return walked.clean ? { present: true, files: await hashed(root, request.pluginRoot, walked.files.sort()) } : MISSING;
};

export const inspectEntries = async (
  requests: readonly EntryRequest[],
  rootOf: (source: string) => string,
): Promise<Map<string, EntryFacts>> => {
  const unique = [...new Map(requests.map((request) => [entryKey(request), request])).values()];
  const facts = await Promise.all(unique.map((request) => inspectEntry(rootOf(request.source), request)));
  return new Map(unique.map((request, index) => [entryKey(request), facts[index] ?? MISSING]));
};
