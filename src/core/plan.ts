import { offWarnings, resolveClosure, type Selected } from "./closure.ts";
import type { Config } from "./config.ts";
import { entryKey, NO_FACTS, type Facts } from "./facts.ts";
import { isFolderPath, type FileEntry } from "./manifest.ts";
import { clashesOf, withAncestors, type Clash, type OutputNode } from "./nodes.ts";
import { underRoot } from "./plugin-root.ts";
import { PLUGIN_ROOT_PREFIX, references, skillOfReference, uncovered } from "./references.ts";
import { outputName, skillKey, type ScannedSkill } from "./scanned.ts";
import { isSkillEnabled } from "./tree.ts";
import { renameClashes, viaOf, type Renamed, type Via } from "./layout.ts";
import { own } from "./names.ts";

export type Copy = {
  source: string;
  skill: string;
  dir: string;
  hash: string;
  to: string;
  pulledBy: string[];
  via: Via;
};
export type FileCopy = { source: string; from: string; to: string; hash: string; entry: string; entryFrom: string };
export type Collision = { to: string; from: string[] };
export type Reference = { to: string; paths: string[] };
export type FolderCopy = { source: string; from: string; to: string };
export type ApplyPlan = {
  copies: Copy[];
  renamed: Renamed[];
  files: FileCopy[];
  folders: FolderCopy[];
  collisions: Collision[];
  conflicts: Collision[];
  references: Reference[];
  missing: string[];
  errors: string[];
  warnings: string[];
  notes: string[];
};

type Findings = { errors: string[]; warnings: string[]; notes: string[] };
const noFindings = (): Findings => ({ errors: [], warnings: [], notes: [] });

const merge = (all: readonly Findings[]): Findings => ({
  errors: all.flatMap((item) => item.errors),
  warnings: all.flatMap((item) => item.warnings),
  notes: all.flatMap((item) => item.notes),
});

const isExplicit = (config: Config, scanned: ScannedSkill): boolean =>
  own(config.sources, scanned.source)?.skills[scanned.skill]?.as !== undefined;

const copyOf = (config: Config, item: Selected) => ({
  source: item.scanned.source,
  skill: item.scanned.skill,
  dir: item.scanned.dir,
  hash: item.scanned.hash,
  to: outputName(config, item.scanned),
  pulledBy: [...item.pulledBy].sort(),
  via: viaOf(config.plugin.layout, item),
  explicit: isExplicit(config, item.scanned),
});

type Names = ReadonlyMap<string, string>;

const namedCopies = (config: Config, selected: readonly Selected[], facts: Facts) => {
  const { named, renamed } = renameClashes(
    selected.map((item) => copyOf(config, item)),
    facts.taken ?? new Set(),
  );
  const copies = named
    .map(({ explicit: __explicit, ...copy }): Copy => copy)
    .sort((a, b) => a.to.localeCompare(b.to) || a.source.localeCompare(b.source));
  return { copies, renamed, names: new Map(copies.map((copy) => [`${copy.source}/${copy.skill}`, copy.to])) };
};

type Declared = { files: FileCopy[]; folders: FolderCopy[]; findings: Findings };

const folderOf = (source: string, pluginRoot: string, entry: FileEntry): FolderCopy[] => {
  if (!isFolderPath(entry.path)) return [];
  const to = entry.path.slice(0, -1);
  return [{ source, from: underRoot(pluginRoot, to), to }];
};

const entryFiles = (item: Selected, entry: FileEntry, facts: Facts): Declared => {
  const { source, pluginRoot } = item.scanned;
  const found = facts.entries.get(entryKey({ source, pluginRoot, path: entry.path }));
  if (found?.present === true) {
    const files = found.files.map((file) => ({
      source,
      from: underRoot(pluginRoot, file.path),
      to: file.path,
      hash: file.hash,
      entry: entry.path,
      entryFrom: underRoot(pluginRoot, entry.path),
    }));
    return { files, folders: folderOf(source, pluginRoot, entry), findings: noFindings() };
  }
  const key = skillKey(item.scanned);
  const findings = noFindings();
  if (entry.required) findings.errors.push(`${key} needs ${entry.path}, which is missing in source ${source}`);
  else findings.warnings.push(`${key} can use ${entry.path}, which is missing in source ${source}; skipped`);
  return { files: [], folders: [], findings };
};

const uniqueFiles = (files: readonly FileCopy[]): FileCopy[] =>
  [...new Map(files.map((file) => [`${file.source}\0${file.from}`, file])).values()].sort((a, b) =>
    a.to.localeCompare(b.to),
  );

const uniqueFolders = (folders: readonly FolderCopy[]): FolderCopy[] =>
  [...new Map(folders.map((folder) => [`${folder.source}\0${folder.from}`, folder])).values()].sort((a, b) =>
    a.to.localeCompare(b.to),
  );

