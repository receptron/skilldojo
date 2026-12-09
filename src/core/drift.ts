import type { EntryFacts } from "./facts.ts";
import { parseManifestText, type Manifest } from "./manifest.ts";
import { skillMentions } from "./mentions.ts";
import { PLUGIN_ROOT_PREFIX, uncovered } from "./references.ts";

export type DriftInput = {
  skill: string;
  text: string;
  manifestText: string | null;
  siblings: readonly string[];
  facts: ReadonlyMap<string, EntryFacts>;
};

export type Drift = { errors: string[]; suggestions: string[] };

const missingPaths = (manifest: Manifest, facts: ReadonlyMap<string, EntryFacts>): string[] => [
  ...manifest.files
    .filter((entry) => facts.get(entry.path)?.present !== true)
    .map((entry) => `files entry ${entry.path} does not exist in the source`),
  ...manifest.mentions
    .filter((mention) => facts.get(mention)?.present !== true)
    .map((mention) => `mentions entry ${mention} does not exist in the source`),
];

const missingSkills = (manifest: Manifest, siblings: readonly string[]): string[] =>
  manifest.skills
    .filter((entry) => !siblings.includes(entry.name))
    .map((entry) => `skills entry ${entry.name} names no skill in the source`);

const uncoveredErrors = (manifest: Manifest | null, text: string): string[] =>
  uncovered(manifest, text).map(
    (reference) =>
      `${PLUGIN_ROOT_PREFIX}${reference} is not covered by ${manifest === null ? "a skill-deps.json" : "skill-deps.json"}`,
  );

const mentionSuggestions = (manifest: Manifest | null, input: DriftInput): string[] => {
  const named = new Set((manifest?.skills ?? []).map((entry) => entry.name));
  return skillMentions(input.text, input.siblings, input.skill)
    .filter((name) => !named.has(name))
    .map((name) => `/${name} is mentioned, but no skills entry names it`);
};

export const driftOf = (input: DriftInput): Drift => {
  const parsed = input.manifestText === null ? null : parseManifestText(input.manifestText);
  if (parsed !== null && !parsed.ok) return { errors: [`skill-deps.json: ${parsed.error}`], suggestions: [] };
  const manifest = parsed?.value ?? null;
  const errors = [
    ...uncoveredErrors(manifest, input.text),
    ...(manifest === null ? [] : [...missingPaths(manifest, input.facts), ...missingSkills(manifest, input.siblings)]),
  ];
  return { errors, suggestions: mentionSuggestions(manifest, input) };
};
