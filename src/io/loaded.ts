import { lstat, readdir, readlink } from "node:fs/promises";
import path from "node:path";
import { SKILL_FILE } from "../core/discover.ts";
import type { InstalledPlugin } from "../core/installed.ts";
import type { Elsewhere, InstalledWithSkills, Origin, SkillsDirPlugin, StandaloneSkill } from "../core/loaded.ts";
import { isValidName } from "../core/names.ts";
import { outputKey } from "../core/manifest.ts";
import { listInstalledPlugins } from "./claude.ts";
import { errorMessage } from "../errors.ts";
import { pathExists } from "./files.ts";
import { claudeDir } from "./paths.ts";
import { readOwner } from "./owned.ts";

const PLUGIN_MANIFEST = path.join(".claude-plugin", "plugin.json");
const SKLLZ_WORKING = /^\..+\.skllz-(staging|previous)$/;

export const claudeSkillsRoot = (env: NodeJS.ProcessEnv = process.env): string => path.join(claudeDir(env), "skills");

const folderNames = async (dir: string): Promise<string[]> => {
  try {
    return (await readdir(dir)).sort();
  } catch {
    return [];
  }
};

const readableExists = (target: string): Promise<boolean> => pathExists(target).catch(() => false);

const skillsUnder = async (pluginDir: string): Promise<string[]> => {
  const names = await folderNames(path.join(pluginDir, "skills"));
  const isSkill = await Promise.all(
    names.map((name) => readableExists(path.join(pluginDir, "skills", name, SKILL_FILE))),
  );
  return names.filter((name, index) => isValidName(name) && isSkill[index]);
};

export const withSkills = (plugins: readonly InstalledPlugin[]): Promise<InstalledWithSkills[]> =>
  Promise.all(
    plugins.map(async (plugin) => ({
      plugin,
      skills: plugin.installPath === undefined ? [] : await skillsUnder(plugin.installPath),
    })),
  );

type Found = { standalone: StandaloneSkill[]; skillsDirPlugins: SkillsDirPlugin[]; unreadable: string[] };

const originOf = async (dir: string): Promise<Origin> =>
  (await lstat(dir)).isSymbolicLink() ? { kind: "link", target: await readlink(dir) } : { kind: "folder" };

const NOTHING: Found = { standalone: [], skillsDirPlugins: [], unreadable: [] };

const inspect = async (root: string, name: string): Promise<Found> => {
  try {
    return await inspectEntry(path.join(root, name), name);
  } catch (error) {
    return { ...NOTHING, unreadable: [`cannot read ${path.join(root, name)}, skipped: ${errorMessage(error)}`] };
  }
};

const inspectEntry = async (dir: string, name: string): Promise<Found> => {
  if (SKLLZ_WORKING.test(name) || (await readOwner(dir)).kind === "ours") return NOTHING;
  if (await pathExists(path.join(dir, PLUGIN_MANIFEST)))
    return { ...NOTHING, skillsDirPlugins: [{ name, skills: await skillsUnder(dir) }] };
  if (!(await pathExists(path.join(dir, SKILL_FILE)))) return NOTHING;
  return { ...NOTHING, standalone: [{ name, origin: await originOf(dir) }] };
};

export const scanSkillsRoot = async (root: string, ignore: ReadonlySet<string> = new Set()): Promise<Found> => {
  const names = (await folderNames(root)).filter((name) => !ignore.has(outputKey(name)));
  const found = await Promise.all(names.map((name) => inspect(root, name)));
  return {
    standalone: found.flatMap((item) => item.standalone),
    skillsDirPlugins: found.flatMap((item) => item.skillsDirPlugins),
    unreadable: found.flatMap((item) => item.unreadable),
  };
};

export type Seen = { elsewhere: Elsewhere; warnings: string[] };

export const gatherStandalone = async (ignore: ReadonlySet<string> = new Set()): Promise<Seen> => {
  const skillsRoot = claudeSkillsRoot();
  const { unreadable, ...found } = await scanSkillsRoot(skillsRoot, ignore);
  return { elsewhere: { skillsRoot, installed: [], ...found }, warnings: unreadable };
};

export const gatherElsewhere = async (ignore: ReadonlySet<string> = new Set()): Promise<Seen> => {
  const [listed, standalone] = await Promise.all([listInstalledPlugins(), gatherStandalone(ignore)]);
  const installed = await withSkills(listed.ok ? listed.value : []);
  const warnings = [...(listed.ok ? [] : [listed.error]), ...standalone.warnings];
  return { elsewhere: { ...standalone.elsewhere, installed }, warnings };
};
