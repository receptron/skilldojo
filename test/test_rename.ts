import assert from "node:assert/strict";
import { test } from "node:test";
import type { Config } from "../src/core/config.ts";
import { rename } from "../src/core/rename.ts";
import { configWith, source } from "./helpers.ts";

const sample = (): Config =>
  configWith({
    a: source({
      skills: { x: { enabled: true }, y: { enabled: false }, gone: { enabled: true } },
      lastScan: { x: "1", y: "2", z: "3" },
    }),
    b: source({ skills: { x: { enabled: true, as: "bx" }, w: { enabled: false } }, lastScan: { x: "4", w: "5" } }),
    c: source({ enabled: false, skills: { v: { enabled: true } }, lastScan: { v: "6" } }),
  });

const renamed = (config: Config, sourceName: string, skill: string, as: string | null) => {
  const result = rename(config, { source: sourceName, skill }, as);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.value;
};

const refused = (config: Config, sourceName: string, skill: string | undefined, as: string | null): string => {
  const result = rename(config, skill === undefined ? { source: sourceName } : { source: sourceName, skill }, as);
  assert.ok(!result.ok);
  return result.error;
};

test("a new name is recorded and whether the skill is on stays as it was", () => {
  const config = sample();
  assert.deepEqual(renamed(config, "a", "x", "ax").config.sources.a?.skills.x, { enabled: true, as: "ax" });
  assert.deepEqual(renamed(config, "a", "y", "ay").config.sources.a?.skills.y, { enabled: false, as: "ay" });
  assert.deepEqual(renamed(config, "a", "z", "az").config.sources.a?.skills.z, { enabled: false, as: "az" });
});

test("only the renamed skill changes", () => {
  const config = sample();
  const next = renamed(config, "a", "x", "ax").config;
  assert.deepEqual({ ...next, sources: { ...next.sources, a: config.sources.a } }, config);
  const { x: __changed, ...rest } = next.sources.a?.skills ?? {};
  assert.deepEqual(rest, { y: { enabled: false }, gone: { enabled: true } });
});

test("--reset, or the skill's own name, removes the other name", () => {
  const config = sample();
  [null, "x"].forEach((as) => {
    const result = renamed(config, "b", "x", as);
    assert.equal(result.as, null);
    assert.deepEqual(result.config.sources.b?.skills.x, { enabled: true });
  });
  assert.deepEqual(renamed(config, "a", "y", null).config.sources.a?.skills.y, { enabled: false });
});

test("a name another skill that is on is written under is refused, naming it", () => {
  const config = sample();
  assert.match(refused(config, "a", "y", "x"), /"x" is already the name of a\/x, which is on/);
  assert.match(refused(config, "a", "x", "bx"), /"bx" is already the name of b\/x, which is on/);
});

test("names are compared as apply compares folder names: case and Unicode form do not matter", () => {
  const config = sample();
  assert.match(refused(config, "a", "y", "X"), /"X" is already the name of a\/x, which is on/);
  assert.match(refused(config, "a", "y", "BX"), /b\/x, which is on/);
  assert.deepEqual(renamed(config, "a", "x", "W").sharedWithOff, ["b/w"]);
});

test("a name only skills that are off are written under is allowed, and they are named", () => {
  const config = sample();
  assert.deepEqual(renamed(config, "a", "x", "y").sharedWithOff, ["a/y"]);
  assert.deepEqual(renamed(config, "a", "x", "v").sharedWithOff, ["c/v"]);
  assert.deepEqual(renamed(config, "a", "x", "w").sharedWithOff, ["b/w"]);
  assert.deepEqual(renamed(config, "a", "x", "fresh").sharedWithOff, []);
});

test("a skill keeps its own name free: renaming it again, or to the old name of another, is not a clash", () => {
  const config = sample();
  assert.deepEqual(renamed(config, "b", "x", "bx").sharedWithOff, []);
  const moved = configWith({
    d: source({ skills: { p: { enabled: true, as: "q" }, r: { enabled: true } }, lastScan: { p: "1", r: "2" } }),
  });
  assert.deepEqual(renamed(moved, "d", "r", "p").sharedWithOff, []);
  assert.match(refused(config, "b", "w", "bx"), /b\/x, which is on/);
});

test("a skill no longer in the last scan is not written, so its name is free", () => {
  assert.deepEqual(renamed(sample(), "a", "x", "gone").sharedWithOff, []);
});

test("unknown sources and skills, a missing skill and a bad name are refused", () => {
  const config = sample();
  assert.match(refused(config, "nope", "x", "n"), /no source named "nope" \(known: a, b, c\)/);
  assert.match(refused(config, "a", "nope", "n"), /source "a" has no skill "nope"/);
  assert.match(refused(config, "a", undefined, "n"), /expected <source>\/<skill>, got "a"/);
  ["", "-x", "a/b", "a b", "."].forEach((bad) =>
    assert.match(refused(config, "a", "x", bad), /not a valid skill name/),
  );
});

test("a skill known only from its setting can be renamed", () => {
  assert.deepEqual(renamed(sample(), "a", "gone", "g").config.sources.a?.skills.gone, { enabled: true, as: "g" });
});
