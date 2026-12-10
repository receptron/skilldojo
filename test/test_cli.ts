import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-cli-"));
const home = path.join(root, "home");
const outDir = path.join(root, "out", "mine");
const upstream = path.join(root, "upstream");

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], {
    cwd: upstream,
  });

const writeSkill = (dir: string, name: string, body = `# ${name}\n`) => {
  mkdirSync(path.join(dir, "skills", name), { recursive: true });
  writeFileSync(path.join(dir, "skills", name, "SKILL.md"), body);
};

const { skllz, json } = cliIn(home);

before(() => {
  mkdirSync(upstream, { recursive: true });
  git("init", "--quiet");
  writeSkill(upstream, "alpha", "Run ${CLAUDE_PLUGIN_ROOT}/scripts/x.mjs\n");
  writeSkill(upstream, "beta");
  git("add", "-A");
  git("commit", "--quiet", "-m", "first");
  mkdirSync(path.join(home, ".skllz"), { recursive: true });
  const config = { version: 1, plugin: { name: "mine", outDir, layout: "plugin" }, sources: {} };
  writeFileSync(path.join(home, ".skllz", "config.json"), JSON.stringify(config));
});

after(() => rmSync(root, { recursive: true, force: true }));

test("add clones a git source and turns every skill on", async () => {
  const added = await skllz("add", pathToFileURL(upstream).href, "--name", "up");
  assert.equal(added.code, 0, added.stderr);
  assert.match(added.stdout, /added up: 2 skill\(s\), all on/);
  assert.ok(existsSync(path.join(home, ".skllz", "sources", "up", "skills", "alpha", "SKILL.md")));
  assert.match((await skllz("list")).stdout, /\[x\] up {2}2\/2 on/);
});

test("apply writes a plugin with only the skills that are on", async () => {
  assert.equal((await skllz("off", "up/beta")).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.ok(existsSync(path.join(outDir, "skills", "alpha", "SKILL.md")));
  assert.ok(!existsSync(path.join(outDir, "skills", "beta")));
  assert.deepEqual(JSON.parse(readFileSync(path.join(outDir, ".claude-plugin", "plugin.json"), "utf8")).name, "mine");
  assert.match(applied.stderr, /alpha refers to plugin files that are not copied/);
  assert.match((await skllz("status")).stdout, /up to date/);
});

test("update reports a new upstream skill, which starts off", async () => {
  writeSkill(upstream, "gamma");
  writeFileSync(path.join(upstream, "skills", "alpha", "SKILL.md"), "changed\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "second");
  const updated = await skllz("update");
  assert.equal(updated.code, 0, updated.stderr);
  assert.match(updated.stdout, /\+ gamma \(off/);
  assert.match(updated.stdout, /~ alpha/);
  assert.match((await skllz("status")).stdout, /behind the config/);
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(!existsSync(path.join(outDir, "skills", "gamma")));
  assert.equal(
    readFileSync(path.join(outDir, "skills", "alpha", "SKILL.md"), "utf8").replace(/\r\n/g, "\n"),
    "changed\n",
  );
});

test("--json output is machine-readable", async () => {
  const listed = await json("list");
  assert.ok(typeof listed === "object" && listed !== null && "sources" in listed && Array.isArray(listed.sources));
  const status = await json("status");
  assert.ok(typeof status === "object" && status !== null && "output" in status && status.output === "current");
});

test("a second source with the same skill name renames both, and says so", async () => {
  const local = path.join(root, "local");
  writeSkill(local, "alpha");
  assert.equal((await skllz("add", local)).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stderr, /local\/alpha is written as local-alpha: alpha is already taken/);
  assert.match(applied.stderr, /up\/alpha is written as up-alpha: alpha is already taken/);
  assert.ok(existsSync(path.join(outDir, "skills", "local-alpha", "SKILL.md")));
  assert.ok(existsSync(path.join(outDir, "skills", "up-alpha", "SKILL.md")));
  assert.equal((await skllz("off", "local")).code, 0);
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(existsSync(path.join(outDir, "skills", "alpha", "SKILL.md")));
});

test("rename writes a skill under another name, refuses one in use, and --reset undoes it", async () => {
  assert.equal((await skllz("on", "local")).code, 0);
  const named = await skllz("rename", "local/alpha", "alpha-local");
  assert.equal(named.code, 0, named.stderr);
  assert.match(named.stdout, /local\/alpha -> alpha-local/);
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(existsSync(path.join(outDir, "skills", "alpha-local", "SKILL.md")));
  assert.ok(existsSync(path.join(outDir, "skills", "alpha", "SKILL.md")));
  const taken = await skllz("rename", "up/beta", "alpha-local");
  assert.equal(taken.code, 1);
  assert.match(taken.stderr, /"alpha-local" is already the name of local\/alpha, which is on/);
  const shared = await skllz("rename", "local/alpha", "gamma");
  assert.equal(shared.code, 0, shared.stderr);
  assert.match(shared.stderr, /warning: up\/gamma is also written as gamma/);
  assert.deepEqual(await json("rename", "local/alpha", "--reset"), {
    skill: "local/alpha",
    as: null,
    warnings: [],
    notes: [],
  });
  assert.match((await skllz("apply")).stderr, /local\/alpha is written as local-alpha/);
  assert.equal((await skllz("off", "local")).code, 0);
  assert.equal((await skllz("apply")).code, 0);
});

test("rename needs a skill and exactly one of a new name or --reset", async () => {
  const refusedWithUsage = async (...args: string[]) => {
    const result = await skllz("rename", ...args);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /usage: skllz rename <source>\/<skill> <new-name>/);
  };
  await refusedWithUsage();
  await refusedWithUsage("local/alpha");
  await refusedWithUsage("local/alpha", "x", "--reset");
  assert.match((await skllz("rename", "local", "x")).stderr, /expected <source>\/<skill>, got "local"/);
  assert.match((await skllz("rename", "local/alpha", "a b")).stderr, /"a b" is not a valid skill name/);
});

test("apply refuses a folder skllz did not write", async () => {
  const configFile = path.join(home, ".skllz", "config.json");
  const config = JSON.parse(readFileSync(configFile, "utf8"));
  const foreign = path.join(root, "foreign");
  mkdirSync(foreign);
  writeFileSync(configFile, JSON.stringify({ ...config, plugin: { name: "mine", outDir: foreign, layout: "plugin" } }));
  const refused = await skllz("apply");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /was not written by skllz/);
  writeFileSync(configFile, JSON.stringify(config));
});

const siblingOf = (role: string) => path.join(path.dirname(outDir), `.${path.basename(outDir)}.skllz-${role}`);

test("an apply killed between its two renames is reported by a dry run and recovered by the next apply", async () => {
  renameSync(outDir, siblingOf("previous"));
  mkdirSync(siblingOf("staging"));
  writeFileSync(
    path.join(siblingOf("staging"), ".skllz-output.json"),
    JSON.stringify({ version: 1, plugin: "mine", copies: [] }),
  );
  const dry = await skllz("apply", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.match(dry.stderr, /left from an interrupted apply/);
  assert.ok(existsSync(siblingOf("previous")) && !existsSync(outDir));
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stderr, /restored .* from an apply that was interrupted/);
  assert.ok(existsSync(path.join(outDir, "skills", "alpha", "SKILL.md")));
  assert.ok(!existsSync(siblingOf("previous")) && !existsSync(siblingOf("staging")));
});

test("a foreign folder at the output keeps the previous plugin of an interrupted apply", async () => {
  renameSync(outDir, siblingOf("previous"));
  mkdirSync(outDir);
  writeFileSync(path.join(outDir, "mine.txt"), "keep");
  const refused = await skllz("apply");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /was not written by skllz/);
  assert.ok(existsSync(path.join(siblingOf("previous"), "skills", "alpha", "SKILL.md")));
  rmSync(outDir, { recursive: true });
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(existsSync(path.join(outDir, "skills", "alpha", "SKILL.md")) && !existsSync(siblingOf("previous")));
});

