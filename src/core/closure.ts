import type { Config } from "./config.ts";
import { outputKey, type Manifest } from "./manifest.ts";
import { isOn, manifestOf, outputName, skillKey, type ScannedSkill } from "./scanned.ts";

export type Selected = { scanned: ScannedSkill; manifest: Manifest | null; pulledBy: string[] };
export type Closure = { selected: Selected[]; errors: string[]; warnings: string[] };

type SkillEntry = Manifest["skills"][number];
type OffReference = { from: string; key: string; name: string };
type State = {
  config: Config;
  index: Map<string, ScannedSkill>;
  selected: Map<string, Selected>;
  errors: string[];
  warnings: string[];
  off: OffReference[];
};

const select = (state: State, scanned: ScannedSkill, pulledBy: string[]): Selected => {
  const manifest = manifestOf(state.config, scanned);
  if (!manifest.ok) state.errors.push(`${skillKey(scanned)}: ${manifest.error}`);
  const selected = { scanned, manifest: manifest.ok ? manifest.value : null, pulledBy };
  state.selected.set(skillKey(scanned), selected);
  return selected;
};

const reportAbsent = (state: State, from: string, source: string, entry: SkillEntry): void => {
  const message = `${from} ${entry.required ? "needs" : "can use"} skill ${entry.name}, which is not in source ${source}`;
  (entry.required ? state.errors : state.warnings).push(message);
};

const follow = (state: State, item: Selected, entry: SkillEntry): Selected[] => {
  const from = skillKey(item.scanned);
  const key = `${item.scanned.source}/${entry.name}`;
  if (key === from) return [];
  const target = state.index.get(key);
  if (target === undefined) {
    reportAbsent(state, from, item.scanned.source, entry);
    return [];
  }
  const existing = state.selected.get(key);
  if (existing !== undefined) {
    if (entry.required && existing.pulledBy.length > 0 && !existing.pulledBy.includes(from))
      existing.pulledBy.push(from);
    return [];
  }
  if (!entry.required) {
    state.off.push({ from, key, name: entry.name });
    return [];
  }
  return [select(state, target, [from])];
};

const offWarnings = (state: State): string[] => {
  const provided = new Set(
    [...state.selected.values()].map((item) => outputKey(outputName(state.config, item.scanned))),
  );
  return state.off
    .filter((reference) => !provided.has(outputKey(reference.name)))
    .map((reference) => `${reference.from} can use ${reference.key}, which is off`);
};

const visit = (state: State, frontier: readonly Selected[]): void => {
  const next = frontier.flatMap((item) => (item.manifest?.skills ?? []).flatMap((entry) => follow(state, item, entry)));
  if (next.length > 0) visit(state, next);
};

export const resolveClosure = (config: Config, scanned: readonly ScannedSkill[]): Closure => {
  const state: State = {
    config,
    index: new Map(scanned.map((item) => [skillKey(item), item])),
    selected: new Map(),
    errors: [],
    warnings: [],
    off: [],
  };
  const roots = scanned
    .filter((item) => isOn(config, item))
    .sort((a, b) => skillKey(a).localeCompare(skillKey(b)))
    .map((item) => select(state, item, []));
  visit(state, roots);
  return {
    selected: [...state.selected.values()],
    errors: state.errors,
    warnings: [...state.warnings, ...offWarnings(state)],
  };
};
