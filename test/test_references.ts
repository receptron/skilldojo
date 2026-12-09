import assert from "node:assert/strict";
import { test } from "node:test";
import { parseManifest, type Manifest } from "../src/core/manifest.ts";
import { pluginRootOf } from "../src/core/plugin-root.ts";
import { isCovered, references, skillOfReference, uncovered } from "../src/core/references.ts";

const manifest = (value: object): Manifest => {
  const parsed = parseManifest({ version: 1, ...value });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

test("a reference ends at every delimiter of the grammar", () => {
  const ends = [" ", "\t", "\n", '"', "'", "`", ")", "]", ">", ",", ";"];
  ends.forEach((end) => assert.deepEqual(references(`\${CLAUDE_PLUGIN_ROOT}/dir/file${end}rest`), ["dir/file"], end));
});

test("trailing . and : are not part of a reference", () => {
  assert.deepEqual(references("see ${CLAUDE_PLUGIN_ROOT}/docs/a.md."), ["docs/a.md"]);
  assert.deepEqual(references("in ${CLAUDE_PLUGIN_ROOT}/docs/a.md:"), ["docs/a.md"]);
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}/docs/a.md..:"), ["docs/a.md"]);
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}/tools/x/"), ["tools/x/"]);
});

test("what is not a reference", () => {
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}"), []);
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}docs/a.md"), []);
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}/"), []);
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}/a\\b.md"), []);
  assert.deepEqual(references("docs/a.md and $CLAUDE_PLUGIN_ROOT/x"), []);
});

test("references are unique and sorted", () => {
  assert.deepEqual(references("${CLAUDE_PLUGIN_ROOT}/b ${CLAUDE_PLUGIN_ROOT}/a ${CLAUDE_PLUGIN_ROOT}/b"), ["a", "b"]);
});

test("a reference into another skill's folder names that skill", () => {
  assert.equal(skillOfReference("skills/godmode/SKILL.md"), "godmode");
  assert.equal(skillOfReference("skills/godmode"), "godmode");
  assert.equal(skillOfReference("skillsx/godmode"), null);
  assert.equal(skillOfReference("docs/skills/godmode"), null);
  ["skills/../x", "skills/-bad/SKILL.md", "skills/a b/SKILL.md", "skills/.hidden/x", "skills/"].forEach((reference) =>
    assert.equal(skillOfReference(reference), null, reference),
  );
});

test("coverage: exact path, folder on a segment boundary, skills, mentions", () => {
  const deps = manifest({
    files: [{ path: "docs/a.md" }, { path: "tools/foo/" }],
    skills: [{ name: "godmode" }],
    mentions: ["docs/more.md"],
  });
  const covered = [
    "docs/a.md",
    "tools/foo/bar",
    "tools/foo/x/y",
    "tools/foo/",
    "tools/foo",
    "skills/godmode/SKILL.md",
    "docs/more.md",
  ];
  const notCovered = [
    "docs/a.md.bak",
    "docs/b.md",
    "tools/foobar",
    "tools/fo",
    "tools/",
    "skills/other/SKILL.md",
    "docs/more.md/x",
  ];
  covered.forEach((reference) => assert.equal(isCovered(deps, reference), true, reference));
  notCovered.forEach((reference) => assert.equal(isCovered(deps, reference), false, reference));
});

test("a folder reference is covered by an entry above it, not by a file entry", () => {
  assert.equal(isCovered(manifest({ files: [{ path: "tools/" }] }), "tools/foo/"), true);
  assert.equal(isCovered(manifest({ files: [{ path: "tools/foo" }] }), "tools/foo/"), false);
});

test("without a manifest every reference is uncovered", () => {
  const text = "${CLAUDE_PLUGIN_ROOT}/a ${CLAUDE_PLUGIN_ROOT}/b";
  assert.deepEqual(uncovered(null, text), ["a", "b"]);
  assert.deepEqual(uncovered(manifest({ mentions: ["a"] }), text), ["b"]);
});

test("the plugin root is the nearest folder with a plugin manifest, else the source root", () => {
  const files = [
    "plugins/fd/.claude-plugin/plugin.json",
    "plugins/fd/skills/frontend-design/SKILL.md",
    ".claude-plugin/plugin.json",
    "skills/top/SKILL.md",
    "loose/x/SKILL.md",
  ];
  assert.equal(pluginRootOf(files, "plugins/fd/skills/frontend-design"), "plugins/fd");
  assert.equal(pluginRootOf(files, "skills/top"), "");
  assert.equal(pluginRootOf(["skills/a/SKILL.md"], "skills/a"), "");
  assert.equal(pluginRootOf(["a/.claude-plugin/plugin.json", "a/SKILL.md"], "a"), "a");
  assert.equal(pluginRootOf(["SKILL.md"], ""), "");
  assert.equal(pluginRootOf(["plugins/fdx/.claude-plugin/plugin.json"], "plugins/fd/skills/x"), "");
});
