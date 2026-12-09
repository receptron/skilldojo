import assert from "node:assert/strict";
import { test } from "node:test";
import { outputKey, parseManifest, parseManifestText, pathProblem } from "../src/core/manifest.ts";

test("paths that follow the grammar pass, files and folders", () => {
  ["docs/ui-design.md", "tools/ever-better/", "a", "a/b/c.txt", ".github/x", "skillsx/y", "docs.skills/z"].forEach(
    (path) => assert.equal(pathProblem(path), null, path),
  );
});

test("every grammar violation is named", () => {
  const cases: Record<string, RegExp> = {
    "": /empty segment/,
    "/": /absolute/,
    "/etc/passwd": /absolute/,
    "a//b": /empty segment/,
    "a//": /empty segment/,
    "./a": /\. or \.\. segment/,
    "a/../b": /\. or \.\. segment/,
    "..": /\. or \.\. segment/,
    "a\\b": /uses \\/,
    "C:/x": /drive letter/,
    "c:x": /drive letter/,
    "~/x": /starts with ~/,
    "~x": /starts with ~/,
  };
  Object.entries(cases).forEach(([path, expected]) =>
    assert.match(pathProblem(path) ?? "", expected, JSON.stringify(path)),
  );
});

test("reserved roots are refused in any case and Unicode form", () => {
  [
    "skills/x/SKILL.md",
    "skills",
    "skills/",
    "Skills/x",
    "SKILLS/",
    ".claude-plugin/plugin.json",
    ".CLAUDE-PLUGIN/plugin.json",
    ".skllz-output.json",
    ".SKLLZ-OUTPUT.JSON",
    ".skllz-output.json/x",
    ".skllz-output.json/",
    ".claude-plugin/",
    ".claude-plugin/x/y",
  ].forEach((path) => assert.match(pathProblem(path) ?? "", /reserved/, path));
});

test("output keys fold case and Unicode normalisation", () => {
  assert.equal(outputKey("Docs/Guide.md"), outputKey("docs/guide.md"));
  assert.equal(outputKey("caf\u00e9"), outputKey("cafe\u0301"));
  assert.notEqual(outputKey("docs/a"), outputKey("docs/b"));
});

test("a minimal manifest gets every default", () => {
  const parsed = parseManifest({ version: 1, files: [{ path: "docs/a.md" }], skills: [{ name: "godmode" }] });
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      version: 1,
      files: [{ path: "docs/a.md", required: true }],
      skills: [{ name: "godmode", required: true }],
      plugins: [],
      commands: [],
      mentions: [],
    },
  });
});

test("malformed manifests are refused with a reason", () => {
  const refused = (value: unknown, reason: RegExp) => {
    const parsed = parseManifest(value);
    assert.equal(parsed.ok, false, JSON.stringify(value));
    if (!parsed.ok) assert.match(parsed.error, reason);
  };
  refused({}, /version/);
  refused({ version: 2 }, /version/);
  refused({ version: 1, file: [] }, /file/);
  refused({ version: 1, files: [{ path: "a", optional: true }] }, /optional/);
  refused({ version: 1, files: [{ path: "../x" }] }, /\.\. segment/);
  refused({ version: 1, mentions: ["skills/a/SKILL.md"] }, /reserved/);
  refused({ version: 1, skills: [{ name: "../x" }] }, /letters, digits/);
  refused({ version: 1, skills: [{ name: "a/b" }] }, /letters, digits/);
  refused({ version: 1, files: [{ path: "a", required: "yes" }] }, /required/);
  refused(null, /top level/);
  refused({ version: 1, plugins: [{ name: "gate" }] }, /source/);
});

test("manifest text that is not JSON is refused", () => {
  const parsed = parseManifestText("{ version: 1");
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.match(parsed.error, /not valid JSON/);
});
