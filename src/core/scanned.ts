import type { Config } from "./config.ts";
import { MANIFEST_FILE, parseManifestText, type Manifest } from "./manifest.ts";
import { own } from "./names.ts";
import { ok, type Result } from "./result.ts";
import { isSkillEnabled } from "./tree.ts";

export type ScannedSkill = {
  source: string;
  skill: string;
  dir: string;
  hash: string;
  text: string;
  pluginRoot: string;
  manifestText: string | null;
};

export const skillKey = (scanned: Pick<ScannedSkill, "source" | "skill">): string =>
  `${scanned.source}/${scanned.skill}`;

export const isOn = (config: Config, scanned: ScannedSkill): boolean => {
  const source = own(config.sources, scanned.source);
  return source !== undefined && isSkillEnabled(source, scanned.skill);
};

export const outputName = (config: Config, scanned: ScannedSkill): string =>
  own(config.sources, scanned.source)?.skills[scanned.skill]?.as ?? scanned.skill;

const configured = (config: Config, scanned: ScannedSkill): Manifest | undefined => {
  const dependencies = own(config.sources, scanned.source)?.dependencies;
  return dependencies === undefined ? undefined : own(dependencies, scanned.skill);
};

export const manifestOf = (config: Config, scanned: ScannedSkill): Result<Manifest | null> => {
  const fromConfig = configured(config, scanned);
  if (fromConfig !== undefined) return ok(fromConfig);
  if (scanned.manifestText === null) return ok(null);
  const parsed = parseManifestText(scanned.manifestText);
  return parsed.ok ? parsed : { ok: false, error: `${MANIFEST_FILE}: ${parsed.error}` };
};

export const manifestSourceOf = (config: Config, scanned: ScannedSkill): "config" | "skill" | "none" => {
  if (configured(config, scanned) !== undefined) return "config";
  return scanned.manifestText === null ? "none" : "skill";
};
