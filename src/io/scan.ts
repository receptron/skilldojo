import path from "node:path";
import type { Config } from "../core/config.ts";
import { SKILL_FILE, discover } from "../core/discover.ts";
import { MANIFEST_FILE } from "../core/manifest.ts";
import { pluginRootOf } from "../core/plugin-root.ts";
import type { ScannedSkill } from "../core/scanned.ts";
import { errorMessage } from "../errors.ts";
import { hashSkill, listFiles, readTextIfExists } from "./files.ts";
import { sourceRoot } from "./paths.ts";

export type SourceScan = {
  skillsDir: string;
  dirs: Record<string, string>;
  hashes: Record<string, string>;
  files: string[];
};

export const scanSource = async (root: string, name: string, skillsDir?: string): Promise<SourceScan> => {
  const files = await listFiles(root);
  const discovery = discover(files, name, skillsDir);
  const entries = await Promise.all(
    Object.entries(discovery.skills).map(async ([skill, dir]) => [skill, await hashSkill(root, files, dir)]),
  );
  return { skillsDir: discovery.skillsDir, dirs: discovery.skills, hashes: Object.fromEntries(entries), files };
};

const scannedSkill = async (root: string, source: string, skill: string, scan: SourceScan): Promise<ScannedSkill> => {
  const dir = scan.dirs[skill] ?? "";
  const text = (await readTextIfExists(path.join(root, dir, SKILL_FILE))) ?? "";
  const manifestText = await readTextIfExists(path.join(root, dir, MANIFEST_FILE));
  const pluginRoot = pluginRootOf(scan.files, dir);
  return { source, skill, dir, hash: scan.hashes[skill] ?? "", text, pluginRoot, manifestText };
};

type Named = [string, Config["sources"][string]];

const scanNamed = async (home: string, [name, source]: Named): Promise<ScannedSkill[]> => {
  const root = sourceRoot(home, name, source);
  const scan = await scanSource(root, name, source.skillsDir);
  return Promise.all(Object.keys(scan.dirs).map((skill) => scannedSkill(root, name, skill, scan)));
};

export const scanEnabledSources = async (home: string, config: Config): Promise<ScannedSkill[]> => {
  const sources = Object.entries(config.sources).filter(([, source]) => source.enabled);
  return (await Promise.all(sources.map((named) => scanNamed(home, named)))).flat();
};

export type AllScanned = { scanned: ScannedSkill[]; unreadable: string[] };

const scanOrReport = async (home: string, named: Named): Promise<AllScanned> => {
  try {
    return { scanned: await scanNamed(home, named), unreadable: [] };
  } catch (error) {
    return { scanned: [], unreadable: [`${named[0]} (${errorMessage(error)})`] };
  }
};

export const scanAllSources = async (home: string, config: Config): Promise<AllScanned> => {
  const results = await Promise.all(Object.entries(config.sources).map((named) => scanOrReport(home, named)));
  return {
    scanned: results.flatMap((result) => result.scanned),
    unreadable: results.flatMap((result) => result.unreadable),
  };
};
