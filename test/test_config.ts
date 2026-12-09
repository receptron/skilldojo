import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultConfig, parseConfig } from "../src/core/config.ts";

test("the default config parses as itself", () => {
  assert.deepEqual(parseConfig(defaultConfig()), { ok: true, value: defaultConfig() });
});

test("a source gets its defaults filled in", () => {
  const parsed = parseConfig({
    ...defaultConfig(),
    sources: { a: { kind: "path", location: "/x", skillsDir: "skills" } },
  });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.sources.a, {
    kind: "path",
    location: "/x",
    skillsDir: "skills",
    enabled: true,
    newSkills: "off",
    skills: {},
    lastScan: {},
  });
});

test("malformed configs are refused with the path of the problem", () => {
  const cases: [unknown, RegExp][] = [
    [null, /top level/],
    [[], /top level/],
    [{}, /version/],
    [{ ...defaultConfig(), version: 2 }, /version/],
    [{ ...defaultConfig(), plugin: { name: "../x", outDir: "/o" } }, /plugin\.name/],
    [{ ...defaultConfig(), plugin: { name: "ok", outDir: "" } }, /plugin\.outDir/],
    [{ ...defaultConfig(), sources: { "-bad": { kind: "git", location: "u", skillsDir: "s" } } }, /sources/],
    [{ ...defaultConfig(), sources: { a: { kind: "svn", location: "u", skillsDir: "s" } } }, /sources\.a\.kind/],
    [
      {
        ...defaultConfig(),
        sources: { a: { kind: "git", location: "u", skillsDir: "s", skills: { b: { enabled: true, as: "x/y" } } } },
      },
      /as/,
    ],
  ];
  cases.forEach(([value, pattern]) => {
    const parsed = parseConfig(value);
    assert.equal(parsed.ok, false, JSON.stringify(value));
    if (!parsed.ok) assert.match(parsed.error, pattern);
  });
});
