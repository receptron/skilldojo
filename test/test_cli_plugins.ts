import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { listInstalledPlugins } from "../src/io/claude.ts";
import { scanSkillsRoot, withSkills } from "../src/io/loaded.ts";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-plugins-"));
const home = path.join(root, "home");
const configDir = path.join(root, "claude-config");
const skillsRoot = path.join(configDir, "skills");
const bin = path.join(root, "bin");
const source = path.join(root, "source");
const installPath = path.join(root, "cache", "centaur");

const put = (file: string, body = "# skill\n") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
};

const fakeClaude = (dir: string, json: string, exitCode = 0) => {
  if (process.platform === "win32") {
    const check = `if not "%*"=="plugin list --json" exit /b 9`;
    put(path.join(dir, "claude.cmd"), `@echo off\r\n${check}\r\necho ${json}\r\nexit /b ${exitCode}\r\n`);
    return;
  }
  const check = `[ "$*" = "plugin list --json" ] || exit 9`;
  put(path.join(dir, "claude"), `#!/bin/sh\n${check}\n/bin/cat <<'EOF'\n${json}\nEOF\nexit ${exitCode}\n`);
  chmodSync(path.join(dir, "claude"), 0o755);
};

const linksWork = (() => {
  try {
    put(path.join(root, "elsewhere", "linked", "SKILL.md"));
    mkdirSync(skillsRoot, { recursive: true });
    symlinkSync(path.join(root, "elsewhere", "linked"), path.join(skillsRoot, "linked"), "dir");
    mkdirSync(path.join(skillsRoot, "fake-mine"));
    symlinkSync(
      path.join(root, "elsewhere", "marker.json"),
      path.join(skillsRoot, "fake-mine", ".skllz-output.json"),
      "file",
    );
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
  put(path.join(skillsRoot, "theirs", "skills", "ui-review", "SKILL.md"));
  put(path.join(skillsRoot, "fake-mine", "SKILL.md"));
  put(path.join(root, "elsewhere", "marker.json"), JSON.stringify({ version: 1, plugin: "x", copies: [] }));
  put(path.join(skillsRoot, "mine", ".skllz-output.json"), JSON.stringify({ version: 1, plugin: "mine", copies: [] }));
  put(path.join(skillsRoot, "mine", ".claude-plugin", "plugin.json"), "{}");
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
  fakeClaude(bin, JSON.stringify(listed));
  const config = {
    version: 1,
    plugin: { name: "mine", outDir: path.join(skillsRoot, "mine"), layout: "plugin" },
    sources: {},
  };
  put(path.join(home, ".skllz", "config.json"), JSON.stringify(config));
});

after(() => rmSync(root, { recursive: true, force: true }));

test("the standalone folder: plain and linked skills, other plugins; only skllz's real marker skips a folder", async () => {
  const found = await scanSkillsRoot(skillsRoot);
  assert.deepEqual(found.skillsDirPlugins, [{ name: "theirs", skills: ["inner", "ui-review"] }]);
  const expected = [
    { name: "fake-mine", origin: { kind: "folder" } },
    ...(linksWork
      ? [{ name: "linked", origin: { kind: "link", target: path.join(root, "elsewhere", "linked") } }]
      : []),
    { name: "plain", origin: { kind: "folder" } },
  ];
  assert.deepEqual(found.standalone, expected);
  assert.deepEqual(await scanSkillsRoot(path.join(root, "absent")), {
    standalone: [],
    skillsDirPlugins: [],
    unreadable: [],
  });
});

test("an installed plugin's skills are the valid folders holding SKILL.md", async () => {
  const [seen] = await withSkills([{ id: "centaur@m", enabled: true, scope: "user", installPath }]);
  assert.deepEqual(seen?.skills, ["ui-review"]);
});

test("plugins lists what else loads and the names it shares", async () => {
  const { skllz } = cliIn(home, { PATH: bin, CLAUDE_CONFIG_DIR: configDir });
  assert.equal((await skllz("add", source, "--name", "local")).code, 0);
  const shown = await skllz("plugins");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stdout, /installed plugins:\n {2}\[x\] centaur@m {2}user, 1 skill\(s\)/);
  assert.match(shown.stdout, /built-in plugins:\n {2}\[ \] cc-plugin-easel@builtin/);
  assert.match(shown.stdout, /other plugin in .*: theirs \(2 skill\(s\)\)/);
  assert.match(shown.stderr, /ui-review is also loaded from plugin centaur@m; "claude plugin disable centaur@m"/);
  assert.match(shown.stderr, /plain is also loaded from the standalone skill/);
  const json = JSON.parse((await skllz("plugins", "--json")).stdout);
  assert.equal(json.skillsRoot, skillsRoot);
  assert.deepEqual(json.installed, [
    { id: "centaur@m", enabled: true, scope: "user", builtIn: false, skills: ["ui-review"] },
    { id: "cc-plugin-easel@builtin", enabled: false, scope: "user", builtIn: true, skills: [] },
  ]);
  assert.deepEqual(json.skillsDirPlugins, [{ name: "theirs", skills: ["inner", "ui-review"] }]);
  assert.deepEqual(
    json.standalone.find((skill: { name: string }) => skill.name === "plain"),
    { name: "plain", origin: { kind: "folder" } },
  );
  assert.equal(json.shared.length, 3);
  assert.deepEqual(json.warnings, json.shared);
});

