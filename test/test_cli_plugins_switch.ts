import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-switch-"));
const home = path.join(root, "home");
const bin = path.join(root, "bin");
const state = path.join(root, "state.json");
const calls = path.join(root, "calls.log");
const record = path.join(home, ".skllz", "plugins-off.json");

const FAKE = `
const fs = require("node:fs");
const [state, calls] = [process.env.FAKE_STATE, process.env.FAKE_CALLS];
const args = process.argv.slice(2);
fs.appendFileSync(calls, JSON.stringify(args) + "\\n");
const plugins = JSON.parse(fs.readFileSync(state, "utf8"));
const breakRecord = () => { fs.rmSync(process.env.FAKE_RECORD); fs.mkdirSync(process.env.FAKE_RECORD); fs.writeFileSync(process.env.FAKE_RECORD + "/x", ""); };
if (args.join(" ") === "plugin list --json" && process.env.FAKE_BREAK_ON_LIST) breakRecord();
if (args.join(" ") === "plugin list --json" && process.env.FAKE_GARBAGE) { process.stdout.write("Loading…"); process.exit(0); }
if (args.join(" ") === "plugin list --json") { process.stdout.write(JSON.stringify(plugins)); process.exit(0); }
const [, kind, flag, scope, id] = args;
const recordFile = process.env.FAKE_RECORD;
const seen = recordFile && fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")).plugins : [];
fs.appendFileSync(calls + ".record", JSON.stringify(seen) + "\\n");
if (process.env.FAKE_BREAK_RECORD) breakRecord();
const found = plugins.find((p) => p.id === id && p.scope === scope);
if (!["disable", "enable"].includes(kind) || flag !== "--scope" || !found) process.exit(9);
if (id === process.env.FAKE_FAIL) { process.stderr.write("simulated failure"); process.exit(1); }
found.enabled = kind === "enable";
fs.writeFileSync(state, JSON.stringify(plugins));
`;

const writeFake = () => {
  mkdirSync(bin, { recursive: true });
  const script = path.join(bin, "fake-claude.cjs");
  writeFileSync(script, FAKE);
  if (process.platform === "win32") {
    writeFileSync(path.join(bin, "claude.cmd"), `@"${process.execPath}" "${script}" %*\r\n`);
    return;
  }
  writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  chmodSync(path.join(bin, "claude"), 0o755);
};

type Fake = { id: string; enabled: boolean; scope: string };
const setPlugins = (plugins: Fake[]) =>
  writeFileSync(
    state,
    JSON.stringify(plugins.map((plugin) => ({ ...plugin, installPath: path.join(root, plugin.id) }))),
  );
const enabledOf = (): Record<string, boolean> =>
  Object.fromEntries((JSON.parse(readFileSync(state, "utf8")) as Fake[]).map((plugin) => [plugin.id, plugin.enabled]));
const switchCalls = (): string[] =>
  existsSync(calls)
    ? readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .map((line) => (JSON.parse(line) as string[]).join(" "))
        .filter((line) => !line.startsWith("plugin list"))
    : [];
const recorded = (): unknown => (existsSync(record) ? JSON.parse(readFileSync(record, "utf8")).plugins : null);

const skllzWith = (extra: NodeJS.ProcessEnv = {}) =>
  cliIn(home, { PATH: bin, FAKE_STATE: state, FAKE_CALLS: calls, FAKE_RECORD: record, ...extra }).skllz;
const recordAtEachSwitch = (): unknown[] =>
  readFileSync(`${calls}.record`, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

writeFake();
beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(calls, { force: true });
  rmSync(`${calls}.record`, { force: true });
  setPlugins([
    { id: "centaur@m", enabled: true, scope: "user" },
    { id: "helper@m", enabled: true, scope: "project" },
    { id: "quiet@m", enabled: false, scope: "user" },
  ]);
});
after(() => rmSync(root, { recursive: true, force: true }));

test("off, then restore: only what skllz switched off comes back", async () => {
  const skllz = skllzWith();
  const off = await skllz("plugins", "off", "centaur@m", "helper@m", "quiet@m");
  assert.equal(off.code, 0, off.stderr);
  assert.deepEqual(switchCalls(), ["plugin disable --scope user centaur@m", "plugin disable --scope project helper@m"]);
  assert.match(off.stdout, /quiet@m \(user\): already off, left as it is/);
  assert.match(off.stderr, /picks this up when it restarts/);
  assert.deepEqual(recorded(), [
    { id: "centaur@m", scope: "user" },
    { id: "helper@m", scope: "project" },
  ]);
  assert.deepEqual(enabledOf(), { "centaur@m": false, "helper@m": false, "quiet@m": false });
  const restored = await skllz("plugins", "restore");
  assert.equal(restored.code, 0, restored.stderr);
  assert.deepEqual(enabledOf(), { "centaur@m": true, "helper@m": true, "quiet@m": false });
  assert.deepEqual(recorded(), []);
  assert.match((await skllz("plugins", "restore")).stdout, /nothing recorded to restore/);
});

test("restore drops what was switched back by hand or uninstalled, and says so", async () => {
  const skllz = skllzWith();
  assert.equal((await skllz("plugins", "off", "centaur@m", "helper@m")).code, 0);
  setPlugins([{ id: "centaur@m", enabled: true, scope: "user" }]);
  rmSync(calls, { force: true });
  const restored = await skllz("plugins", "restore");
  assert.equal(restored.code, 0, restored.stderr);
  assert.deepEqual(switchCalls(), []);
  assert.match(restored.stdout, /centaur@m \(user\): already on, dropped from the record/);
  assert.match(restored.stdout, /helper@m \(project\): no longer installed in scope project, dropped from the record/);
  assert.deepEqual(recorded(), []);
});

