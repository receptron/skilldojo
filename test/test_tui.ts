import assert from "node:assert/strict";
import { test } from "node:test";
import type { Config } from "../src/core/config.ts";
import type { ScannedSkill } from "../src/core/scanned.ts";
import { toggle } from "../src/core/toggle.ts";
import {
  HELP_LINE,
  initialState,
  isDirty,
  keyOf,
  render,
  rowsOf,
  saveFailed,
  savedState,
  scrolled,
  step,
  type Key,
  type TuiState,
} from "../src/core/tui.ts";
import { displayWidth } from "../src/core/width.ts";
import { configWith, source } from "./helpers.ts";

const sample = (): Config =>
  configWith({
    b: source({ skills: { x: { enabled: true }, y: { enabled: false, as: "why" } }, lastScan: { x: "1", y: "2" } }),
    a: source({ enabled: false, skills: { z: { enabled: true } }, lastScan: { z: "3", w: "4" } }),
  });

const press = (state: TuiState, ...keys: Key[]): TuiState =>
  keys.reduce((current, key) => step(current, key).state, state);

const WIDE: { rows: number; columns: number } = { rows: 40, columns: 120 };
const INVERSE = "\x1b[7m";
const RESET = "\x1b[0m";
const plain = (line: string): string => line.replaceAll(INVERSE, "").replaceAll(RESET, "");

test("keys map to actions, and anything else is ignored", () => {
  const cases: [Parameters<typeof keyOf>[0], Key | null][] = [
    [{ name: "up" }, "up"],
    [{ name: "k" }, "up"],
    [{ name: "down" }, "down"],
    [{ name: "j" }, "down"],
    [{ name: "g" }, "top"],
    [{ name: "g", shift: true }, "bottom"],
    [{ name: "home" }, "top"],
    [{ name: "end" }, "bottom"],
    [{ name: "right" }, "open"],
    [{ name: "l" }, "open"],
    [{ name: "return" }, "open"],
    [{ name: "enter" }, "open"],
    [{ name: "left" }, "close"],
    [{ name: "h" }, "close"],
    [{ name: "space" }, "toggle"],
    [{ name: "s" }, "save"],
    [{ name: "q" }, "quit"],
    [{ name: "escape" }, "quit"],
    [{ name: "c", ctrl: true }, "abort"],
    [{ name: "s", ctrl: true }, null],
    [{ name: "q", shift: true }, "other"],
    [{ name: "x" }, "other"],
    [{ sequence: "!" }, "other"],
    [{ name: "resize" }, null],
    [{ name: "constructor" }, "other"],
    [{}, null],
  ];
  cases.forEach(([input, expected]) => assert.equal(keyOf(input), expected, JSON.stringify(input)));
});

test("sources are listed sorted and closed; opening one lists its skills", () => {
  const state = initialState(sample());
  assert.deepEqual(rowsOf(state), [{ source: "a" }, { source: "b" }]);
  const open = press(state, "down", "open");
  assert.deepEqual(rowsOf(open), [
    { source: "a" },
    { source: "b" },
    { source: "b", skill: "x" },
    { source: "b", skill: "y" },
  ]);
  assert.deepEqual(press(open, "open").open, ["b"]);
});

test("the cursor stays on the list and jumps to either end", () => {
  const state = press(initialState(sample()), "down", "open");
  assert.equal(press(state, "up", "up", "up").cursor, 0);
  assert.equal(press(state, "down", "down", "down", "down").cursor, 3);
  assert.equal(press(state, "bottom").cursor, 3);
  assert.equal(press(state, "bottom", "top").cursor, 0);
});

test("closing on a skill closes its source and puts the cursor on it", () => {
  const onSkill = press(initialState(sample()), "down", "open", "down", "down");
  assert.deepEqual(rowsOf(onSkill)[onSkill.cursor], { source: "b", skill: "y" });
  const closed = press(onSkill, "close");
  assert.deepEqual(closed.open, []);
  assert.equal(closed.cursor, 1);
  const first = press(initialState(sample()), "open", "down", "down", "close");
  assert.deepEqual(rowsOf(first)[first.cursor], { source: "a" });
  assert.equal(rowsOf(first).length, 2);
});

