import path from "node:path";
import { emptySwitched, parseSwitched, type Switched } from "../core/switched.ts";
import { SkllzError } from "../errors.ts";
import { parseJsonText, readTextIfExists, writeJsonAtomic } from "./files.ts";

export const switchedPath = (home: string): string => path.join(home, "plugins-off.json");

export const loadSwitched = async (home: string): Promise<Switched> => {
  const file = switchedPath(home);
  const text = await readTextIfExists(file);
  if (text === null) return emptySwitched();
  const parsed = parseSwitched(parseJsonText(text, file));
  if (!parsed.ok) throw new SkllzError(`${file}: ${parsed.error}`);
  return parsed.value;
};

export const saveSwitched = (home: string, record: Switched): Promise<void> =>
  writeJsonAtomic(switchedPath(home), record);
