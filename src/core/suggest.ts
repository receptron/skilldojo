import { pathProblem } from "./manifest.ts";
import { skillMentions } from "./mentions.ts";
import { isValidName } from "./names.ts";
import { PLUGIN_ROOT_PREFIX, references } from "./references.ts";

type SkillSuggestion = { name: string; required?: false };
export type SuggestedManifest = { version: 1; files?: { path: string }[]; skills?: SkillSuggestion[] };
export type Suggestion = { manifest: SuggestedManifest; leftOut: string[] };

const SKILL_REFERENCE = /^skills\/([^/]*)(?:\/|$)/;

type Sorted = { files: string[]; required: string[]; leftOut: string[] };

const leaveOut = (sorted: Sorted, reference: string, problem: string): Sorted => ({
  ...sorted,
  leftOut: [...sorted.leftOut, `${PLUGIN_ROOT_PREFIX}${reference} ${problem}`],
});

const sortReference = (sorted: Sorted, reference: string): Sorted => {
  const skill = SKILL_REFERENCE.exec(reference)?.[1];
  if (skill !== undefined)
    return isValidName(skill)
      ? { ...sorted, required: [...sorted.required, skill] }
      : leaveOut(sorted, reference, `is under skills/ but "${skill}" is not a skill name`);
  const problem = pathProblem(reference);
  return problem === null ? { ...sorted, files: [...sorted.files, reference] } : leaveOut(sorted, reference, problem);
};

export const suggestManifest = (text: string, siblings: readonly string[], self: string): Suggestion => {
  const sorted = references(text).reduce(sortReference, {
    files: [],
    required: [],
    leftOut: [],
  } satisfies Sorted);
  const required = [...new Set(sorted.required)].sort();
  const optional = skillMentions(text, siblings, self).filter((name) => !required.includes(name));
  const skills: SkillSuggestion[] = [
    ...required.map((name) => ({ name })),
    ...optional.map((name): SkillSuggestion => ({ name, required: false })),
  ];
  const manifest: SuggestedManifest = {
    version: 1,
    ...(sorted.files.length === 0 ? {} : { files: sorted.files.map((path) => ({ path })) }),
    ...(skills.length === 0 ? {} : { skills }),
  };
  return { manifest, leftOut: sorted.leftOut };
};
