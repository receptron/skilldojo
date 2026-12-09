import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { describeIssues } from "../core/issues.ts";
import {
  knownMarketplacesSchema,
  marketplaceManifestSchema,
  type KnownMarketplaces,
  type MarketplaceManifest,
} from "../core/import-plugin.ts";
import { skillsLockSchema, type SkillsLock } from "../core/import-skills.ts";
import { SkllzError } from "../errors.ts";
import { parseJsonText, readTextIfExists } from "./files.ts";
import { claudeDir } from "./paths.ts";

const PROJECT_LOCK = "skills-lock.json";
const GLOBAL_LOCK = ".skill-lock.json";

const readParsed = async <T>(file: string, schema: z.ZodType<T>): Promise<T | null> => {
  const text = await readTextIfExists(file);
  if (text === null) return null;
  const parsed = schema.safeParse(parseJsonText(text, file));
  if (!parsed.success) throw new SkllzError(`${file}: ${describeIssues(parsed.error)}`);
  return parsed.data;
};

export const knownMarketplacesFile = (env: NodeJS.ProcessEnv = process.env): string =>
  path.join(claudeDir(env), "plugins", "known_marketplaces.json");

export const readKnownMarketplaces = async (env: NodeJS.ProcessEnv = process.env): Promise<KnownMarketplaces> => {
  const file = knownMarketplacesFile(env);
  const known = await readParsed(file, knownMarketplacesSchema);
  if (known === null) throw new SkllzError(`${file} does not exist; no marketplace has been added to Claude Code`);
  return known;
};

const installLocation = (known: KnownMarketplaces[string]): string | null =>
  "installLocation" in known && typeof known.installLocation === "string" ? known.installLocation : null;

export const readMarketplaceManifest = async (
  known: KnownMarketplaces[string],
): Promise<MarketplaceManifest | null> => {
  const location = installLocation(known);
  if (location === null) return null;
  return readParsed(path.join(location, ".claude-plugin", "marketplace.json"), marketplaceManifestSchema);
};

export const defaultLockFile = (env: NodeJS.ProcessEnv = process.env): string =>
  env.XDG_STATE_HOME
    ? path.join(path.resolve(env.XDG_STATE_HOME), "skills", GLOBAL_LOCK)
    : path.join(homedir(), ".agents", GLOBAL_LOCK);

export const isProjectLock = (file: string): boolean => path.basename(file) === PROJECT_LOCK;

export const readSkillsLock = async (file: string): Promise<SkillsLock> => {
  const lock = await readParsed(file, skillsLockSchema);
  if (lock === null) throw new SkllzError(`${file} does not exist; nothing was installed with "npx skills" there`);
  return lock;
};
