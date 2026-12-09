import { isFolderPath, type Manifest } from "./manifest.ts";
import { isValidName } from "./names.ts";

const REFERENCE = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^\s"'`)\]>,;]*)/g;
const TRAILING_PUNCTUATION = /[.:]+$/;
const SKILL_FOLDER = /^skills\/([^/]+)(?:\/|$)/;

export const PLUGIN_ROOT_PREFIX = "${CLAUDE_PLUGIN_ROOT}/";

export const references = (text: string): string[] => {
  const paths = [...text.matchAll(REFERENCE)].map((match) => (match[1] ?? "").replace(TRAILING_PUNCTUATION, ""));
  return [...new Set(paths.filter((path) => path !== "" && !path.includes("\\")))].sort();
};

export const skillOfReference = (reference: string): string | null => {
  const name = SKILL_FOLDER.exec(reference)?.[1];
  return name !== undefined && isValidName(name) ? name : null;
};

const coversPath = (entry: string, reference: string): boolean =>
  entry === reference || (isFolderPath(entry) && (reference.startsWith(entry) || `${reference}/` === entry));

export const isCovered = (manifest: Manifest, reference: string): boolean => {
  const skill = skillOfReference(reference);
  if (skill !== null) return manifest.skills.some((entry) => entry.name === skill);
  const entries = [...manifest.files.map((entry) => entry.path), ...manifest.mentions];
  return entries.some((entry) => coversPath(entry, reference));
};

export const uncovered = (manifest: Manifest | null, text: string): string[] =>
  references(text).filter((reference) => manifest === null || !isCovered(manifest, reference));
