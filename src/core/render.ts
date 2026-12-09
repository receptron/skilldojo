import type { ScanDiff } from "./diff.ts";
import type { SourceState, TreeSkill, TreeSource } from "./tree.ts";

const STATE_MARK: Record<SourceState, string> = { on: "[x]", off: "[ ]", partial: "[-]" };

const markOf = (skill: TreeSkill): string => {
  if (skill.enabled) return "[x]";
  return skill.pulledBy === undefined ? "[ ]" : "[+]";
};

const skillLine = (skill: TreeSkill): string =>
  [
    `  ${markOf(skill)} ${skill.name}`,
    skill.as === undefined ? "" : ` -> ${skill.as}`,
    skill.pulledBy === undefined || skill.enabled ? "" : `  <- needed by ${skill.pulledBy.join(", ")}`,
  ].join("");

const sourceLine = (source: TreeSource): string =>
  `${STATE_MARK[source.state]} ${source.name}  ${source.enabledCount}/${source.skills.length} on  (${source.kind} ${source.location})`;

export const renderTree = (tree: readonly TreeSource[]): string[] =>
  tree.length === 0
    ? ['No sources yet. Add one with "skllz add <git-url|path>".']
    : tree.flatMap((source) => [sourceLine(source), ...source.skills.map(skillLine)]);

export const renderDiff = (source: string, diff: ScanDiff, appearedOn: boolean): string[] => {
  const lines = [
    ...diff.appeared.map((name) => `  + ${name}${appearedOn ? " (on)" : " (off: turn on with skllz on)"}`),
    ...diff.disappeared.map((name) => `  - ${name}`),
    ...diff.changed.map((name) => `  ~ ${name}`),
  ];
  return [`${source}: ${lines.length === 0 ? "no change" : `${lines.length} change(s)`}`, ...lines];
};
