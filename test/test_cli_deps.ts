import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-deps-"));
const home = path.join(root, "home");
const outDir = path.join(root, "out", "mine");
const plugin = path.join(root, "plugin");
const market = path.join(root, "market");
const { skllz } = cliIn(home);

const put = (base: string, relative: string, body: string) => {
  mkdirSync(path.dirname(path.join(base, relative)), { recursive: true });
  writeFileSync(path.join(base, relative), body);
};
const read = (relative: string) => readFileSync(path.join(outDir, relative), "utf8").replace(/\r\n/g, "\n");
const deps = (manifest: object) => JSON.stringify({ version: 1, ...manifest });

before(() => {
  put(plugin, "skills/ui-review/SKILL.md", "Read ${CLAUDE_PLUGIN_ROOT}/docs/ui-design.md first.\n");
  put(plugin, "skills/ui-review/skill-deps.json", deps({ files: [{ path: "docs/ui-design.md" }] }));
  put(plugin, "skills/mortal/SKILL.md", "Follow ${CLAUDE_PLUGIN_ROOT}/skills/godmode/SKILL.md\n");
  put(plugin, "skills/mortal/skill-deps.json", deps({ skills: [{ name: "godmode" }] }));
  put(plugin, "skills/godmode/SKILL.md", "# godmode\n");
  put(plugin, "skills/ever-better/SKILL.md", "node ${CLAUDE_PLUGIN_ROOT}/tools/eb/cli.ts\n");
  put(plugin, "skills/ever-better/skill-deps.json", deps({ files: [{ path: "tools/eb/" }] }));
  put(plugin, "skills/broken/SKILL.md", "# broken\n");
  put(plugin, "skills/broken/skill-deps.json", deps({ files: [{ path: "docs/none.md" }] }));
  put(plugin, "docs/ui-design.md", "design v1\n");
  put(plugin, "tools/eb/cli.ts", "cli\n");
  put(plugin, "tools/eb/lib/a.ts", "a\n");
  put(market, "docs/fd.md", "the repository's own, not the plugin's\n");
  put(market, "plugins/fd/.claude-plugin/plugin.json", "{}");
  put(market, "plugins/fd/skills/fd/SKILL.md", "Use ${CLAUDE_PLUGIN_ROOT}/docs/fd.md\n");
  put(market, "plugins/fd/skills/fd/skill-deps.json", deps({ files: [{ path: "docs/fd.md" }] }));
  put(market, "plugins/fd/docs/fd.md", "the plugin's\n");
  put(
    home,
    ".skllz/config.json",
    JSON.stringify({ version: 1, plugin: { name: "mine", outDir, layout: "plugin" }, sources: {} }),
  );
});

after(() => rmSync(root, { recursive: true, force: true }));

test("declared files land at their path and a required skill is pulled in", async () => {
  assert.equal((await skllz("add", plugin, "--name", "c")).code, 0);
  assert.equal((await skllz("off", "c")).code, 0);
  assert.equal((await skllz("on", "c/ui-review", "c/mortal", "c/ever-better")).code, 0);
  const dryRun = await skllz("apply", "--dry-run");
  assert.match(dryRun.stdout, /would write 4 skill\(s\) and 3 file\(s\)/);
  assert.match(dryRun.stdout, /godmode {2}<- c\/godmode \(needed by c\/mortal\)/);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.equal(read("docs/ui-design.md"), "design v1\n");
  assert.equal(read("tools/eb/cli.ts"), "cli\n");
  assert.equal(read("tools/eb/lib/a.ts"), "a\n");
  assert.equal(read("skills/godmode/SKILL.md"), "# godmode\n");
  assert.doesNotMatch(applied.stderr, /refers to plugin files that are not copied/);
  assert.match((await skllz("list")).stdout, /\[\+\] godmode {2}<- needed by c\/mortal/);
});

test("a change to a declared file upstream makes status behind, and apply copies it", async () => {
  assert.match((await skllz("status")).stdout, /up to date/);
  put(plugin, "docs/ui-design.md", "design v2\n");
  assert.match((await skllz("status")).stdout, /behind the config/);
  assert.equal((await skllz("apply")).code, 0);
  assert.equal(read("docs/ui-design.md"), "design v2\n");
});

test("switching the dependent off drops the pulled-in skill", async () => {
  assert.equal((await skllz("off", "c/mortal")).code, 0);
  assert.equal((await skllz("apply")).code, 0);
  assert.ok(!existsSync(path.join(outDir, "skills", "godmode")));
  assert.equal((await skllz("on", "c/mortal")).code, 0);
  assert.equal((await skllz("apply")).code, 0);
});

test("a missing required file stops apply before anything is written", async () => {
  const before = read(".skllz-output.json");
  assert.equal((await skllz("on", "c/broken")).code, 0);
  const refused = await skllz("apply");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /c\/broken needs docs\/none\.md, which is missing in source c/);
  assert.equal(read(".skllz-output.json"), before);
  assert.match((await skllz("status")).stderr, /c\/broken needs docs\/none\.md/);
  assert.equal((await skllz("off", "c/broken")).code, 0);
});

test("a symbolic link inside a declared folder counts as missing", async (t) => {
  const link = path.join(plugin, "tools", "eb", "escape");
  try {
    symlinkSync(path.join(root, "home"), link, "dir");
  } catch {
    t.skip("symbolic links are not available here");
    return;
  }
  const refused = await skllz("apply");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /c\/ever-better needs tools\/eb\/, which is missing/);
  rmSync(link);
  assert.equal((await skllz("apply")).code, 0);
});

test("in a marketplace, files are read from the plugin's own root", async () => {
  assert.equal((await skllz("off", "c")).code, 0);
  assert.equal((await skllz("add", market, "--name", "m", "--skills-dir", "plugins/fd/skills")).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.equal(read("docs/fd.md"), "the plugin's\n");
});
