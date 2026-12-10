import { isDeepStrictEqual } from "node:util";
import type { Config } from "./config.ts";
import { own } from "./names.ts";
import type { Result } from "./result.ts";
import { toggle } from "./toggle.ts";
import { buildTree, isSkillEnabled, type SourceState, type TreeSkill, type TreeSource } from "./tree.ts";
import type { ScannedSkill } from "./scanned.ts";
import { fitPanel, panelHint, panelTitle, type Panel } from "./tui-panel.ts";
import { cutToWidth } from "./width.ts";
import { viewOf, type TuiView } from "./tui-view.ts";
import { APPLY_NOTE } from "./notes.ts";

export type Key =
  | "up"
  | "down"
  | "top"
  | "bottom"
  | "open"
  | "close"
  | "toggle"
  | "save"
  | "apply"
  | "confirm"
  | "other"
  | "quit"
  | "abort";
export type Effect = "none" | "save" | "preview" | "apply" | "exit";
export type KeyPress = {
  name?: string | undefined;
  sequence?: string | undefined;
  ctrl?: boolean | undefined;
  shift?: boolean | undefined;
};
export const RESIZE_KEY = "resize";
export type Size = { rows: number; columns: number };
export type Row = { source: string; skill?: string };
export type TuiState = {
  config: Config;
  scanned: readonly ScannedSkill[];
  panel: Panel | null;
  applied: Config | null;
  saved: Config;
  open: readonly string[];
  cursor: number;
  top: number;
  message: string;
  quitArmed: boolean;
};

export const HELP_LINE = "↑↓ move  →← open/close  space on/off  s save  a apply  q quit  ^C quit unsaved";
const HEADER_LINES = 2;
const FOOTER_LINES = 1;
const STATE_MARK: Record<SourceState, string> = { on: "●", off: "○", partial: "◐" };
const PULLED_MARK = "+";
const INVERSE = "\x1b[7m";
const RESET = "\x1b[0m";

export const initialState = (config: Config, scanned: readonly ScannedSkill[] = [], message = ""): TuiState => ({
  config,
  scanned,
  panel: null,
  applied: null,
  saved: config,
  open: [],
  cursor: 0,
  top: 0,
  message,
  quitArmed: false,
});

export const isDirty = (state: TuiState): boolean => !isDeepStrictEqual(state.config, state.saved);

const PLAIN_KEYS: Readonly<Record<string, Key>> = {
  up: "up",
  k: "up",
  down: "down",
  j: "down",
  home: "top",
  end: "bottom",
  right: "open",
  l: "open",
  return: "open",
  enter: "open",
  left: "close",
  h: "close",
  space: "toggle",
  s: "save",
  a: "apply",
  y: "confirm",
  q: "quit",
  escape: "quit",
};

export const keyOf = (press: KeyPress): Key | null => {
  if (press.ctrl === true) return press.name === "c" ? "abort" : null;
  if (press.name === RESIZE_KEY) return null;
  if (press.name === "g") return press.shift === true ? "bottom" : "top";
  const mapped = press.name === undefined || press.shift === true ? undefined : own(PLAIN_KEYS, press.name);
  return mapped ?? (press.name === undefined && press.sequence === undefined ? null : "other");
};

const rowsOfSource = (source: TreeSource, open: readonly string[]): Row[] => [
  { source: source.name },
  ...(open.includes(source.name) ? source.skills.map((skill) => ({ source: source.name, skill: skill.name })) : []),
];

type Drawn = { tree: readonly TreeSource[]; view: TuiView };

const drawnOf = (state: TuiState): Drawn => {
  const view = viewOf(state.config, state.scanned);
  return { tree: buildTree(state.config, view.pulled), view };
};

const rowsFrom = (tree: readonly TreeSource[], open: readonly string[]): Row[] =>
  tree.flatMap((source) => rowsOfSource(source, open));

export const rowsOf = (state: TuiState): Row[] => rowsFrom(drawnOf(state).tree, state.open);

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

const moveTo = (state: TuiState, cursor: number): TuiState => ({
  ...state,
  cursor: clamp(cursor, 0, rowsOf(state).length - 1),
});

