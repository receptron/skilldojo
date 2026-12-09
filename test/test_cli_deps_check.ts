import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-check-"));
const repo = path.join(root, "repo");
const { skllz } = cliIn(path.join(root, "home"));

const put = (relative: string, body: string) => {
  mkdirSync(path.dirname(path.join(repo, relative)), { recursive: true });
  writeFileSync(path.join(repo, relative), body);
};
const skill = (name: string) => path.join(repo, "skills", name);
const deps = (manifest: object) => JSON.stringify({ version: 1, ...manifest });

before(() => {
  put("skills/ui-review/SKILL.md", "Read ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md, then /godmode.\n");
  put("skills/ui-review/skill-deps.json", deps({ files: [{ path: "docs/ui-design.md" }] }));
  put("skills/godmode/SKILL.md", "# godmode\n");
  put(
    "skills/fresh/SKILL.md",
    "Run ${CLAUDE_PLUGIN_ROOT}/tools/t/ and ${CLAUDE_PLUGIN_ROOT}/skills/godmode/SKILL.md\n",
  );
  put("docs/ui-design.md", "design\n");
  put("tools/t/cli.js", "cli\n");
  execFileSync("git", ["init", "--quiet"], { cwd: repo });
});

after(() => rmSync(root, { recursive: true, force: true }));

test("check passes on an up-to-date manifest and prints sibling mentions as suggestions", async () => {
  const checked = await skllz("deps", "check", skill("ui-review"), skill("godmode"));
  assert.equal(checked.code, 0, checked.stderr);
  assert.match(checked.stdout, /ui-review: ok\n {2}suggestion: \/godmode is mentioned, but no skills entry names it/);
  assert.match(checked.stdout, /godmode: ok/);
});

test("check exits 1 when SKILL.md starts needing a file the manifest does not name", async () => {
  put(
    "skills/ui-review/SKILL.md",
    "Read ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md and ${CLAUDE_PLUGIN_ROOT}/docs/tokens.md\n",
  );
  const checked = await skllz("deps", "check", skill("ui-review"));
  assert.equal(checked.code, 1);
  assert.match(
    checked.stdout,
    /ui-review: 1 problem\(s\)\n {2}error: \$\{CLAUDE_PLUGIN_ROOT\}\/docs\/tokens\.md is not covered/,
  );
  const json = await skllz("deps", "check", skill("ui-review"), "--json");
  assert.equal(json.code, 1);
  assert.equal(JSON.parse(json.stdout).ok, false);
});

test("a declared file that is a symbolic link is missing for the check too", async (t) => {
  put("skills/ui-review/SKILL.md", "Read ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md\n");
  rmSync(path.join(repo, "docs", "ui-design.md"));
  try {
    symlinkSync(path.join(root, "home"), path.join(repo, "docs", "ui-design.md"));
  } catch {
    t.skip("symbolic links are not available here");
    return;
  }
  const checked = await skllz("deps", "check", skill("ui-review"));
  assert.equal(checked.code, 1);
  assert.match(checked.stdout, /files entry docs\/ui-design\.md does not exist/);
});

test("suggest writes a first manifest that the check accepts, and never replaces one", async () => {
  const dryRun = await skllz("deps", "suggest", skill("fresh"), "--dry-run");
  assert.equal(dryRun.code, 0, dryRun.stderr);
  assert.ok(!existsSync(path.join(skill("fresh"), "skill-deps.json")));
  assert.match(dryRun.stdout, /"path": "tools\/t\/"/);
  assert.equal((await skllz("deps", "suggest", skill("fresh"))).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(path.join(skill("fresh"), "skill-deps.json"), "utf8")), {
    version: 1,
    files: [{ path: "tools/t/" }],
    skills: [{ name: "godmode" }],
  });
  assert.equal((await skllz("deps", "check", skill("fresh"))).code, 0);
  const again = await skllz("deps", "suggest", skill("fresh"));
  assert.equal(again.code, 1);
  assert.match(again.stderr, /already exists/);
});

test("each declared path is checked on its own", async () => {
  put("skills/two/SKILL.md", "# two\n");
  put(
    "skills/two/skill-deps.json",
    deps({ files: [{ path: "tools/t/" }, { path: "docs/none.md" }], mentions: ["tools/t/cli.js"] }),
  );
  const checked = await skllz("deps", "check", skill("two"));
  assert.equal(checked.code, 1);
  assert.deepEqual(
    checked.stdout.split("\n").filter((line) => line.includes("error:")),
    ["  error: files entry docs/none.md does not exist in the source"],
  );
});

test("a folder without SKILL.md, outside git, or no folder at all is refused", async () => {
  assert.match((await skllz("deps", "check", path.join(repo, "docs"))).stderr, /has no SKILL\.md/);
  const loose = path.join(root, "loose");
  mkdirSync(loose);
  writeFileSync(path.join(loose, "SKILL.md"), "# loose\n");
  assert.match((await skllz("deps", "check", loose)).stderr, /not inside a git repository/);
  assert.match((await skllz("deps", "check")).stderr, /usage: "skllz deps check/);
  assert.match((await skllz("deps")).stderr, /usage/);
});
