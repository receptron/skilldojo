import assert from "node:assert/strict";
import { test } from "node:test";
import { linkChanges, linkRecordSchema, renameClashes, type Link, type Via } from "../src/core/layout.ts";

const named = (source: string, skill: string, options: { to?: string; via?: Via; explicit?: boolean } = {}) => ({
  source,
  skill,
  to: options.to ?? skill,
  via: options.via ?? "link",
  explicit: options.explicit ?? false,
});
const names = (result: { named: { to: string }[] }): string[] => result.named.map((item) => item.to);

test("a fallback name already used by an explicit name moves on to the next free one", () => {
  const all = [named("a", "x"), named("b", "x"), named("c", "y", { to: "a-x", explicit: true })];
  assert.deepEqual(names(renameClashes(all, new Set())), ["a-x-2", "b-x", "a-x"]);
});

test("a fallback name taken in the folder is skipped for a link, not for a plugin skill", () => {
  const taken = new Set(["x", "a-x"]);
  assert.deepEqual(names(renameClashes([named("a", "x")], taken)), ["a-x-2"]);
  assert.deepEqual(names(renameClashes([named("a", "x", { via: "plugin" })], taken)), ["x"]);
});

test("fallback names are unique however many skills share one name", () => {
  const all = ["a", "b", "c", "d"].map((source) => named(source, "x"));
  const result = names(renameClashes([...all, named("e", "z", { to: "a-x", explicit: true })], new Set(["b-x"])));
  assert.equal(new Set(result.map((name) => name.toLowerCase())).size, result.length);
});

test("a link record accepts only plain folder names, each once", () => {
  const record = (...linkNames: string[]) => ({
    version: 1,
    links: linkNames.map((name) => ({ name, target: "/t", source: "s", skill: "k" })),
  });
  assert.equal(linkRecordSchema.safeParse(record("pdf", "a-x-2")).success, true);
  ["../outside", "/abs", "a/b", "a\\b", "..", ".hidden", ""].forEach((name) =>
    assert.equal(linkRecordSchema.safeParse(record(name)).success, false, name),
  );
  assert.equal(linkRecordSchema.safeParse(record("pdf", "PDF")).success, false);
});

test("a name that changes only in case is removed and made again", () => {
  const link = (name: string): Link => ({ name, target: "/t", source: "s", skill: "k" });
  const changes = linkChanges([link("Foo")], [link("foo")]);
  assert.deepEqual(changes, { remove: [link("foo")], create: [link("Foo")], keep: [] });
});
