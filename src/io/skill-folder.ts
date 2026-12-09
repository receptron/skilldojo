import { realpath } from "node:fs/promises";
import path from "node:path";
import { SKILL_FILE, discover } from "../core/discover.ts";
import { MANIFEST_FILE } from "../core/manifest.ts";
import { pluginRootOf } from "../core/plugin-root.ts";
import { SkllzError, errorMessage } from "../errors.ts";
import { listFiles, readTextIfExists } from "./files.ts";
import { gitWorkTree } from "./git.ts";

export type SkillFolder = {
  folder: string;
  root: string;
  skill: string;
  pluginRoot: string;
  text: string;
  manifestText: string | null;
  siblings: string[];
};

const absolute = async (folder: string): Promise<string> => {
  try {
    return await realpath(path.resolve(folder));
  } catch (error) {
    throw new SkllzError(`cannot read ${folder}: ${errorMessage(error)}`);
  }
};

const portable = (relative: string): string => relative.split(path.sep).join("/");

const siblingsOf = (files: readonly string[], dir: string, skill: string): string[] => {
  if (dir === "") return [skill];
  const parent = path.posix.dirname(dir);
  return Object.keys(discover(files, skill, parent === "." ? "" : parent).skills);
};

export const locateSkillFolder = async (folder: string): Promise<SkillFolder> => {
  const dir = await absolute(folder);
  const text = await readTextIfExists(path.join(dir, SKILL_FILE));
  if (text === null) throw new SkllzError(`${folder} has no ${SKILL_FILE}`);
  const root = await gitWorkTree(dir);
  if (root === null)
    throw new SkllzError(`${folder} is not inside a git repository; deps reads the repository as the source`);
  const files = await listFiles(root);
  const relative = portable(path.relative(await absolute(root), dir));
  const skill = path.basename(dir);
  return {
    folder,
    root,
    skill,
    pluginRoot: pluginRootOf(files, relative),
    text,
    manifestText: await readTextIfExists(path.join(dir, MANIFEST_FILE)),
    siblings: siblingsOf(files, relative, skill),
  };
};