test("status does not call claude, and still warns about a standalone skill of the same name", async () => {
  const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere"), CLAUDE_CONFIG_DIR: configDir });
  const status = await skllz("status");
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stderr, /plain is also loaded from the standalone skill/);
  assert.match(status.stderr, /ui-review is also loaded from plugin theirs@skills-dir/);
  assert.doesNotMatch(status.stderr, /centaur@m|claude plugin list/);
});

test("when claude fails, plugins gives the reason and still shows the folder", async () => {
  const failing = path.join(root, "failing-cli-bin");
  fakeClaude(failing, "Not logged in", 1);
  const { skllz } = cliIn(home, { PATH: failing, CLAUDE_CONFIG_DIR: configDir });
  const shown = await skllz("plugins");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stderr, /cannot list the installed plugins/);
  assert.match(shown.stdout, /standalone skills in /);
  assert.doesNotMatch(shown.stdout, /installed plugins:/);
});

test("without claude, plugins says so and still shows the standalone folder", async () => {
  const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere"), CLAUDE_CONFIG_DIR: configDir });
  const shown = await skllz("plugins");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stderr, /cannot list the installed plugins \("claude plugin list --json"\)/);
  assert.match(shown.stdout, /standalone skills in /);
});

test("claude failing or hanging is a reason, never a crash", { skip: process.platform === "win32" }, async () => {
  const failing = path.join(root, "failing-bin");
  fakeClaude(failing, "Not logged in", 1);
  const failed = await listInstalledPlugins({ env: { PATH: failing } });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.error, /cannot list the installed plugins/);
  const hanging = path.join(root, "hanging-bin");
  put(path.join(hanging, "claude"), "#!/bin/sh\nexec /bin/sleep 5\n");
  chmodSync(path.join(hanging, "claude"), 0o755);
  const started = Date.now();
  const timedOut = await listInstalledPlugins({ env: { PATH: hanging }, timeout_ms: 200 });
  assert.equal(timedOut.ok, false);
  assert.ok(Date.now() - started < 4000);
});

test("with nothing shared, status prints what it printed before and never runs claude", async () => {
  const quiet = path.join(root, "quiet");
  const called = path.join(root, "claude-was-called");
  const spy = path.join(root, "spy-bin");
  if (process.platform === "win32") put(path.join(spy, "claude.cmd"), `@echo off\r\necho x > "${called}"\r\n`);
  else {
    put(path.join(spy, "claude"), `#!/bin/sh\n/usr/bin/touch "${called}"\n`);
    chmodSync(path.join(spy, "claude"), 0o755);
  }
  const quietHome = path.join(quiet, "home");
  put(path.join(quietHome, ".claude", "skills", "unrelated", "SKILL.md"));
  put(path.join(quiet, "src", "skills", "only-mine", "SKILL.md"));
  const outDir = path.join(quiet, "out", "mine");
  put(
    path.join(quietHome, ".skllz", "config.json"),
    JSON.stringify({ version: 1, plugin: { name: "mine", outDir, layout: "plugin" }, sources: {} }),
  );
  const { skllz } = cliIn(quietHome, { PATH: spy });
  assert.equal((await skllz("add", path.join(quiet, "src"), "--name", "q")).code, 0);
  const status = await skllz("status");
  assert.equal(status.code, 0, status.stderr);
  assert.equal(status.stderr, "");
  assert.deepEqual(status.stdout.trimEnd().split("\n").slice(1), [
    `plugin: mine -> ${outDir} (not written yet)`,
    "skills on: 1",
    "  q: 1/1 on",
  ]);
  const json = JSON.parse((await skllz("status", "--json")).stdout);
  assert.deepEqual(Object.keys(json).sort(), [
    "config",
    "notes",
    "outDir",
    "output",
    "plugin",
    "skillsOn",
    "sources",
    "warnings",
  ]);
  assert.equal(existsSync(called), false);
});

test(
  "an unreadable folder in the skills folder is skipped with a warning",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const locked = path.join(skillsRoot, "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o000);
    try {
      const { skllz } = cliIn(home, { PATH: path.join(root, "nowhere"), CLAUDE_CONFIG_DIR: configDir });
      const status = await skllz("status");
      assert.equal(status.code, 0, status.stderr);
      assert.match(status.stderr, /cannot read .*locked, skipped/);
      assert.match(status.stderr, /plain is also loaded from the standalone skill/);
    } finally {
      chmodSync(locked, 0o755);
    }
  },
);
