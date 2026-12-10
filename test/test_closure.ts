import assert from "node:assert/strict";
import { test } from "node:test";
import { offWarnings, resolveClosure } from "../src/core/closure.ts";
import type { ScannedSkill } from "../src/core/scanned.ts";
import { configWith, source } from "./helpers.ts";

const skill = (name: string, manifest?: object, src = "a"): ScannedSkill => ({
  source: src,
  skill: name,
  dir: `skills/${name}`,
  hash: `h-${name}`,
  text: "",
  pluginRoot: "",
  manifestText: manifest === undefined ? null : JSON.stringify({ version: 1, ...manifest }),
});

const on = (...names: string[]) => Object.fromEntries(names.map((name) => [name, { enabled: true }]));

const pulled = (closure: ReturnType<typeof resolveClosure>) =>
  Object.fromEntries(closure.selected.map((item) => [item.scanned.skill, item.pulledBy]));

test("a required skill that is off is pulled in, transitively", () => {
  const config = configWith({ a: source({ skills: on("top") }) });
  const closure = resolveClosure(config, [
    skill("top", { skills: [{ name: "mid" }] }),
    skill("mid", { skills: [{ name: "leaf" }] }),
    skill("leaf"),
    skill("unrelated"),
  ]);
  assert.deepEqual(pulled(closure), { top: [], mid: ["a/top"], leaf: ["a/mid"] });
  assert.deepEqual([closure.errors, closure.warnings], [[], []]);
});

test("a diamond records every skill that needs the shared one", () => {
  const config = configWith({ a: source({ skills: on("x", "y") }) });
  const closure = resolveClosure(config, [
    skill("x", { skills: [{ name: "shared" }] }),
    skill("y", { skills: [{ name: "shared" }] }),
    skill("shared"),
  ]);
  assert.deepEqual(pulled(closure).shared, ["a/x", "a/y"]);
});

test("a cycle ends where a skill is already in the plan", () => {
  const config = configWith({ a: source({ skills: on("x") }) });
  const closure = resolveClosure(config, [
    skill("x", { skills: [{ name: "y" }] }),
    skill("y", { skills: [{ name: "x" }, { name: "y" }] }),
  ]);
  assert.deepEqual(pulled(closure), { x: [], y: ["a/x"] });
});

test("a skill that is on stays on its own, not pulled in", () => {
  const config = configWith({ a: source({ skills: on("x", "y") }) });
  assert.deepEqual(pulled(resolveClosure(config, [skill("x", { skills: [{ name: "y" }] }), skill("y")])), {
    x: [],
    y: [],
  });
});

test("an absent required skill is an error, an absent or off optional one a warning", () => {
  const config = configWith({ a: source({ skills: on("x") }) });
  const closure = resolveClosure(config, [
    skill("x", {
      skills: [{ name: "gone" }, { name: "maybe", required: false }, { name: "off", required: false }],
    }),
    skill("off"),
  ]);
  assert.deepEqual(closure.errors, ["a/x needs skill gone, which is not in source a"]);
  assert.deepEqual(closure.warnings, ["a/x can use skill maybe, which is not in source a"]);
  assert.deepEqual(offWarnings(closure.off, []), ["a/x can use a/off, which is off"]);
  assert.deepEqual(Object.keys(pulled(closure)), ["x"]);
});

test("skills of another source are never pulled in", () => {
  const config = configWith({ a: source({ skills: on("x") }), b: source() });
  const closure = resolveClosure(config, [skill("x", { skills: [{ name: "y" }] }), skill("y", undefined, "b")]);
  assert.deepEqual(closure.errors, ["a/x needs skill y, which is not in source a"]);
});

test("a malformed shipped manifest is an error for a skill in the plan, and ignored otherwise", () => {
  const broken: ScannedSkill = { ...skill("x"), manifestText: "{ not json" };
  const config = configWith({ a: source({ skills: on("x") }) });
  assert.match(resolveClosure(config, [broken]).errors[0] ?? "", /^a\/x: skill-deps\.json: not valid JSON/);
  assert.deepEqual(resolveClosure(configWith({ a: source() }), [broken]).errors, []);
});

test("the configuration entry replaces the shipped manifest", () => {
  const config = configWith({
    a: source({
      skills: on("x"),
      dependencies: { x: { version: 1, files: [], skills: [], plugins: [], commands: [], mentions: [] } },
    }),
  });
  const closure = resolveClosure(config, [skill("x", { skills: [{ name: "y" }] }), skill("y")]);
  assert.deepEqual(pulled(closure), { x: [] });
});

test("the configuration is never changed", () => {
  const config = configWith({ a: source({ skills: on("x") }) });
  const before = JSON.stringify(config);
  resolveClosure(config, [skill("x", { skills: [{ name: "y" }] }), skill("y")]);
  assert.equal(JSON.stringify(config), before);
});

test("an off reference is reported unless a written name provides it, compared without case", () => {
  const reference = { from: "a/x", key: "a/y", name: "y" };
  const off = [reference];
  assert.deepEqual(offWarnings(off, []), ["a/x can use a/y, which is off"]);
  assert.deepEqual(offWarnings(off, ["z", "b-y"]), ["a/x can use a/y, which is off"]);
  assert.deepEqual(offWarnings(off, ["y"]), []);
  assert.deepEqual(offWarnings(off, ["Y"]), []);
  assert.deepEqual(offWarnings([{ ...reference, name: "Y" }], ["y"]), []);
});
