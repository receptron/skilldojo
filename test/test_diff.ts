import assert from "node:assert/strict";
import { test } from "node:test";
import { diffScans, recordScan } from "../src/core/diff.ts";
import { source } from "./helpers.ts";

test("diff reports appeared, disappeared and changed, sorted", () => {
  assert.deepEqual(diffScans({ a: "1", b: "2", c: "3" }, { c: "3", b: "9", e: "5", d: "4" }), {
    appeared: ["d", "e"],
    disappeared: ["a"],
    changed: ["b"],
  });
});

test("diff of identical or empty scans is empty", () => {
  const empty = { appeared: [], disappeared: [], changed: [] };
  assert.deepEqual(diffScans({}, {}), empty);
  assert.deepEqual(diffScans({ a: "1" }, { a: "1" }), empty);
});

test("diff is not fooled by names on Object.prototype", () => {
  assert.deepEqual(diffScans({}, { constructor: "1", toString: "2" }).appeared, ["constructor", "toString"]);
});

test("recordScan adds appeared skills with the given switch and keeps existing choices", () => {
  const before = source({
    skills: { a: { enabled: false }, gone: { enabled: true } },
    lastScan: { a: "1", gone: "2" },
  });
  const off = recordScan(before, { a: "1", b: "3" }, false);
  assert.deepEqual(off.skills, { a: { enabled: false }, gone: { enabled: true }, b: { enabled: false } });
  assert.deepEqual(off.lastScan, { a: "1", b: "3" });
  assert.equal(recordScan(before, { a: "1", b: "3" }, true).skills.b?.enabled, true);
});

test("a skill that comes back keeps the choice made before it went away", () => {
  const before = source({ skills: { a: { enabled: false } }, lastScan: {} });
  assert.deepEqual(recordScan(before, { a: "1" }, true).skills.a, { enabled: false });
});
