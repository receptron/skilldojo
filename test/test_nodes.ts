import assert from "node:assert/strict";
import { test } from "node:test";
import { clashesOf, withAncestors, type OutputNode } from "../src/core/nodes.ts";

const file = (path: string, identity: string): OutputNode[] => withAncestors({ path, kind: "file", identity });
const folder = (path: string, identity: string): OutputNode[] => withAncestors({ path, kind: "folder", identity });
const skill = (name: string, identity: string): OutputNode[] =>
  withAncestors({ path: `skills/${name}`, kind: "skill", identity });

test("permitted: one folder from several entries and skills", () => {
  assert.deepEqual(
    clashesOf([...folder("docs", "a/docs/"), ...file("docs/x.md", "b/docs/x.md"), ...folder("docs", "c/docs/")]),
    [],
  );
  assert.deepEqual(clashesOf([...skill("x", "a/x"), ...skill("y", "b/y")]), []);
});

test("permitted: one file from the same source path, however many entries name it", () => {
  assert.deepEqual(clashesOf([...file("docs/x.md", "a/docs/x.md"), ...file("docs/x.md", "a/docs/x.md")]), []);
});

test("two different files on one path conflict, also across case and Unicode forms", () => {
  assert.deepEqual(clashesOf([...file("docs/x.md", "a/docs/x.md"), ...file("docs/x.md", "b/docs/x.md")]), [
    { path: "docs/x.md", kind: "files", from: ["a/docs/x.md", "b/docs/x.md"] },
  ]);
  assert.equal(clashesOf([...file("Docs/X.md", "a/Docs/X.md"), ...file("docs/x.md", "b/docs/x.md")]).length, 1);
  assert.equal(clashesOf([...file("café", "a/1"), ...file("café", "b/2")]).length, 1);
});

test("a file and a folder on one path conflict: next to a file below it, or an empty folder entry", () => {
  assert.equal(clashesOf([...file("docs", "a/docs"), ...file("docs/guide.md", "b/docs/guide.md")]).length, 1);
  assert.equal(clashesOf([...file("docs", "a/docs"), ...folder("docs", "b/docs/")]).length, 1);
  assert.equal(clashesOf([...file("docs", "a/docs"), ...file("docs/guide.md", "a/docs/guide.md")]).length, 1);
});

test("two skills on one folder are a skill collision, also differing only in case", () => {
  assert.deepEqual(clashesOf([...skill("review", "a/review"), ...skill("Review", "b/Review")]), [
    { path: "skills/review", kind: "skills", from: ["a/review", "b/Review"] },
  ]);
});
