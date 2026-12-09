import assert from "node:assert/strict";
import { test } from "node:test";
import { discover, skillsIn } from "../src/core/discover.ts";

test("a plugin layout finds skills/<name>/SKILL.md", () => {
  const files = ["README.md", "skills/a/SKILL.md", "skills/a/ref.md", "skills/b/SKILL.md", "skills/c/notes.md"];
  assert.deepEqual(discover(files, "src"), { skillsDir: "skills", skills: { a: "skills/a", b: "skills/b" } });
});

test("layouts are tried in order: skills, .claude/skills, top level, single skill", () => {
  assert.deepEqual(discover([".claude/skills/x/SKILL.md"], "s").skills, { x: ".claude/skills/x" });
  assert.deepEqual(discover(["x/SKILL.md", "y/SKILL.md"], "s"), { skillsDir: "", skills: { x: "x", y: "y" } });
  assert.deepEqual(discover(["SKILL.md", "ref.md"], "solo"), { skillsDir: ".", skills: { solo: "" } });
  assert.deepEqual(discover(["skills/a/SKILL.md", "b/SKILL.md"], "s").skills, { a: "skills/a" });
});

test("nothing found falls back to skills with no skills", () => {
  assert.deepEqual(discover([], "s"), { skillsDir: "skills", skills: {} });
  assert.deepEqual(discover(["README.md", "skills/a/deep/SKILL.md"], "s"), { skillsDir: "skills", skills: {} });
});

test("an explicit skills dir is used as given, trailing slashes ignored", () => {
  assert.deepEqual(discover(["pkg/sk/a/SKILL.md", "skills/b/SKILL.md"], "s", "pkg/sk/").skills, { a: "pkg/sk/a" });
  assert.deepEqual(skillsIn(["x/SKILL.md"], "nowhere", "s"), {});
});

test("names that are not safe folder names are skipped", () => {
  assert.deepEqual(discover(["skills/.hidden/SKILL.md", "skills/-x/SKILL.md", "skills/ok/SKILL.md"], "s").skills, {
    ok: "skills/ok",
  });
  assert.deepEqual(discover(["SKILL.md"], "../bad").skills, {});
});

test("SKILL.md must be the exact file name", () => {
  assert.deepEqual(discover(["skills/a/skill.md", "skills/b/SKILL.md.bak"], "s").skills, {});
});
