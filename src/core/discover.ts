import { isValidName } from "./names.ts";

export const SKILL_FILE = "SKILL.md";
export const SINGLE_SKILL = ".";
const AUTO_LAYOUTS: readonly string[] = ["skills", ".claude/skills", "", SINGLE_SKILL];

export type Discovery = { skillsDir: string; skills: Record<string, string> };

const childSkills = (files: readonly string[], skillsDir: string): Record<string, string> => {
  const prefix = skillsDir === "" ? "" : `${skillsDir.replace(/\/+$/, "")}/`;
  const entries = files
    .filter((file) => file.startsWith(prefix))
    .flatMap((file): [string, string][] => {
      const [name, leaf, ...rest] = file.slice(prefix.length).split("/");
      const isSkill = name !== undefined && leaf === SKILL_FILE && rest.length === 0 && isValidName(name);
      return isSkill ? [[name, `${prefix}${name}`]] : [];
    });
  return Object.fromEntries(entries);
};

const singleSkill = (files: readonly string[], fallbackName: string): Record<string, string> =>
  files.includes(SKILL_FILE) && isValidName(fallbackName) ? { [fallbackName]: "" } : {};

export const skillsIn = (files: readonly string[], skillsDir: string, fallbackName: string): Record<string, string> =>
  skillsDir === SINGLE_SKILL ? singleSkill(files, fallbackName) : childSkills(files, skillsDir);

export const discover = (files: readonly string[], fallbackName: string, skillsDir?: string): Discovery => {
  if (skillsDir !== undefined) return { skillsDir, skills: skillsIn(files, skillsDir, fallbackName) };
  const found = AUTO_LAYOUTS.map((dir) => ({ skillsDir: dir, skills: skillsIn(files, dir, fallbackName) })).find(
    (discovery) => Object.keys(discovery.skills).length > 0,
  );
  return found ?? { skillsDir: "skills", skills: {} };
};
