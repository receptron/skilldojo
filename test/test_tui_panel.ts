import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fitPanel,
  panelHint,
  previewPanel,
  resultPanel,
  type ApplyOutcome,
  type Panel,
} from "../src/core/tui-panel.ts";
import { buildPlan } from "../src/core/plan.ts";
import { initialState, keyOf, render, step, type Key, type TuiState } from "../src/core/tui.ts";
import { configWith, source } from "./helpers.ts";

const OK: ApplyOutcome = {
  ok: true,
  lines: ["would write 2 skill(s) to /out", "  a  <- s/a", "  b  <- s/b"],
  warnings: ["w1"],
  notes: ["n1"],
};
const PLAN = buildPlan(configWith({}), []);
const base = (): TuiState =>
  initialState(configWith({ s: source({ skills: { a: { enabled: true } }, lastScan: { a: "1" } }) }));
const withPanel = (panel: Panel): TuiState => ({ ...base(), panel });

test("a and y are keys, and a key with no action of its own closes a panel and changes nothing in the tree", () => {
  assert.equal(keyOf({ name: "x" }), "other");
  assert.equal(step(withPanel(resultPanel(OK)), "other").state.panel, null);
  assert.deepEqual(step(base(), "other"), { state: base(), effect: "none" });
  assert.equal(keyOf({ name: "a" }), "apply");
  assert.equal(keyOf({ name: "y" }), "confirm");
});

test("the preview puts the summary first, then warnings and notes, then what is written", () => {
  assert.deepEqual(previewPanel(OK, PLAN), {
    kind: "preview",
    plan: PLAN,
    lines: ["would write 2 skill(s) to /out", "warning: w1", "note: n1", "  a  <- s/a", "  b  <- s/b"],
  });
  assert.deepEqual(previewPanel({ ok: false, error: "one\ntwo" }, null), {
    kind: "preview",
    plan: null,
    lines: ["apply would stop; nothing is written:", "one", "two"],
  });
  assert.deepEqual(previewPanel({ ok: true, lines: [], warnings: [], notes: [] }, null).lines, [""]);
});

test("the result shows what apply said, or why nothing was written", () => {
  assert.deepEqual(resultPanel({ ok: true, lines: ["wrote"], warnings: ["w"], notes: [] }).lines, [
    "wrote",
    "warning: w",
  ]);
  assert.deepEqual(resultPanel({ ok: false, error: "busy" }).lines, ["not written:", "busy"]);
});

test("only a preview apply can go ahead with offers y", () => {
  assert.match(panelHint(previewPanel(OK, PLAN)), /^y writes the plugin/);
  assert.equal(panelHint(previewPanel({ ok: false, error: "x" }, null)), "any key goes back");
  assert.equal(panelHint(resultPanel({ ok: false, error: "x" })), "any key goes back");
});

test("a long panel is cut to the height with a line saying how much is left", () => {
  const lines = ["1", "2", "3", "4", "5"];
  assert.deepEqual(fitPanel(lines, 5), lines);
  assert.deepEqual(fitPanel(lines, 3), ["1", "2", '… 3 more line(s); "skllz apply --dry-run" lists them all']);
  assert.deepEqual(fitPanel(lines, 1), ['… 5 more line(s); "skllz apply --dry-run" lists them all']);
});

test("a asks for a preview; in the preview y asks to apply and any other key goes back without writing", () => {
  assert.equal(step(base(), "apply").effect, "preview");
  assert.equal(step(base(), "confirm").effect, "none");
  const preview = withPanel(previewPanel(OK, PLAN));
  assert.equal(step(preview, "confirm").effect, "apply");
  const keys: Key[] = ["quit", "save", "toggle", "down", "apply", "open", "other"];
  keys.forEach((key) => {
    const back = step(preview, key);
    assert.equal(back.effect, "none", key);
    assert.equal(back.state.panel, null, key);
    assert.equal(back.state.message, "nothing written", key);
    assert.deepEqual(back.state.config, preview.config, key);
  });
  assert.equal(step(preview, "abort").effect, "exit");
});

test("a preview that would stop, and a result, go back on any key, y included", () => {
  [previewPanel({ ok: false, error: "x" }, null), resultPanel(OK)].forEach((panel) => {
    const back = step(withPanel(panel), "confirm");
    assert.equal(back.effect, "none");
    assert.equal(back.state.panel, null);
  });
  assert.equal(step(withPanel(resultPanel(OK)), "down").state.message, "");
});

test("a panel is drawn with the header, its title, its lines and the hint, within the terminal", () => {
  const state = withPanel(previewPanel(OK, PLAN));
  const lines = render(state, { rows: 20, columns: 80 });
  assert.equal(lines[1], "what skllz apply would write");
  assert.deepEqual(lines.slice(2, -1), previewPanel(OK, PLAN).lines);
  assert.match(lines.at(-1) ?? "", /^y writes the plugin/);
  [1, 3, 5].forEach((rows) => assert.ok(render(state, { rows, columns: 10 }).length <= rows, String(rows)));
  render(state, { rows: 20, columns: 10 }).forEach((line) => assert.ok([...line].length <= 10, line));
});
