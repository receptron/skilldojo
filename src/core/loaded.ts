import type { InstalledPlugin } from "./installed.ts";
import { outputKey } from "./manifest.ts";

export type InstalledWithSkills = { plugin: InstalledPlugin; skills: string[] };
export type Origin = { kind: "folder" } | { kind: "link"; target: string };
export type StandaloneSkill = { name: string; origin: Origin };
export type SkillsDirPlugin = { name: string; skills: string[] };

export type Elsewhere = {
  skillsRoot: string;
  installed: InstalledWithSkills[];
  standalone: StandaloneSkill[];
  skillsDirPlugins: SkillsDirPlugin[];
};

export type WrittenSkill = { to: string; source: string; skill: string };

type Loader = { names: readonly string[]; where: string; remedy: string };

const loadersOf = (elsewhere: Elsewhere): Loader[] => [
  ...elsewhere.installed
    .filter(({ plugin }) => plugin.enabled)
    .map(({ plugin, skills }) => ({
      names: skills,
      where: `plugin ${plugin.id}`,
      remedy: `"claude plugin disable ${plugin.id}"`,
    })),
  ...elsewhere.skillsDirPlugins.map((plugin) => ({
    names: plugin.skills,
    where: `plugin ${plugin.name}@skills-dir`,
    remedy: `removing ${elsewhere.skillsRoot}/${plugin.name}`,
  })),
  ...elsewhere.standalone.map((skill) => ({
    names: [skill.name],
    where: `the standalone skill ${elsewhere.skillsRoot}/${skill.name}`,
    remedy: `removing that folder`,
  })),
];

const sharedWith = (written: WrittenSkill, loader: Loader): string[] =>
  loader.names.some((name) => outputKey(name) === outputKey(written.to))
    ? [
        `${written.to} is also loaded from ${loader.where}; ${loader.remedy} or "skllz off ${written.source}/${written.skill}" leaves one`,
      ]
    : [];

export const sharedNames = (written: readonly WrittenSkill[], elsewhere: Elsewhere): string[] => {
  const loaders = loadersOf(elsewhere);
  return written.flatMap((skill) => loaders.flatMap((loader) => sharedWith(skill, loader)));
};

const mark = (enabled: boolean): string => (enabled ? "[x]" : "[ ]");

const installedLines = (installed: readonly InstalledWithSkills[]): string[] => {
  const fromMarketplaces = installed.filter(({ plugin }) => plugin.installPath !== undefined);
  const builtIn = installed.filter(({ plugin }) => plugin.installPath === undefined);
  return [
    ...(fromMarketplaces.length === 0 ? [] : ["installed plugins:"]),
    ...fromMarketplaces.map(
      ({ plugin, skills }) => `  ${mark(plugin.enabled)} ${plugin.id}  ${plugin.scope}, ${skills.length} skill(s)`,
    ),
    ...(builtIn.length === 0 ? [] : ["built-in plugins:"]),
    ...builtIn.map(({ plugin }) => `  ${mark(plugin.enabled)} ${plugin.id}`),
  ];
};

const standaloneLine = (elsewhere: Elsewhere): string[] => {
  const count = elsewhere.standalone.length;
  if (count === 0) return [];
  const linked = elsewhere.standalone.filter((skill) => skill.origin.kind === "link").length;
  return [`standalone skills in ${elsewhere.skillsRoot}: ${count}${linked === 0 ? "" : ` (${linked} linked)`}`];
};

export const elsewhereLines = (elsewhere: Elsewhere): string[] => [
  ...installedLines(elsewhere.installed),
  ...elsewhere.skillsDirPlugins.map(
    (plugin) => `other plugin in ${elsewhere.skillsRoot}: ${plugin.name} (${plugin.skills.length} skill(s))`,
  ),
  ...standaloneLine(elsewhere),
];

export type ElsewhereData = {
  skillsRoot: string;
  installed: { id: string; enabled: boolean; scope: string; builtIn: boolean; skills: string[] }[];
  skillsDirPlugins: SkillsDirPlugin[];
  standalone: StandaloneSkill[];
};

export const elsewhereData = (elsewhere: Elsewhere): ElsewhereData => ({
  skillsRoot: elsewhere.skillsRoot,
  installed: elsewhere.installed.map(({ plugin, skills }) => ({
    id: plugin.id,
    enabled: plugin.enabled,
    scope: plugin.scope,
    builtIn: plugin.installPath === undefined,
    skills,
  })),
  skillsDirPlugins: elsewhere.skillsDirPlugins,
  standalone: elsewhere.standalone,
});
