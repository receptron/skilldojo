import { defaultConfig, parseConfig, type Config } from "../core/config.ts";
import { SkllzError } from "../errors.ts";
import { parseJsonText, readTextIfExists, writeJsonAtomic } from "./files.ts";
import { configPath } from "./paths.ts";

export const loadConfig = async (home: string): Promise<Config> => {
  const file = configPath(home);
  const text = await readTextIfExists(file);
  if (text === null) return defaultConfig();
  const parsed = parseConfig(parseJsonText(text, file));
  if (!parsed.ok) throw new SkllzError(`${file}: ${parsed.error}`);
  return parsed.value;
};

export const saveConfig = (home: string, config: Config): Promise<void> => writeJsonAtomic(configPath(home), config);
