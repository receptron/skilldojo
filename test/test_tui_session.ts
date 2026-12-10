import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { buildPlan } from "../src/core/plan.ts";
import {
  applyUnchanged,
  previewForView,
  runSession,
  saveUnchanged,
  summary,
  type Previewed,
  type Session,
} from "../src/commands/tui.ts";
import type { Config } from "../src/core/config.ts";
import type { ApplyOutcome } from "../src/core/tui-panel.ts";
import { initialState, type KeyPress } from "../src/core/tui.ts";
import { loadConfig, saveConfig } from "../src/io/config-store.ts";
import { withLock } from "../src/io/lock.ts";
import { isReadFailure, scanAllSources, scanEnabledSources } from "../src/io/scan.ts";
import { SkllzError } from "../src/errors.ts";
import { openScreen } from "../src/io/terminal.ts";
import { cliIn } from "./cli-harness.ts";
import { configWith, source } from "./helpers.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-tui-"));
after(() => rmSync(root, { recursive: true, force: true }));

const sample = (): Config =>
  configWith({ b: source({ skills: { x: { enabled: true } }, lastScan: { x: "1", y: "2" } }) });

const MAX_EXTRA_KEYS = 2;

const NOT_EXPECTED = async (): Promise<never> => {
  throw new Error("not expected in this test");
};

const scripted = (
  presses: KeyPress[],
  save: Session["save"],
  applying: Partial<Pick<Session, "preview" | "apply">> = {},
) => {
  const frames: string[][] = [];
  const remaining = [...presses];
  const extra = { count: 0 };
  const dropped = { count: 0 };
  const session: Session = {
    screen: {
      size: () => ({ rows: 20, columns: 80 }),
      draw: (lines) => frames.push([...lines]),
      nextKey: async () => {
        const next = remaining.shift();
        if (next !== undefined) return next;
        if (extra.count++ > MAX_EXTRA_KEYS) throw new Error("the session did not end when the script ran out");
        return { name: "c", ctrl: true };
      },
      drop: () => {
        dropped.count++;
      },
    },
    save,
    preview: applying.preview ?? NOT_EXPECTED,
    apply: applying.apply ?? NOT_EXPECTED,
  };
  return { session, frames, dropped };
};

test("a session draws after every key, saves on s, and ends on q", async () => {
  const saves: Config[] = [];
  const { session, frames } = scripted(
    [{ name: "open" }, { name: "right" }, { name: "down" }, { name: "space" }, { name: "s" }, { name: "q" }],
    async (config) => {
      saves.push(config);
    },
  );
  const end = await runSession(initialState(sample()), session);
  assert.equal(saves.length, 1);
  assert.equal(saves[0]?.sources.b?.skills.x?.enabled, false);
  assert.deepEqual(end.saved, saves[0]);
  assert.equal(frames.length, 6);
  assert.match(frames.at(-1)?.at(-1) ?? "", /saved; run "skllz apply"/);
});

test("a failed save is shown and the changes stay unsaved", async () => {
  const { session, frames } = scripted([{ name: "space" }, { name: "s" }, { name: "q" }, { name: "q" }], async () => {
    throw new Error("disk full");
  });
  const end = await runSession(initialState(sample()), session);
  assert.notDeepEqual(end.config, end.saved);
  assert.ok(frames.some((frame) => frame.at(-1) === "not saved: disk full"));
});

test("saving refuses when the configuration on disk is no longer what was read", async () => {
  const home = path.join(root, "home-changed");
  await saveConfig(home, sample());
  const start = await loadConfig(home);
  const edited = configWith({ b: source({ skills: { x: { enabled: false } }, lastScan: { x: "1", y: "2" } }) });
  const save = saveUnchanged(home);
  await save(edited, start);
  assert.deepEqual(await loadConfig(home), edited);
  await assert.rejects(save(sample(), start), /the configuration changed on disk since it was read here/);
  assert.deepEqual(await loadConfig(home), edited);
});

test("saving takes the skllz lock", async () => {
  const home = path.join(root, "home-locked");
  await saveConfig(home, sample());
  writeFileSync(path.join(home, "lock"), `${process.pid}\n`);
  await assert.rejects(saveUnchanged(home)(configWith({}), await loadConfig(home)), /another skllz is running/);
  rmSync(path.join(home, "lock"));
});