test("a folder of the user's at a working folder's name is never deleted", async () => {
  mkdirSync(siblingOf("staging"));
  writeFileSync(path.join(siblingOf("staging"), "mine.txt"), "keep");
  const refused = await skllz("apply");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /was not written by skllz/);
  assert.equal(readFileSync(path.join(siblingOf("staging"), "mine.txt"), "utf8"), "keep");
  rmSync(siblingOf("staging"), { recursive: true });
});

test("a live lock stops a second command; a stale one is taken over", async () => {
  const lock = path.join(home, ".skllz", "lock");
  writeFileSync(lock, `${process.pid}\n`);
  const blocked = await skllz("off", "up");
  assert.equal(blocked.code, 1);
  assert.match(blocked.stderr, /another skllz is running/);
  writeFileSync(lock, "999999999\n");
  assert.equal((await skllz("on", "up")).code, 0);
  assert.ok(!existsSync(lock));
});

test("a failed add leaves no clone behind", async () => {
  const empty = path.join(root, "empty-repo");
  mkdirSync(empty);
  execFileSync("git", ["-c", "init.defaultBranch=main", "init", "--quiet"], { cwd: empty });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--allow-empty", "-m", "e"], {
    cwd: empty,
  });
  const failed = await skllz("add", pathToFileURL(empty).href, "--name", "empty");
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /no skills found/);
  assert.ok(!existsSync(path.join(home, ".skllz", "sources", "empty")));
});

test("--json covers help and version", async () => {
  assert.deepEqual(Object.keys((await json("--version")) ?? {}), ["version"]);
  const help = await json("--help");
  assert.ok(typeof help === "object" && help !== null && "usage" in help && Array.isArray(help.usage));
});

const trySymlink = (target: string, link: string): boolean => {
  try {
    symlinkSync(target, link, "dir");
    return true;
  } catch {
    return false;
  }
};

test("a symbolic link at the output, dangling or not, is left alone", async (t) => {
  const configFile = path.join(home, ".skllz", "config.json");
  const config = JSON.parse(readFileSync(configFile, "utf8"));
  const link = path.join(root, "linked-out");
  if (!trySymlink(path.join(root, "nowhere"), link)) return t.skip("symbolic links are not permitted here");
  writeFileSync(configFile, JSON.stringify({ ...config, plugin: { name: "mine", outDir: link, layout: "plugin" } }));
  const dangling = await skllz("apply");
  assert.equal(dangling.code, 1);
  assert.match(dangling.stderr, /was not written by skllz/);
  assert.ok(lstatSync(link).isSymbolicLink());
  rmSync(link);
  assert.ok(trySymlink(outDir, link));
  assert.equal((await skllz("apply")).code, 1);
  assert.ok(lstatSync(link).isSymbolicLink());
  rmSync(link);
  writeFileSync(configFile, JSON.stringify(config));
});

test("user errors exit 1 with a message, also as JSON", async () => {
  assert.match((await skllz("on", "nope")).stderr, /no source named "nope"/);
  assert.match((await skllz("add", path.join(root, "missing"))).stderr, /does not exist/);
  assert.match((await skllz("frobnicate")).stderr, /unknown command/);
  assert.deepEqual(await json("on", "nope/x"), { error: 'no source named "nope" (known: local, up)' });
  assert.equal((await skllz("add", upstream, "--name", "../x")).code, 1);
});
