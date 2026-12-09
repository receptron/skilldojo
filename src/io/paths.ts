import { homedir } from "node:os";
import path from "node:path";
import type { Source } from "../core/config.ts";

export const expandHome = (location: string): string => {
  if (location === "~") return homedir();
  return /^~[\\/]/.test(location) ? path.join(homedir(), location.slice(2)) : location;
};

export const skllzHome = (env: NodeJS.ProcessEnv = process.env): string =>
  env.SKLLZ_HOME ? path.resolve(env.SKLLZ_HOME) : path.join(homedir(), ".skllz");

export const claudeDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(homedir(), ".claude");

export const configPath = (home: string): string => path.join(home, "config.json");

export const sourceRoot = (home: string, name: string, source: Pick<Source, "kind" | "location">): string =>
  source.kind === "path" ? source.location : path.join(home, "sources", name);

export const outputDir = (outDir: string): string => path.resolve(expandHome(outDir));