const filesOf = (selected: readonly Selected[], facts: Facts): Declared => {
  const results = selected.flatMap((item) =>
    (item.manifest?.files ?? []).map((entry) => entryFiles(item, entry, facts)),
  );
  return {
    files: uniqueFiles(results.flatMap((result) => result.files)),
    folders: uniqueFolders(results.flatMap((result) => result.folders)),
    findings: merge(results.map((r) => r.findings)),
  };
};

const NOT_CHECKED = "not checked: skllz cannot read the installed plugins yet";

const externalFindings = (item: Selected, facts: Facts): Findings => {
  const key = skillKey(item.scanned);
  const findings = noFindings();
  (item.manifest?.plugins ?? []).forEach((entry) => {
    (entry.required ? findings.warnings : findings.notes).push(
      `${key} needs plugin ${entry.name} (${entry.source}); ${NOT_CHECKED}`,
    );
  });
  (item.manifest?.commands ?? [])
    .filter((entry) => !facts.commands.has(entry.name))
    .forEach((entry) => {
      (entry.required ? findings.warnings : findings.notes).push(
        `${key} needs command ${entry.name}, which is not on the PATH`,
      );
    });
  return findings;
};

const namedSkills = (item: Selected): string[] => [
  ...new Set([
    ...(item.manifest?.skills ?? []).map((entry) => entry.name),
    ...references(item.scanned.text).flatMap((reference) => skillOfReference(reference) ?? []),
  ]),
];

const renameWarnings = (names: Names, selected: readonly Selected[]): string[] =>
  selected.flatMap((item) =>
    namedSkills(item).flatMap((name) => {
      const as = names.get(`${item.scanned.source}/${name}`);
      return as === undefined || as === name
        ? []
        : [`${skillKey(item.scanned)} refers to ${item.scanned.source}/${name} by name, but it is copied as ${as}`];
    }),
  );

const referencesOf = (names: Names, selected: readonly Selected[]): Reference[] =>
  selected
    .map((item) => ({
      to: names.get(skillKey(item.scanned)) ?? item.scanned.skill,
      paths: uncovered(item.manifest, item.scanned.text).map((path) => `${PLUGIN_ROOT_PREFIX}${path}`),
    }))
    .filter((reference) => reference.paths.length > 0)
    .sort((a, b) => a.to.localeCompare(b.to));

const nodesOf = (copies: readonly Copy[], files: readonly FileCopy[], folders: readonly FolderCopy[]): OutputNode[] => [
  ...copies.flatMap((copy) =>
    withAncestors({ path: `skills/${copy.to}`, kind: "skill", identity: `${copy.source}/${copy.skill}` }),
  ),
  ...files.flatMap((file) => withAncestors({ path: file.to, kind: "file", identity: `${file.source}/${file.from}` })),
  ...folders.flatMap((folder) =>
    withAncestors({ path: folder.to, kind: "folder", identity: `${folder.source}/${folder.from}/` }),
  ),
];

const asCollision = (clash: Clash): Collision => ({
  to: clash.kind === "skills" ? clash.path.slice("skills/".length) : clash.path,
  from: clash.from,
});

const missingOf = (config: Config, scanned: readonly ScannedSkill[]): string[] => {
  const found = new Set(scanned.map(skillKey));
  return Object.entries(config.sources)
    .flatMap(([name, source]) =>
      Object.keys(source.skills)
        .filter((skill) => isSkillEnabled(source, skill))
        .map((skill) => `${name}/${skill}`),
    )
    .filter((key) => !found.has(key))
    .sort();
};

export const buildPlan = (config: Config, scanned: readonly ScannedSkill[], facts: Facts = NO_FACTS): ApplyPlan => {
  const closure = resolveClosure(config, scanned);
  const { copies, renamed: autoRenamed, names } = namedCopies(config, closure.selected, facts);
  const { files, folders, findings } = filesOf(closure.selected, facts);
  const external = merge(closure.selected.map((item) => externalFindings(item, facts)));
  const renamed = { ...noFindings(), warnings: renameWarnings(names, closure.selected) };
  const off = { ...noFindings(), warnings: offWarnings(closure.off, names.values()) };
  const all = merge([{ ...closure, notes: [] }, off, findings, external, renamed]);
  const clashes = clashesOf(nodesOf(copies, files, folders));
  return {
    copies,
    renamed: autoRenamed,
    files,
    folders,
    collisions: clashes.filter((clash) => clash.kind === "skills").map(asCollision),
    conflicts: clashes.filter((clash) => clash.kind === "files").map(asCollision),
    references: referencesOf(names, closure.selected),
    missing: missingOf(config, scanned),
    ...all,
  };
};