test("on switches one back and forgets it; restore leaves the rest", async () => {
  const skllz = skllzWith();
  await skllz("plugins", "off", "centaur@m", "helper@m");
  assert.equal((await skllz("plugins", "on", "helper@m")).code, 0);
  assert.deepEqual(recorded(), [{ id: "centaur@m", scope: "user" }]);
  assert.deepEqual(enabledOf(), { "centaur@m": false, "helper@m": true, "quiet@m": false });
});

test("dry run prints the commands and changes nothing", async () => {
  const shown = await skllzWith()("plugins", "off", "centaur@m", "--dry-run");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stdout, /would run: claude plugin disable --scope user centaur@m/);
  assert.deepEqual(switchCalls(), []);
  assert.equal(recorded(), null);
  assert.doesNotMatch(shown.stderr, /restarts/);
});

test("an unknown or malformed id runs nothing at all", async () => {
  const skllz = skllzWith();
  const refused = await skllz("plugins", "off", "centaur@m", "nope@m", "x;rm@m");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /nope@m is not installed/);
  assert.match(refused.stderr, /"x;rm@m" is not a plugin id/);
  assert.deepEqual(switchCalls(), []);
  assert.equal(recorded(), null);
  assert.equal((await skllz("plugins", "off")).code, 1);
  assert.equal((await skllz("plugins", "restore", "centaur@m")).code, 1);
  assert.match((await skllz("plugins", "flip")).stderr, /use off, on or restore/);
});

test("a switch that fails is reported and not recorded; the others still run", async () => {
  const skllz = skllzWith({ FAKE_FAIL: "centaur@m" });
  const off = await skllz("plugins", "off", "centaur@m", "helper@m");
  assert.equal(off.code, 1);
  assert.match(off.stderr, /claude plugin disable --scope user centaur@m" failed/);
  assert.deepEqual(recorded(), [{ id: "helper@m", scope: "project" }]);
  assert.deepEqual(enabledOf(), { "centaur@m": true, "helper@m": false, "quiet@m": false });
});

test("without claude, switching fails with the reason and records nothing", async () => {
  const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere") });
  const off = await skllz("plugins", "off", "centaur@m");
  assert.equal(off.code, 1);
  assert.match(off.stderr, /cannot list the installed plugins/);
  assert.equal(recorded(), null);
});

test("a damaged record is refused, not overwritten", async () => {
  mkdirSync(path.dirname(record), { recursive: true });
  writeFileSync(record, JSON.stringify({ version: 1, plugins: [{ id: "a b", scope: "user" }] }));
  const restored = await skllzWith()("plugins", "restore");
  assert.equal(restored.code, 1);
  assert.match(restored.stderr, /plugins-off\.json/);
  assert.deepEqual(switchCalls(), []);
  assert.match(readFileSync(record, "utf8"), /a b/);
});

test("the record is saved after each switch, before the next one runs", async () => {
  assert.equal((await skllzWith()("plugins", "off", "centaur@m", "helper@m")).code, 0);
  assert.deepEqual(recordAtEachSwitch(), [[], [{ id: "centaur@m", scope: "user" }]]);
});

test("a plugin installed in two scopes is switched off and back in both", async () => {
  setPlugins([
    { id: "centaur@m", enabled: true, scope: "user" },
    { id: "centaur@m", enabled: true, scope: "project" },
  ]);
  const skllz = skllzWith();
  assert.equal((await skllz("plugins", "off", "centaur@m")).code, 0);
  assert.deepEqual(switchCalls(), [
    "plugin disable --scope user centaur@m",
    "plugin disable --scope project centaur@m",
  ]);
  assert.deepEqual(recorded(), [
    { id: "centaur@m", scope: "user" },
    { id: "centaur@m", scope: "project" },
  ]);
  assert.equal((await skllz("plugins", "restore")).code, 0);
  assert.deepEqual(switchCalls().slice(2), [
    "plugin enable --scope user centaur@m",
    "plugin enable --scope project centaur@m",
  ]);
  assert.deepEqual(recorded(), []);
});

test("output from claude that is not the list stops the command; nothing switched or recorded", async () => {
  const off = await skllzWith({ FAKE_GARBAGE: "1" })("plugins", "off", "centaur@m");
  assert.equal(off.code, 1);
  assert.match(off.stderr, /did not print JSON/);
  assert.deepEqual(switchCalls(), []);
  assert.equal(recorded(), null);
});

test("a record that cannot be written stops the command before anything is switched", async () => {
  mkdirSync(path.dirname(record), { recursive: true });
  writeFileSync(record, JSON.stringify({ version: 1, plugins: [] }));
  const off = await skllzWith({ FAKE_BREAK_ON_LIST: "1" })("plugins", "off", "centaur@m");
  assert.equal(off.code, 1);
  assert.deepEqual(switchCalls(), []);
  assert.equal(enabledOf()["centaur@m"], true);
});

test("if the record cannot be saved after a switch, the message names it and how to undo it", async () => {
  const off = await skllzWith({ FAKE_BREAK_RECORD: "1" })("plugins", "off", "centaur@m", "helper@m");
  assert.equal(off.code, 1);
  assert.match(off.stderr, /switched off: centaur@m \(user\), but the record could not be saved/);
  assert.match(off.stderr, /to undo it: claude plugin enable --scope user centaur@m/);
  assert.deepEqual(switchCalls(), ["plugin disable --scope user centaur@m"]);
});