const rowAt = (state: TuiState): Row | undefined => rowsOf(state)[state.cursor];

const opened = (state: TuiState, row: Row): TuiState =>
  row.skill !== undefined || state.open.includes(row.source) ? state : { ...state, open: [...state.open, row.source] };

const closed = (state: TuiState, row: Row): TuiState => {
  const open = state.open.filter((name) => name !== row.source);
  const sourceRow = rowsOf({ ...state, open }).findIndex((other) => other.source === row.source);
  return moveTo({ ...state, open }, sourceRow);
};

const switchedConfig = (config: Config, row: Row): Result<Config> => {
  const source = own(config.sources, row.source);
  if (source === undefined) return { ok: false, error: `no source named "${row.source}"` };
  if (row.skill === undefined) return toggle(config, { source: row.source }, !source.enabled);
  return toggle(config, { source: row.source, skill: row.skill }, !isSkillEnabled(source, row.skill));
};

const switchMessage = (config: Config, row: Row): string => {
  const source = own(config.sources, row.source);
  if (source === undefined) return "";
  if (row.skill !== undefined) return `${row.source}/${row.skill}: ${isSkillEnabled(source, row.skill) ? "on" : "off"}`;
  const anyOn = Object.keys(source.lastScan).some((skill) => isSkillEnabled(source, skill));
  if (!source.enabled) return `${row.source}: off (its skills keep their choices)`;
  return anyOn ? `${row.source}: on` : `${row.source}: on, but none of its skills is; open it to switch them on`;
};

const switched = (state: TuiState, row: Row): TuiState => {
  const next = switchedConfig(state.config, row);
  if (!next.ok) return { ...state, message: next.error };
  return { ...state, config: next.value, message: switchMessage(next.value, row) };
};

const quitting = (state: TuiState): { state: TuiState; effect: Effect } =>
  !isDirty(state) || state.quitArmed
    ? { state, effect: "exit" }
    : {
        state: { ...state, quitArmed: true, message: "unsaved changes: s saves them, q again quits without saving" },
        effect: "none",
      };

const saving = (state: TuiState): { state: TuiState; effect: Effect } =>
  isDirty(state) ? { state, effect: "save" } : { state: { ...state, message: "nothing to save" }, effect: "none" };

const moved = (state: TuiState, key: Key): TuiState => {
  const row = rowAt(state);
  if (key === "up") return moveTo(state, state.cursor - 1);
  if (key === "down") return moveTo(state, state.cursor + 1);
  if (key === "top") return moveTo(state, 0);
  if (key === "bottom") return moveTo(state, rowsOf(state).length - 1);
  if (row === undefined) return state;
  if (key === "open") return opened(state, row);
  if (key === "close") return closed(state, row);
  return key === "toggle" ? switched(state, row) : state;
};

const panelStep = (state: TuiState, panel: Panel, key: Key): { state: TuiState; effect: Effect } => {
  if (panel.kind === "preview" && panel.plan !== null && key === "confirm") return { state, effect: "apply" };
  const message = panel.kind === "preview" ? "nothing written" : "";
  return { state: { ...state, panel: null, message }, effect: "none" };
};

export const step = (before: TuiState, key: Key): { state: TuiState; effect: Effect } => {
  const state = { ...before, message: "", quitArmed: before.quitArmed && key === "quit" };
  if (key === "abort") return { state, effect: "exit" };
  if (state.panel !== null) return panelStep(state, state.panel, key);
  if (key === "apply") return { state, effect: "preview" };
  if (key === "quit") return quitting(state);
  if (key === "save") return saving(state);
  return { state: moved(state, key), effect: "none" };
};

export const savedState = (state: TuiState): TuiState => ({
  ...state,
  saved: state.config,
  message: `saved; ${APPLY_NOTE}`,
});

export const saveFailed = (state: TuiState, error: string): TuiState => ({ ...state, message: `not saved: ${error}` });

const CHROME_LINES = HEADER_LINES + FOOTER_LINES;
const hasChrome = (size: Size): boolean => size.rows > CHROME_LINES;
const bodyHeight = (size: Size): number => (hasChrome(size) ? size.rows - CHROME_LINES : Math.max(1, size.rows));

