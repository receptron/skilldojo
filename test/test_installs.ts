import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import {
  carryFailedLine,
  installLines,
  planInstalls,
  type FoundInstall,
  type NextFolder,
} from "../src/core/installs.ts";
import { carryInstalls } from "../src/io/installs.ts";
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

test("a failed carry names its folder", () => {
  assert.equal(
    carryFailedLine("tools/a", "EACCES"),
    "tools/a: could not keep its installed dependencies (EACCES); install them again",
  );
  assert.equal(
    carryFailedLine("", "EXDEV"),
    "the plugin folder: could not keep its installed dependencies (EXDEV); install them again",
  );
});

const twin = (name: string) => {
  const base = path.join(root, name);
  const pkg = '{"dependencies":{"dep":"1"}}\n';
  ["previous", "next"].forEach((side) => {
    put(base, `${side}/tools/a/package.json`, pkg);
    put(base, `${side}/tools/b/package.json`, pkg);
  });
  put(base, "previous/tools/a/node_modules/dep/index.js", "a\n");
  put(base, "previous/tools/b/node_modules/dep/index.js", "b\n");
  return { previous: path.join(base, "previous"), next: path.join(base, "next") };
};

const cannotLockFolders = process.platform === "win32" || process.getuid?.() === 0;

test("one install that cannot be moved does not stop the others", { skip: cannotLockFolders }, async () => {
  const { previous, next } = twin("partial");
  chmodSync(path.join(next, "tools", "b"), 0o555);
  try {
    const lines = await carryInstalls(previous, next);
    assert.ok(existsSync(path.join(next, "tools", "a", "node_modules", "dep", "index.js")));
    assert.ok(!existsSync(path.join(next, "tools", "b", "node_modules")));
    assert.equal(lines[0], "kept the installed dependencies in tools/a");
    assert.match(lines[1] ?? "", /^tools\/b: could not keep its installed dependencies \(.+\); install them again$/);
    assert.equal(lines.length, 2);
  } finally {
    chmodSync(path.join(next, "tools", "b"), 0o755);
  }
});

test("a node_modules that is a symbolic link is carried as the link", async (t) => {
  const { previous, next } = twin("linked");
  const elsewhere = path.join(root, "linked", "store");
  put(elsewhere, "dep/index.js", "stored\n");
  rmSync(path.join(previous, "tools", "a", "node_modules"), { recursive: true });
  try {
    symlinkSync(elsewhere, path.join(previous, "tools", "a", "node_modules"), "junction");
  } catch {
    t.skip("cannot create a symbolic link here");
    return;
  }
  const lines = await carryInstalls(previous, next);
  assert.ok(lstatSync(path.join(next, "tools", "a", "node_modules")).isSymbolicLink());
  assert.ok(existsSync(path.join(next, "tools", "a", "node_modules", "dep", "index.js")));
  assert.deepEqual(lines, ["kept the installed dependencies in tools/a", "kept the installed dependencies in tools/b"]);
});

test("an apply interrupted after the swap keeps the installs on the next run", async () => {
  install("tools/gepa");
  const previous = path.join(path.dirname(outDir), `.${path.basename(outDir)}.skllz-previous`);
  cpSync(outDir, previous, { recursive: true });
  rmSync(path.join(outDir, "tools", "gepa", "node_modules"), { recursive: true });
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.ok(existsSync(installed("tools/gepa")));
  assert.ok(!existsSync(previous));
});
