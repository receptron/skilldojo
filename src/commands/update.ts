import { withSource, type Config, type Source } from "../core/config.ts";
import { diffScans, recordScan, type ScanDiff } from "../core/diff.ts";
import { own } from "../core/names.ts";
import { renderDiff } from "../core/render.ts";
import { SkllzError } from "../errors.ts";
import { loadConfig, saveConfig } from "../io/config-store.ts";
import { withLock } from "../io/lock.ts";
import { gitPull } from "../io/git.ts";
import { sourceRoot } from "../io/paths.ts";
import { scanSource } from "../io/scan.ts";
import { output, type Command } from "./context.ts";

type Updated = { name: string; source: Source; diff: ScanDiff };

const targets = (config: Config, args: readonly string[]): [string, Source][] => {
  const names = args.length > 0 ? [...args] : Object.keys(config.sources).sort();
  return names.map((name): [string, Source] => {
    const source = own(config.sources, name);
    if (source === undefined) throw new SkllzError(`no source named "${name}"`);
    return [name, source];
  });
};

const updateOne = async (home: string, name: string, source: Source): Promise<Updated> => {
  const root = sourceRoot(home, name, source);
  if (source.kind === "git") await gitPull(root);
  const scan = await scanSource(root, name, source.skillsDir);
  const diff = diffScans(source.lastScan, scan.hashes);
  return { name, source: recordScan(source, scan.hashes, source.newSkills === "on"), diff };
};

const updateLocked: Command = async (context, args) => {
  const config = await loadConfig(context.home);
  const updated = await Promise.all(
    targets(config, args).map(([name, source]) => updateOne(context.home, name, source)),
  );
  await saveConfig(
    context.home,
    updated.reduce((current, item) => withSource(current, item.name, item.source), config),
  );
  const lines = updated.flatMap((item) => renderDiff(item.name, item.diff, item.source.newSkills === "on"));
  return output({ updated: updated.map(({ name, diff }) => ({ name, ...diff })) }, lines);
};

export const update: Command = (context, args) => withLock(context.home, () => updateLocked(context, args));