test("switching a skill or a source does exactly what skllz on|off does", () => {
  const config = sample();
  const expect = (target: Parameters<typeof toggle>[1], enabled: boolean): Config => {
    const result = toggle(config, target, enabled);
    assert.ok(result.ok);
    return result.value;
  };
  assert.deepEqual(press(initialState(config), "toggle").config, expect({ source: "a" }, true));
  assert.deepEqual(press(initialState(config), "down", "toggle").config, expect({ source: "b" }, false));
  assert.deepEqual(
    press(initialState(config), "down", "open", "down", "toggle").config,
    expect({ source: "b", skill: "x" }, false),
  );
  assert.deepEqual(
    press(initialState(config), "down", "open", "down", "down", "toggle").config,
    expect({ source: "b", skill: "y" }, true),
  );
  assert.deepEqual(
    press(initialState(config), "open", "down", "toggle").config,
    expect({ source: "a", skill: "w" }, true),
  );
});

test("switching says what happened, including a source switched on with no skill on", () => {
  assert.equal(press(initialState(sample()), "down", "toggle").message, "b: off (its skills keep their choices)");
  assert.equal(press(initialState(sample()), "toggle").message, "a: on");
  const none = configWith({ n: source({ enabled: false, lastScan: { p: "1" } }) });
  assert.match(press(initialState(none), "toggle").message, /n: on, but none of its skills is; open it/);
  assert.equal(press(initialState(sample()), "down", "open", "down", "toggle").message, "b/x: off");
  assert.equal(press(initialState(sample()), "down", "toggle", "up").message, "");
});

test("save asks for a save only with changes; quit asks once when there are unsaved changes", () => {
  const clean = initialState(sample());
  assert.deepEqual(step(clean, "save"), { state: { ...clean, message: "nothing to save" }, effect: "none" });
  assert.equal(step(clean, "quit").effect, "exit");
  const dirty = press(clean, "toggle");
  assert.ok(isDirty(dirty));
  assert.equal(step(dirty, "save").effect, "save");
  const asked = step(dirty, "quit");
  assert.equal(asked.effect, "none");
  assert.match(asked.state.message, /unsaved changes: s saves them, q again quits without saving/);
  assert.equal(step(asked.state, "quit").effect, "exit");
  assert.equal(step(press(asked.state, "down"), "quit").effect, "none");
  assert.equal(step(dirty, "abort").effect, "exit");
});

test("a save clears the unsaved changes; a failed save keeps them and says why", () => {
  const dirty = press(initialState(sample()), "toggle");
  const saved = savedState(dirty);
  assert.ok(!isDirty(saved));
  assert.match(saved.message, /saved; run "skllz apply"/);
  const failed = saveFailed(dirty, "disk full");
  assert.ok(isDirty(failed));
  assert.equal(failed.message, "not saved: disk full");
});

test("switching a skill back is still a change only if the configuration differs", () => {
  const back = press(initialState(sample()), "down", "open", "down", "toggle", "toggle");
  assert.ok(!isDirty(back));
});

test("the screen shows the header, the keys, marks for on, off and partly on, and a message line", () => {
  const state = press(initialState(sample()), "down", "open");
  const lines = render(state, WIDE).map(plain);
  assert.deepEqual(lines, [
    "skllz  plugin my-skills  ·  1 skill(s) on",
    HELP_LINE,
    "▸ ○ a  0/2 on",
    "▾ ◐ b  1/2 on",
    "    ● x",
    "    ○ y -> why",
    "",
  ]);
  assert.ok(render(state, WIDE)[3]?.startsWith(INVERSE));
  assert.equal(render(state, WIDE).filter((line) => line.includes(INVERSE)).length, 1);
});