export const scrolled = (state: TuiState, size: Size): TuiState => {
  const height = bodyHeight(size);
  if (state.cursor < state.top) return { ...state, top: state.cursor };
  if (state.cursor >= state.top + height) return { ...state, top: state.cursor - height + 1 };
  return state;
};

const skillMark = (skill: TreeSkill): string => {
  if (skill.enabled) return STATE_MARK.on;
  return skill.pulledBy === undefined ? STATE_MARK.off : PULLED_MARK;
};

const skillText = (skill: TreeSkill, shared: readonly string[], renamed: string | undefined): string =>
  [
    `    ${skillMark(skill)} ${skill.name}`,
    (skill.as ?? renamed) === undefined ? "" : ` -> ${skill.as ?? renamed}`,
    skill.pulledBy === undefined || skill.enabled ? "" : `  <- needed by ${skill.pulledBy.join(", ")}`,
    shared.length === 0 ? "" : `  ! same name as ${shared.join(", ")}`,
  ].join("");

const sourceText = (source: TreeSource, isOpen: boolean): string =>
  `${isOpen ? "▾" : "▸"} ${STATE_MARK[source.state]} ${source.name}  ${source.enabledCount}/${source.skills.length} on`;

const rowText = (state: TuiState, drawn: Drawn, row: Row): string => {
  const source = drawn.tree.find((item) => item.name === row.source);
  if (source === undefined) return "";
  if (row.skill === undefined) return sourceText(source, state.open.includes(source.name));
  const skill = source.skills.find((item) => item.name === row.skill);
  const key = `${row.source}/${row.skill}`;
  const shared = drawn.view.shared.get(key) ?? [];
  return skill === undefined ? "" : skillText(skill, shared, drawn.view.renamed.get(key));
};

const pulledOnly = (tree: readonly TreeSource[]): number =>
  tree.flatMap((source) => source.skills).filter((skill) => !skill.enabled && skill.pulledBy !== undefined).length;

const headerLine = (state: TuiState, tree: readonly TreeSource[]): string => {
  const on = tree.reduce((count, source) => count + source.enabledCount, 0);
  const pulled = pulledOnly(tree);
  return `skllz  plugin ${state.config.plugin.name}  ·  ${on} skill(s) on${pulled === 0 ? "" : `, ${pulled} pulled in`}`;
};

const footerLine = (state: TuiState): string =>
  state.message !== "" ? state.message : isDirty(state) ? "unsaved changes" : "";

const bodyLines = (state: TuiState, drawn: Drawn, size: Size): string[] => {
  if (drawn.tree.length === 0) return ['No sources yet. Add one with "skllz add <git-url|path>".'];
  return rowsFrom(drawn.tree, state.open)
    .map((row, index) => ({ text: cutToWidth(rowText(state, drawn, row), size.columns), index }))
    .slice(state.top, state.top + bodyHeight(size))
    .map(({ text, index }) => (index === state.cursor ? `${INVERSE}${text}${RESET}` : text));
};

const panelScreen = (state: TuiState, panel: Panel, drawn: Drawn, size: Size): string[] =>
  hasChrome(size)
    ? [
        headerLine(state, drawn.tree),
        panelTitle(panel),
        ...fitPanel(panel.lines, bodyHeight(size)),
        panelHint(panel),
      ].map((line) => cutToWidth(line, size.columns))
    : fitPanel(panel.lines, bodyHeight(size)).map((line) => cutToWidth(line, size.columns));

export const render = (state: TuiState, size: Size): string[] => {
  const drawn = drawnOf(state);
  if (state.panel !== null) return panelScreen(state, state.panel, drawn, size);
  return hasChrome(size)
    ? [
        cutToWidth(headerLine(state, drawn.tree), size.columns),
        cutToWidth(HELP_LINE, size.columns),
        ...bodyLines(state, drawn, size),
        cutToWidth(footerLine(state), size.columns),
      ]
    : bodyLines(state, drawn, size);
};
