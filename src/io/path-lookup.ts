import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";

const WINDOWS_DEFAULT_EXTENSIONS = ".COM;.EXE;.BAT;.CMD";

const extensionsOf = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] =>
  platform === "win32" ? ["", ...(env.PATHEXT ?? WINDOWS_DEFAULT_EXTENSIONS).split(";").filter(Boolean)] : [""];

const isRunnable = async (candidate: string, platform: NodeJS.Platform): Promise<boolean> => {
  try {
    if (!(await stat(candidate)).isFile()) return false;
    if (platform !== "win32") await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export const isOnPath = async (
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> => {
  if (name.includes("/") || name.includes("\\")) return false;
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  const candidates = dirs.flatMap((dir) =>
    extensionsOf(env, platform).map((extension) => path.join(dir, name + extension)),
  );
  const found = await Promise.all(candidates.map((candidate) => isRunnable(candidate, platform)));
  return found.some(Boolean);
};

export const commandsOnPath = async (names: readonly string[]): Promise<Set<string>> => {
  const found = await Promise.all(names.map(async (name): Promise<[string, boolean]> => [name, await isOnPath(name)]));
  return new Set(found.filter(([, present]) => present).map(([name]) => name));
};
