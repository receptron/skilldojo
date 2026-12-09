import { writeFile } from "node:fs/promises";
import path from "node:path";
import { driftOf, type Drift } from "../core/drift.ts";
import { entryKey, type EntryFacts, type EntryRequest } from "../core/facts.ts";
import { MANIFEST_FILE, parseManifestText } from "../core/manifest.ts";
import { suggestManifest } from "../core/suggest.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { inspectEntries } from "../io/declared.ts";
import { locateSkillFolder, type SkillFolder } from "../io/skill-folder.ts";
import { output, type Command, type CommandOutput } from "./context.ts";

const USAGE = 'usage: "skllz deps check <skill-folder>..." or "skllz deps suggest <skill-folder>"';
const SOURCE = "source";

const declaredPaths = (found: SkillFolder): string[] => {
  const parsed = found.manifestText === null ? null : parseManifestText(found.manifestText);
  return parsed?.ok === true ? [...parsed.value.files.map((entry) => entry.path), ...parsed.value.mentions] : [];
};

const factsOf = async (found: SkillFolder): Promise<Map<string, EntryFacts>> => {
  const requests: EntryRequest[] = declaredPaths(found).map((entry) => ({
    source: SOURCE,
    pluginRoot: found.pluginRoot,
    path: entry,
  }));
  const inspected = await inspectEntries(requests, () => found.root);
  return new Map(requests.map((request) => [request.path, inspected.get(entryKey(request)) ?? { present: false }]));
};

const checkOne = async (folder: string): Promise<{ folder: string } & Drift> => {
  const found = await locateSkillFolder(folder);
  return { folder, ...driftOf({ ...found, facts: await factsOf(found) }) };
};

const checkLines = (result: { folder: string } & Drift): string[] => [
  `${result.folder}: ${result.errors.length === 0 ? "ok" : `${result.errors.length} problem(s)`}`,
  ...result.errors.map((error) => `  error: ${error}`),
  ...result.suggestions.map((suggestion) => `  suggestion: ${suggestion}`),
];

const check = async (folders: readonly string[]): Promise<CommandOutput> => {
  if (folders.length === 0) throw new SkllzError(USAGE);
  const results = await Promise.all(folders.map(checkOne));
  const failed = results.some((result) => result.errors.length > 0);
  return { ...output({ results, ok: !failed }, results.flatMap(checkLines)), failed };
};

const writeNew = async (file: string, text: string): Promise<void> => {
  try {
    await writeFile(file, text, { flag: "wx" });
  } catch (error) {
    const exists = error instanceof Error && "code" in error && error.code === "EEXIST";
    throw new SkllzError(
      exists ? `${file} already exists; edit it, or delete it first` : `cannot write ${file}: ${errorMessage(error)}`,
    );
  }
};

const suggest = async (folders: readonly string[], dryRun: boolean): Promise<CommandOutput> => {
  const [folder] = folders;
  if (folder === undefined || folders.length > 1) throw new SkllzError(USAGE);
  const found = await locateSkillFolder(folder);
  const { manifest, leftOut } = suggestManifest(found.text, found.siblings, found.skill);
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  const file = path.join(folder, MANIFEST_FILE);
  if (!dryRun) await writeNew(file, text);
  const lines = dryRun
    ? text.trimEnd().split("\n")
    : [`wrote ${file}; move reading material to "mentions" and mark what is optional`];
  return output(
    { file, manifest, leftOut, dryRun },
    lines,
    leftOut.map((item) => `left out ${item}`),
  );
};

export const deps: Command = async (context, args) => {
  const [sub, ...folders] = args;
  if (sub === "check") return check(folders);
  if (sub === "suggest") return suggest(folders, context.options.dryRun);
  throw new SkllzError(USAGE);
};