const fakeTerminal = () => {
  const rawModes: boolean[] = [];
  const input = Object.assign(new PassThrough(), {
    setRawMode(mode: boolean) {
      rawModes.push(mode);
      return this;
    },
  });
  const written: string[] = [];
  const output = Object.assign(new PassThrough(), { rows: 10, columns: 40 });
  output.on("data", (chunk: Buffer) => written.push(chunk.toString()));
  return { input, output, written, rawModes };
};

test("the screen reads keys, redraws on resize, and puts the terminal back once on close", async () => {
  const { input, output, written, rawModes } = fakeTerminal();
  const screen = openScreen(input, output);
  assert.deepEqual(rawModes, [true]);
  assert.deepEqual(screen.size(), { rows: 10, columns: 40 });
  Object.assign(output, { rows: 0, columns: undefined });
  assert.deepEqual(screen.size(), { rows: 24, columns: 80 });
  input.write("j");
  assert.equal((await screen.nextKey()).name, "j");
  const waiting = screen.nextKey();
  output.emit("resize");
  assert.equal((await waiting).name, "resize");
  screen.draw(["one", "two"]);
  screen.close();
  screen.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(rawModes, [true, false]);
  const all = written.join("");
  assert.ok(all.startsWith("\x1b[?1049h"));
  assert.ok(all.includes("one\r\ntwo"));
  assert.ok(all.endsWith("\x1b[?25h\x1b[?1049l"));
  assert.equal(all.split("\x1b[?1049l").length, 2);
  assert.equal(input.listenerCount("keypress"), 0);
  assert.equal(output.listenerCount("resize"), 0);
});

test("a terminal that fails while the screen opens is put back and the error is reported", () => {
  const { input, output, rawModes } = fakeTerminal();
  const failing = Object.assign(input, {
    setRawMode(mode: boolean) {
      rawModes.push(mode);
      if (mode) throw new Error("not a tty");
      return failing;
    },
  });
  const exitListeners = process.listenerCount("exit");
  assert.throws(() => openScreen(failing, output), /not a tty/);
  assert.deepEqual(rawModes, [true, false]);
  assert.equal(failing.listenerCount("keypress"), 0);
  assert.equal(output.listenerCount("resize"), 0);
  assert.equal(process.listenerCount("exit"), exitListeners);
});

test("putting the terminal back carries on past a step that fails, and reports the first failure", async () => {
  const { input, output, written, rawModes } = fakeTerminal();
  const failing = Object.assign(input, {
    setRawMode(mode: boolean) {
      rawModes.push(mode);
      if (!mode) throw new Error("cannot leave raw mode");
      return failing;
    },
  });
  const screen = openScreen(failing, output);
  assert.throws(() => screen.close(), /cannot leave raw mode/);
  assert.ok(failing.isPaused());
  screen.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(written.join("").endsWith("\x1b[?25h\x1b[?1049l"));
  assert.equal(failing.listenerCount("keypress"), 0);
});

test("skllz tui refuses without a terminal, and with --json", async () => {
  const home = path.join(root, "cli");
  const { skllz, json } = cliIn(home);
  const plain = await skllz("tui");
  assert.equal(plain.code, 1);
  assert.match(plain.stderr, /skllz tui needs a terminal/);
  assert.deepEqual(await json("tui"), { error: 'skllz tui is interactive; "skllz list --json" gives the same tree' });
  assert.ok(!existsSync(path.join(home, ".skllz", "config.json")));
});

