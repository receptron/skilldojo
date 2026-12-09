import { lstat, readdir, readlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { SKILL_FILE } from "../core/discover.ts";
import type { InstalledPlugin } from "../core/installed.ts";
import type { Elsewhere, InstalledWithSkills, Origin, SkillsDirPlugin, StandaloneSkill } from "../core/loaded.ts";
import { isValidName } from "../core/names.ts";
import { MARKER_FILE } from "../core/output.ts";
import { listInstalledPlugins } from "./claude.ts";
import { pathExists } from "./files.ts";

const PLUGIN_MANIFEST = path.join(".claude-plugin", "plugin.json");
const SKLLZ_WORKING = /^\..+\.skllz-(staging|previous)$/;

export const claudeSkillsRoot = (env: NodeJS.ProcessEnv = process.env): string =>
  path.join(env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(homedir(), ".claude"), "skills");

const folderNames = async (dir: string): Promise<string[]> => {
  try {
    return (await readdir(dir)).sort();
  } catch {
    return [];
  }
};

const skillsUnder = async (pluginDir: string): Promise<string[]> => {
  const names = await folderNames(path.join(pluginDir, "skills"));
  const isSkill = await Promise.all(names.map((name) => pathExists(path.join(pluginDir, "skills", name, SKILL_FILE))));
  return names.filter((name, index) => isValidName(name) && isSkill[index]);
};

export const withSkills = (plugins: readonly InstalledPlugin[]): Promise<InstalledWithSkills[]> =>
  Promise.all(
    plugins.map(async (plugin) => ({
      plugin,
      skills: plugin.installPath === undefined ? [] : await skillsUnder(plugin.installPath),
    })),
  );

type Found = { standalone: StandaloneSkill[]; skillsDirPlugins: SkillsDirPlugin[] };

const originOf = async (dir: string): Promise<Origin> =>
  (await lstat(dir)).isSymbolicLink() ? { kind: "link", target: await readlink(dir) } : { kind: "folder" };

const NOTHING: Found = { standalone: [], skillsDirPlugins: [] };

const inspect = async (root: string, name: string): Promise<Found> => {
  const dir = path.join(root, name);
  if (SKLLZ_WORKING.test(name) || (await pathExists(path.join(dir, MARKER_FILE)))) return NOTHING;
  if (await pathExists(path.join(dir, PLUGIN_MANIFEST)))
    return { standalone: [], skillsDirPlugins: [{ name, skills: await skillsUnder(dir) }] };
  if (!(await pathExists(path.join(dir, SKILL_FILE)))) return NOTHING;
  return { standalone: [{ name, origin: await originOf(dir) }], skillsDirPlugins: [] };
};

export const scanSkillsRoot = async (root: string): Promise<Found> => {
  const found = await Promise.all((await folderNames(root)).map((name) => inspect(root, name)));
  return {
    standalone: found.flatMap((item) => item.standalone),
    skillsDirPlugins: found.flatMap((item) => item.skillsDirPlugins),
  };
};

export type Seen = { elsewhere: Elsewhere; warnings: string[] };

export const gatherStandalone = async (): Promise<Seen> => {
  const skillsRoot = claudeSkillsRoot();
  return { elsewhere: { skillsRoot, installed: [], ...(await scanSkillsRoot(skillsRoot)) }, warnings: [] };
};

export const gatherElsewhere = async (): Promise<Seen> => {
  const [listed, standalone] = await Promise.all([listInstalledPlugins(), gatherStandalone()]);
  const installed = await withSkills(listed.ok ? listed.value : []);
  return { elsewhere: { ...standalone.elsewhere, installed }, warnings: listed.ok ? [] : [listed.error] };
};
