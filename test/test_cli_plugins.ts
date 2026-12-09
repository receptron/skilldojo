import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { scanSkillsRoot, withSkills } from "../src/io/loaded.ts";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-plugins-"));
const home = path.join(root, "home");
const skillsRoot = path.join(home, ".claude", "skills");
const bin = path.join(root, "bin");
const source = path.join(root, "source");
const installPath = path.join(root, "cache", "centaur");

const put = (file: string, body = "# skill\n") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
};

const linksWork = (() => {
  try {
    put(path.join(root, "elsewhere", "linked", "SKILL.md"));
    mkdirSync(skillsRoot, { recursive: true });
    symlinkSync(path.join(root, "elsewhere", "linked"), path.join(skillsRoot, "linked"), "dir");
    return true;
  } catch {
    return false;
  }
})();

before(() => {
  put(path.join(skillsRoot, "plain", "SKILL.md"));
  put(path.join(skillsRoot, "not-a-skill", "README.md"));
  put(path.join(skillsRoot, "theirs", ".claude-plugin", "plugin.json"), "{}");
  put(path.join(skillsRoot, "theirs", "skills", "inner", "SKILL.md"));
  put(path.join(skillsRoot, "mine", ".skllz-output.json"), "{}");
  put(path.join(skillsRoot, "mine", "skills", "ui-review", "SKILL.md"));
  put(path.join(skillsRoot, ".mine.skllz-staging", "SKILL.md"));
  put(path.join(installPath, "skills", "ui-review", "SKILL.md"));
  put(path.join(installPath, "skills", "Bad Name", "SKILL.md"));
  put(path.join(installPath, "skills", "empty", "README.md"));
  put(path.join(source, "skills", "ui-review", "SKILL.md"));
  put(path.join(source, "skills", "plain", "SKILL.md"));
  const listed = [
    { id: "centaur@m", enabled: true, scope: "user", installPath },
    { id: "cc-plugin-easel@builtin", enabled: false, scope: "user" },
  ];
  put(path.join(bin, "claude"), `#!/bin/sh\n/bin/cat <<'EOF'\n${JSON.stringify(listed)}\nEOF\n`);
  chmodSync(path.join(bin, "claude"), 0o755);
  const config = { version: 1, plugin: { name: "mine", outDir: path.join(skillsRoot, "mine") }, sources: {} };
  put(path.join(home, ".skllz", "config.json"), JSON.stringify(config));
});

after(() => rmSync(root, { recursive: true, force: true }));

test("the standalone folder: plain and linked skills, other plugins; skllz's own folders skipped", async () => {
  const found = await scanSkillsRoot(skillsRoot);
  assert.deepEqual(found.skillsDirPlugins, [{ name: "theirs", skills: ["inner"] }]);
  const expected = [
    ...(linksWork
      ? [{ name: "linked", origin: { kind: "link", target: path.join(root, "elsewhere", "linked") } }]
      : []),
    { name: "plain", origin: { kind: "folder" } },
  ];
  assert.deepEqual(found.standalone, expected);
  assert.deepEqual(await scanSkillsRoot(path.join(root, "absent")), { standalone: [], skillsDirPlugins: [] });
});

test("an installed plugin's skills are the valid folders holding SKILL.md", async () => {
  const [seen] = await withSkills([{ id: "centaur@m", enabled: true, scope: "user", installPath }]);
  assert.deepEqual(seen?.skills, ["ui-review"]);
});

test("plugins lists what else loads and the names it shares", { skip: process.platform === "win32" }, async () => {
  const { skllz } = cliIn(home, { PATH: bin });
  assert.equal((await skllz("add", source, "--name", "local")).code, 0);
  const shown = await skllz("plugins");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stdout, /installed plugins:\n {2}\[x\] centaur@m {2}user, 1 skill\(s\)/);
  assert.match(shown.stdout, /built-in plugins:\n {2}\[ \] cc-plugin-easel@builtin/);
  assert.match(shown.stdout, /other plugin in .*: theirs \(1 skill\(s\)\)/);
  assert.match(shown.stderr, /ui-review is also loaded from plugin centaur@m; "claude plugin disable centaur@m"/);
  assert.match(shown.stderr, /plain is also loaded from the standalone skill/);
});

test("status does not call claude, and still warns about a standalone skill of the same name", async () => {
  const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere") });
  if (process.platform === "win32") assert.equal((await skllz("add", source, "--name", "local")).code, 0);
  const status = await skllz("status");
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stderr, /plain is also loaded from the standalone skill/);
  assert.doesNotMatch(status.stderr, /centaur@m|claude plugin list/);
});

test("without claude, plugins says so and still shows the standalone folder", async () => {
  const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere") });
  const shown = await skllz("plugins");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stderr, /cannot list the installed plugins \("claude plugin list --json"\)/);
  assert.match(shown.stdout, /standalone skills in /);
});
