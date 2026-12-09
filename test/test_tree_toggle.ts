import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTree } from "../src/core/render.ts";
import { parseTarget, toggle } from "../src/core/toggle.ts";
import { buildTree } from "../src/core/tree.ts";
import { configWith, source } from "./helpers.ts";

const sample = () =>
  configWith({
    b: source({ skills: { x: { enabled: true }, y: { enabled: false, as: "why" } }, lastScan: { x: "1", y: "2" } }),
    a: source({ skills: { z: { enabled: true } }, lastScan: { z: "3" } }),
  });

test("the tree is sorted and shows each source as on, off or partial", () => {
  const tree = buildTree(sample());
  assert.deepEqual(
    tree.map((s) => [s.name, s.state, s.enabledCount]),
    [
      ["a", "on", 1],
      ["b", "partial", 1],
    ],
  );
  assert.deepEqual(tree[1]?.skills, [
    { name: "x", enabled: true },
    { name: "y", enabled: false, as: "why" },
  ]);
});

test("a source switched off shows every skill off but keeps their choices", () => {
  const off = toggle(sample(), { source: "b" }, false);
  assert.ok(off.ok);
  assert.equal(buildTree(off.value)[1]?.state, "off");
  const back = toggle(off.value, { source: "b" }, true);
  assert.ok(back.ok);
  assert.equal(buildTree(back.value)[1]?.state, "partial");
});

test("a source with no skills is off; skills without a setting are off", () => {
  const tree = buildTree(configWith({ e: source(), n: source({ lastScan: { q: "1" } }) }));
  assert.deepEqual(
    tree.map((s) => s.state),
    ["off", "off"],
  );
});

test("switching one skill on in a source that is off switches on only that skill", () => {
  const off = toggle(sample(), { source: "b" }, false);
  assert.ok(off.ok);
  const on = toggle(off.value, { source: "b", skill: "y" }, true);
  assert.ok(on.ok);
  assert.equal(on.value.sources.b?.enabled, true);
  assert.deepEqual(on.value.sources.b?.skills, { x: { enabled: false }, y: { enabled: true, as: "why" } });
  assert.deepEqual(
    buildTree(on.value)[1]?.skills.map((skill) => skill.enabled),
    [false, true],
  );
});

test("every toggle changes the visible state of its target only", () => {
  const config = sample();
  const visible = (c: typeof config) =>
    buildTree(c).flatMap((s) => s.skills.map((k) => `${s.name}/${k.name}:${k.enabled}`));
  const targets = [
    { source: "a" },
    { source: "b" },
    { source: "a", skill: "z" },
    { source: "b", skill: "x" },
    { source: "b", skill: "y" },
  ];
  const states = [
    config,
    ...targets.flatMap((t) => [true, false].map((e) => toggle(config, t, e)).flatMap((r) => (r.ok ? [r.value] : []))),
  ];
  states.forEach((start) =>
    targets
      .filter((t) => t.skill !== undefined)
      .forEach((t) =>
        [true, false].forEach((enabled) => {
          const next = toggle(start, t, enabled);
          assert.ok(next.ok);
          const changed = visible(next.value).filter((line, i) => line !== visible(start)[i]);
          assert.ok(
            changed.every((line) => line.startsWith(`${t.source}/${t.skill}:`)),
            `${JSON.stringify(t)} ${enabled}: ${changed.join(" ")}`,
          );
        }),
      ),
  );
});

test("unknown sources and skills are refused", () => {
  const noSource = toggle(sample(), { source: "nope" }, true);
  assert.ok(!noSource.ok && /known: a, b/.test(noSource.error));
  const noSkill = toggle(sample(), { source: "a", skill: "nope" }, true);
  assert.ok(!noSkill.ok && /no skill "nope"/.test(noSkill.error));
  assert.equal(toggle(sample(), { source: "toString" }, true).ok, false);
});

test("targets parse as source or source/skill", () => {
  assert.deepEqual(parseTarget("a"), { ok: true, value: { source: "a" } });
  assert.deepEqual(parseTarget("a/b"), { ok: true, value: { source: "a", skill: "b" } });
  ["", "/b", "a/", "a/b/c"].forEach((text) => assert.equal(parseTarget(text).ok, false, text));
});

test("the rendered tree marks states and renames", () => {
  assert.deepEqual(renderTree(buildTree(sample())), [
    "[x] a  1/1 on  (git https://example.com/a.git)",
    "  [x] z",
    "[-] b  1/2 on  (git https://example.com/a.git)",
    "  [x] x",
    "  [ ] y -> why",
  ]);
  assert.match(renderTree([])[0] ?? "", /No sources yet/);
});

test("a skill pulled in but missing from the last recorded scan is listed with who needs it", () => {
  const tree = buildTree(
    configWith({ s: source({ skills: { top: { enabled: true } }, lastScan: { top: "1" } }) }),
    new Map([["s/dep", ["s/top"]]]),
  );
  assert.deepEqual(tree[0]?.skills, [
    { name: "dep", enabled: false, pulledBy: ["s/top"] },
    { name: "top", enabled: true },
  ]);
  assert.deepEqual(
    buildTree(
      configWith({ s: source() }),
      new Map([
        ["other/dep", ["other/top"]],
        ["s2/x", ["s2/y"]],
      ]),
    )[0]?.skills,
    [],
  );
});