test("unsaved changes show on the last line when there is no message", () => {
  const dirty = press(initialState(sample()), "toggle", "down");
  assert.equal(render(dirty, WIDE).at(-1), "unsaved changes");
});

const scannedOf = (config: Config, manifests: Record<string, object> = {}): ScannedSkill[] =>
  Object.entries(config.sources).flatMap(([name, item]) =>
    Object.keys(item.lastScan).map((skill) => {
      const manifest = manifests[`${name}/${skill}`];
      return {
        source: name,
        skill,
        dir: `skills/${skill}`,
        hash: `h-${skill}`,
        text: "",
        pluginRoot: "",
        manifestText: manifest === undefined ? null : JSON.stringify({ version: 1, ...manifest }),
      };
    }),
  );

const opened = (config: Config, scanned: ScannedSkill[]): string[] =>
  render({ ...initialState(config, scanned), open: Object.keys(config.sources) }, WIDE).map(plain);

test("a skill whose name another skill takes is shown under the name it is written as", () => {
  const config = configWith({
    p: source({ skills: { dup: { enabled: true } }, lastScan: { dup: "1" } }),
    q: source({
      skills: { other: { enabled: true, as: "DUP" }, off: { enabled: false, as: "dup" } },
      lastScan: { other: "2", off: "3" },
    }),
  });
  const lines = opened(config, scannedOf(config));
  assert.ok(lines.includes("    ● dup -> p-dup"), lines.join("\n"));
  assert.ok(lines.includes("    ● other -> DUP"));
  assert.ok(lines.includes("    ○ off -> dup"));
});

test("two names given with rename that clash are marked with the other", () => {
  const config = configWith({
    p: source({ skills: { one: { enabled: true, as: "same" } }, lastScan: { one: "1" } }),
    q: source({ skills: { two: { enabled: true, as: "Same" } }, lastScan: { two: "2" } }),
  });
  const lines = opened(config, scannedOf(config));
  assert.ok(lines.includes("    ● one -> same  ! same name as q/two"), lines.join("\n"));
  assert.ok(lines.includes("    ● two -> Same  ! same name as p/one"));
});

test("a skill pulled in by another is shown with who needs it, and a clash with it renames both", () => {
  const config = configWith({
    a: source({ skills: { top: { enabled: true } }, lastScan: { top: "1", dep: "2" } }),
    b: source({ skills: { dep: { enabled: true } }, lastScan: { dep: "3" } }),
  });
  const lines = opened(config, scannedOf(config, { "a/top": { skills: [{ name: "dep" }] } }));
  assert.ok(lines.includes("    + dep -> a-dep  <- needed by a/top"), lines.join("\n"));
  assert.ok(lines.includes("    ● dep -> b-dep"));
  assert.match(lines[0] ?? "", /2 skill\(s\) on, 1 pulled in/);
});

test("what a source switched off would pull in is not shown, as apply would not copy it", () => {
  const config = configWith({
    a: source({ enabled: false, skills: { top: { enabled: true } }, lastScan: { top: "1", dep: "2" } }),
  });
  const lines = opened(config, scannedOf(config, { "a/top": { skills: [{ name: "dep" }] } }));
  assert.ok(lines.includes("    ○ dep"), lines.join("\n"));
  const on = press(
    initialState(config, scannedOf(config, { "a/top": { skills: [{ name: "dep" }] } })),
    "toggle",
    "open",
  );
  assert.ok(render(on, WIDE).map(plain).includes("    + dep  <- needed by a/top"));
});

test("without the scanned sources nothing is pulled in or marked", () => {
  const config = configWith({
    p: source({ skills: { dup: { enabled: true } }, lastScan: { dup: "1" } }),
    q: source({ skills: { dup: { enabled: true } }, lastScan: { dup: "2" } }),
  });
  assert.ok(!opened(config, []).some((line) => line.includes("same name")));
});