test("every source is read for the view, and one that cannot be read is named instead of stopping it", async () => {
  const folder = path.join(root, "readable");
  mkdirSync(path.join(folder, "skills", "s1"), { recursive: true });
  writeFileSync(path.join(folder, "skills", "s1", "SKILL.md"), "# s1\n");
  const config = configWith({
    off: source({ kind: "path", location: folder, enabled: false }),
    gone: source({ kind: "path", location: path.join(root, "missing") }),
  });
  const { scanned, unreadable } = await scanAllSources(path.join(root, "scan-home"), config);
  assert.deepEqual(
    scanned.map((item) => `${item.source}/${item.skill}`),
    ["off/s1"],
  );
  assert.equal(unreadable.length, 1);
  assert.match(unreadable[0] ?? "", /^gone \(/);
  await assert.rejects(scanEnabledSources(path.join(root, "scan-home"), config));
  const onlyOff = configWith({ off: source({ kind: "path", location: folder, enabled: false }) });
  assert.deepEqual(await scanEnabledSources(path.join(root, "scan-home"), onlyOff), []);
});

test("only a failure to read files counts as an unreadable source; anything else still stops", () => {
  assert.ok(isReadFailure(Object.assign(new Error("no such file"), { code: "ENOENT" })));
  assert.ok(isReadFailure(new SkllzError("cannot read")));
  assert.ok(!isReadFailure(new TypeError("x is undefined")));
  assert.ok(!isReadFailure(Object.assign(new Error("odd"), { code: 7 })));
  assert.ok(!isReadFailure("text"));
});

test("an unexpected error while reading sources for the view stops it instead of hiding the source", async () => {
  const config = configWith({ a: source() });
  await assert.rejects(
    scanAllSources(root, config, async () => {
      throw new TypeError("bug");
    }),
    /bug/,
  );
  const reported = await scanAllSources(root, config, async () => {
    throw Object.assign(new Error("gone"), { code: "ENOENT" });
  });
  assert.deepEqual(reported, { scanned: [], unreadable: ["a (gone)"] });
});

const WROTE: ApplyOutcome = {
  ok: true,
  lines: ["wrote 1 skill(s) to /out", "loads next session"],
  warnings: [],
  notes: [],
};
const PLAN = buildPlan(sample(), []);
const previewOf = (outcome: ApplyOutcome): Previewed => ({ outcome, plan: outcome.ok ? PLAN : null });
const WOULD: ApplyOutcome = {
  ok: true,
  lines: ["would write 1 skill(s) to /out", "  x  <- b/x"],
  warnings: ["careful"],
  notes: [],
};

test("a saves unsaved changes, shows what apply would write, and y writes it with the saved configuration", async () => {
  const calls: string[] = [];
  const { session, frames } = scripted(
    [{ name: "space" }, { name: "a" }, { name: "y" }, { name: "x" }, { name: "q" }],
    async () => {
      calls.push("save");
    },
    {
      preview: async () => {
        calls.push("preview");
        return previewOf(WOULD);
      },
      apply: async (expected, plan) => {
        assert.equal(plan, PLAN);
        calls.push(`apply ${expected.sources.b?.enabled}`);
        return WROTE;
      },
    },
  );
  const end = await runSession(initialState(sample()), session);
  assert.deepEqual(calls, ["save", "preview", "apply false"]);
  const preview = frames[2] ?? [];
  assert.deepEqual(preview.slice(1, 5), [
    "what skllz apply would write",
    "would write 1 skill(s) to /out",
    "warning: careful",
    "  x  <- b/x",
  ]);
  assert.equal(preview.at(-1), "y writes the plugin  ·  any other key goes back");
  assert.ok((frames[3] ?? []).includes("wrote 1 skill(s) to /out"));
  assert.equal(end.panel, null);
});

test("leaving the preview writes nothing; a failed save shows no preview", async () => {
  const back = scripted([{ name: "a" }, { name: "q" }, { name: "q" }], async () => {}, {
    preview: async () => previewOf(WOULD),
  });
  const end = await runSession(initialState(sample()), back.session);
  assert.ok(back.frames.some((frame) => frame.at(-1) === "nothing written"));
  assert.equal(end.panel, null);
  const failing = scripted([{ name: "space" }, { name: "a" }, { name: "q" }, { name: "q" }], async () => {
    throw new Error("disk full");
  });
  await runSession(initialState(sample()), failing.session);
  assert.ok(failing.frames.some((frame) => frame.at(-1) === "not saved: disk full"));
});

test("when apply would stop, the reasons are shown and y does not write", async () => {
  const { session, frames } = scripted([{ name: "a" }, { name: "y" }, { name: "q" }], async () => {}, {
    preview: async () => previewOf({ ok: false, error: "two skills would share a name: x (a/x, b/x)" }),
  });
  await runSession(initialState(sample()), session);
  const shown = frames[1] ?? [];
  assert.ok(shown.includes("apply would stop; nothing is written:"));
  assert.ok(shown.includes("two skills would share a name: x (a/x, b/x)"));
  assert.equal(shown.at(-1), "any key goes back");
});

test("applying from the view writes the plugin, and refuses if the configuration changed on disk", async () => {
  const home = path.join(root, "apply-home");
  const folder = path.join(root, "apply-source");
  const outDir = path.join(root, "apply-out", "mine");
  mkdirSync(path.join(folder, "skills", "s1"), { recursive: true });
  writeFileSync(path.join(folder, "skills", "s1", "SKILL.md"), "# s1\n");
  const config: Config = {
    version: 1,
    plugin: { name: "mine", outDir, layout: "plugin" },
    sources: {
      loc: source({ kind: "path", location: folder, skills: { s1: { enabled: true } }, lastScan: { s1: "h" } }),
    },
  };
  await saveConfig(home, config);
  const saved = await loadConfig(home);
  const previewed = await previewForView(home);
  assert.ok(previewed.outcome.ok);
  assert.ok(previewed.plan !== null);
  const changed = await applyUnchanged(home, { ...saved, sources: {} }, previewed.plan);
  assert.equal(changed.ok, false);
  assert.ok(!existsSync(outDir));
  writeFileSync(path.join(folder, "skills", "s1", "SKILL.md"), "# s1 changed\n");
  const moved = await applyUnchanged(home, saved, previewed.plan);
  assert.ok(!moved.ok && moved.error.startsWith("what apply would write changed"), JSON.stringify(moved));
  assert.ok(!existsSync(outDir));
  const again = await previewForView(home);
  assert.ok(again.plan !== null);
  const busy = await withLock(home, () => applyUnchanged(home, saved, again.plan ?? PLAN));
  assert.ok(!busy.ok && busy.error.startsWith("another skllz is running"), JSON.stringify(busy));
  assert.ok(!existsSync(outDir));
  const wrote = await applyUnchanged(home, saved, again.plan);
  assert.ok(wrote.ok, wrote.ok ? "" : wrote.error);
  assert.match(wrote.lines[0] ?? "", /^wrote 1 skill\(s\)/);
  assert.ok(existsSync(path.join(outDir, "skills", "s1", "SKILL.md")));
});

test("the line printed on quitting says whether changes were saved and whether the plugin was written", async () => {
  const start = sample();
  const run = async (presses: KeyPress[], wrote: ApplyOutcome = WROTE) =>
    summary(
      start,
      await runSession(
        initialState(start),
        scripted(presses, async () => {}, { preview: async () => previewOf(WOULD), apply: async () => wrote }).session,
      ),
    );
  assert.deepEqual(await run([{ name: "q" }]), []);
  assert.deepEqual(await run([{ name: "space" }, { name: "q" }, { name: "q" }]), [
    "quit without saving the last changes",
  ]);
  assert.deepEqual(await run([{ name: "space" }, { name: "s" }, { name: "q" }]), [
    'saved; run "skllz apply" to write the plugin',
  ]);
  assert.deepEqual(await run([{ name: "space" }, { name: "a" }, { name: "y" }, { name: "x" }, { name: "q" }]), [
    "saved, and the plugin written",
  ]);
  assert.deepEqual(
    await run([
      { name: "space" },
      { name: "a" },
      { name: "y" },
      { name: "x" },
      { name: "space" },
      { name: "space" },
      { name: "down" },
      { name: "space" },
      { name: "s" },
      { name: "q" },
    ]),
    ['saved; run "skllz apply" to write the plugin'],
  );
  assert.deepEqual(
    await run([{ name: "space" }, { name: "a" }, { name: "y" }, { name: "x" }, { name: "q" }], {
      ok: false,
      error: "busy",
    }),
    ['saved; run "skllz apply" to write the plugin'],
  );
});

test("keys pressed while saving, previewing or applying are dropped, so a y typed early does not confirm", async () => {
  const { session, dropped } = scripted([{ name: "a" }, { name: "x" }, { name: "q" }], async () => {}, {
    preview: async () => previewOf(WOULD),
  });
  await runSession(initialState(sample()), session);
  assert.equal(dropped.count, 1);
});

test("y does nothing on a preview that has no plan", async () => {
  const { session } = scripted([{ name: "a" }, { name: "y" }, { name: "q" }], async () => {}, {
    preview: async () => ({ outcome: WOULD, plan: null }),
  });
  const end = await runSession(initialState(sample()), session);
  assert.equal(end.applied, null);
});
