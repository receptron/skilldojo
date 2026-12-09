export type ApplyOutcome =
  { ok: true; lines: string[]; warnings: string[]; notes: string[] } | { ok: false; error: string };
export type Panel = { kind: "preview"; lines: string[]; canApply: boolean } | { kind: "result"; lines: string[] };

const annotations = (outcome: { warnings: string[]; notes: string[] }): string[] => [
  ...outcome.warnings.map((warning) => `warning: ${warning}`),
  ...outcome.notes.map((note) => `note: ${note}`),
];

const errorLines = (heading: string, error: string): string[] => [heading, ...error.split("\n")];

export const previewPanel = (outcome: ApplyOutcome): Panel => {
  if (!outcome.ok)
    return {
      kind: "preview",
      canApply: false,
      lines: errorLines("apply would stop; nothing is written:", outcome.error),
    };
  const [summary = "", ...rest] = outcome.lines;
  return { kind: "preview", canApply: true, lines: [summary, ...annotations(outcome), ...rest] };
};

export const resultPanel = (outcome: ApplyOutcome): Panel => ({
  kind: "result",
  lines: outcome.ok ? [...outcome.lines, ...annotations(outcome)] : errorLines("not written:", outcome.error),
});

export const panelTitle = (panel: Panel): string =>
  panel.kind === "preview" ? "what skllz apply would write" : "skllz apply";

export const panelHint = (panel: Panel): string =>
  panel.kind === "preview" && panel.canApply ? "y writes the plugin  ·  any other key goes back" : "any key goes back";

export const fitPanel = (lines: readonly string[], height: number): string[] => {
  if (lines.length <= height) return [...lines];
  const shown = Math.max(0, height - 1);
  return [...lines.slice(0, shown), `… ${lines.length - shown} more line(s); "skllz apply --dry-run" lists them all`];
};