test("a message given when the view opens is shown until the first key", () => {
  const state = initialState(sample(), [], "could not read x");
  assert.equal(render(state, WIDE).at(-1), "could not read x");
  assert.equal(render(press(state, "down"), WIDE).at(-1), "");
});

test("an empty configuration says how to add a source", () => {
  const lines = render(initialState(configWith({})), WIDE);
  assert.match(lines[2] ?? "", /No sources yet/);
  assert.equal(step(initialState(configWith({})), "toggle").effect, "none");
});

test("lines are cut to the terminal width, counting marks and East Asian text as two columns", () => {
  [1, 5, 12, 30].forEach((columns) => {
    const narrow = { rows: 40, columns };
    const failed = saveFailed(press(initialState(sample()), "down", "open"), "書けません: /ホーム/設定.json");
    render(failed, narrow)
      .map(plain)
      .forEach((line) => assert.ok(displayWidth(line) <= columns, `${columns}: ${line}`));
  });
  assert.equal(plain(render(initialState(sample()), { rows: 40, columns: 7 })[2] ?? ""), "▸ ○ a");
});

test("the list scrolls to keep the cursor visible, and the screen fits the terminal", () => {
  const many = configWith(
    Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s${String(i).padStart(2, "0")}`, source()])),
  );
  const size = { rows: 8, columns: 80 };
  const draw = (state: TuiState): string[] => render(scrolled(state, size), size).map(plain);
  const down = scrolled(press(initialState(many), ...Array<Key>(10).fill("down")), size);
  assert.equal(down.top, 6);
  assert.ok(draw(down).some((line) => line.includes("s10")));
  assert.ok(!draw(down).some((line) => line.includes("s05")));
  assert.equal(draw(down).length, size.rows);
  const up = scrolled(press(down, "up", "up", "up", "up", "up"), size);
  assert.equal(up.top, 5);
  assert.equal(scrolled(press(up, "up"), size).top, 4);
  assert.equal(scrolled(press(up, "down"), size).top, 5);
  assert.equal(scrolled(press(down, "top"), size).top, 0);
  assert.equal(scrolled(initialState(many), { rows: 1, columns: 80 }).top, 0);
});

test("a terminal too short for the header and message lines shows only the list, never more lines than it has", () => {
  const state = press(initialState(sample()), "down", "open", "down");
  [1, 2, 3, 4, 5].forEach((rows) => {
    const size = { rows, columns: 80 };
    const lines = render(scrolled(state, size), size);
    assert.ok(lines.length <= rows, `${rows}: ${lines.length}`);
    assert.equal(lines.filter((line) => line.includes(INVERSE)).length, 1, `${rows}: cursor line shown`);
  });
  assert.deepEqual(render(state, { rows: 3, columns: 80 }).map(plain), ["▸ ○ a  0/2 on", "▾ ◐ b  1/2 on", "    ● x"]);
});

test("a pulled-in skill found by the scan but not in the last recorded scan still gets a row and its marks", () => {
  const config = configWith({
    a: source({ skills: { top: { enabled: true } }, lastScan: { top: "1" } }),
    b: source({ skills: { dep: { enabled: true } }, lastScan: { dep: "2" } }),
  });
  const scanned = [
    ...scannedOf(config, { "a/top": { skills: [{ name: "dep" }] } }),
    ...scannedOf(configWith({ a: source({ lastScan: { dep: "3" } }) })),
  ];
  const state = { ...initialState(config, scanned), open: ["a"] };
  assert.deepEqual(rowsOf(state), [
    { source: "a" },
    { source: "a", skill: "dep" },
    { source: "a", skill: "top" },
    { source: "b" },
  ]);
  const lines = render(state, WIDE).map(plain);
  assert.ok(lines.includes("    + dep -> a-dep  <- needed by a/top"), lines.join("\n"));
  assert.equal(press(state, "bottom").cursor, 3);
});
