import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { installLines, planInstalls, type FoundInstall, type NextFolder } from "../src/core/installs.ts";
import { cliIn } from "./cli-harness.ts";

const next = (fingerprint: string | null, installed = false): NextFolder => ({ fingerprint, installed });
const plan = (found: FoundInstall[], folders: [string, NextFolder][]) => planInstalls(found, new Map(folders));

test("an install is kept only when its folder is still there with the same package files", () => {
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: "f1" }], [["tools/a", next("f1")]]), {
    keep: ["tools/a"],
    reinstall: [],
  });
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: "f1" }], [["tools/a", next("f2")]]), {
    keep: [],
    reinstall: ["tools/a"],
  });
});

test("an install is dropped without a word when there is nothing to keep it for", () => {
  const dropped = { keep: [], reinstall: [] };
  assert.deepEqual(plan([{ dir: "tools/gone", fingerprint: "f1" }], []), dropped);
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: "f1" }], [["tools/a", next(null)]]), dropped);
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: "f1" }], [["tools/a", next("f1", true)]]), dropped);
  assert.deepEqual(plan([], [["tools/a", next("f1")]]), dropped);
});

test("an install found without a package.json is not kept, even beside one that is", () => {
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: null }], [["tools/a", next("f1")]]), {
    keep: [],
    reinstall: ["tools/a"],
  });
  assert.deepEqual(plan([{ dir: "tools/a", fingerprint: null }], [["tools/a", next(null)]]), {
    keep: [],
    reinstall: [],
  });
});

test("several installs are decided one by one, in the order found", () => {
  const found = [
    { dir: "tools/b", fingerprint: "b" },
    { dir: "", fingerprint: "root" },
    { dir: "tools/a", fingerprint: "a" },
  ];
  const folders: [string, NextFolder][] = [
    ["tools/a", next("a")],
    ["", next("changed")],
    ["tools/b", next("b")],
  ];
  assert.deepEqual(plan(found, folders), { keep: ["tools/b", "tools/a"], reinstall: [""] });
});

test("the lines name each kept and each removed install", () => {
  assert.deepEqual(installLines({ keep: [], reinstall: [] }), []);
  assert.deepEqual(installLines({ keep: ["tools/a"], reinstall: ["", "tools/b"] }), [
    "kept the installed dependencies in tools/a",
    "the plugin folder: package.json or its lockfile changed, so its installed dependencies were removed; install them again",
    "tools/b: package.json or its lockfile changed, so its installed dependencies were removed; install them again",
  ]);
});

const root = mkdtempSync(path.join(tmpdir(), "skllz-installs-"));
const home = path.join(root, "home");
const outDir = path.join(root, "out", "mine");
const source = path.join(root, "source");
const { skllz } = cliIn(home);
const installed = (dir: string) => path.join(outDir, dir, "node_modules", "dep", "index.js");

const put = (base: string, relative: string, body: string) => {
  mkdirSync(path.dirname(path.join(base, relative)), { recursive: true });
  writeFileSync(path.join(base, relative), body);
};
const install = (dir: string) => put(outDir, `${dir}/node_modules/dep/index.js`, "installed\n");
const deps = (paths: string[]) => JSON.stringify({ version: 1, files: paths.map((p) => ({ path: p })) });

before(() => {
  put(source, "skills/gepa/SKILL.md", "cd ${CLAUDE_PLUGIN_ROOT}/tools/gepa && yarn install\n");
  put(source, "skills/gepa/skill-deps.json", deps(["tools/gepa/"]));
  put(source, "skills/other/SKILL.md", "node ${CLAUDE_PLUGIN_ROOT}/tools/other/cli.js\n");
  put(source, "skills/other/skill-deps.json", deps(["tools/other/"]));
  put(source, "tools/gepa/package.json", '{"dependencies":{"dep":"1"}}\n');
  put(source, "tools/gepa/yarn.lock", "dep@1\n");
  put(source, "tools/gepa/cli.ts", "v1\n");
  put(source, "tools/other/package.json", "{}\n");
  put(source, "tools/other/cli.js", "x\n");
  put(
    home,
    ".skllz/config.json",
    JSON.stringify({ version: 1, plugin: { name: "mine", outDir, layout: "plugin" }, sources: {} }),
  );
});

after(() => rmSync(root, { recursive: true, force: true }));

test("apply keeps an install whose package files did not change, even when the source code did", async () => {
  assert.equal((await skllz("add", source, "--name", "s")).code, 0);
  const first = await skllz("apply");
  assert.equal(first.code, 0, first.stderr);
  install("tools/gepa");
  const unchanged = await skllz("apply");
  assert.equal(unchanged.code, 0, unchanged.stderr);
  assert.ok(existsSync(installed("tools/gepa")));
  assert.match(unchanged.stdout, /kept the installed dependencies in tools\/gepa/);
  put(source, "tools/gepa/cli.ts", "v2\n");
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(existsSync(installed("tools/gepa")));
});

test("apply removes an install whose lockfile changed, and says to install again", async () => {
  put(source, "tools/gepa/yarn.lock", "dep@2\n");
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.ok(!existsSync(installed("tools/gepa")));
  assert.match(applied.stdout, /tools\/gepa: package\.json or its lockfile changed.*install them again/);
});

test("apply drops an install whose folder left the plugin, and keeps the others", async () => {
  install("tools/gepa");
  install("tools/other");
  assert.equal((await skllz("off", "s/other")).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.ok(!existsSync(path.join(outDir, "tools", "other")));
  assert.ok(existsSync(installed("tools/gepa")));
  assert.doesNotMatch(applied.stdout, /tools\/other/);
});
