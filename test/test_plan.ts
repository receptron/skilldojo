import assert from "node:assert/strict";
import { test } from "node:test";
import { appliedRecord, outputState } from "../src/core/output.ts";
import { buildPlan, pluginRootReferences, type ScannedSkill } from "../src/core/plan.ts";
import { configWith, source } from "./helpers.ts";

const scanned = (src: string, skill: string, text = ""): ScannedSkill => ({
  source: src,
  skill,
  dir: `skills/${skill}`,
  hash: `h-${skill}`,
  text,
});

test("only enabled skills of enabled sources are copied, under their output names", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true, as: "ax" }, y: { enabled: false } } }),
    b: source({ enabled: false, skills: { z: { enabled: true } } }),
  });
  const plan = buildPlan(config, [scanned("a", "x"), scanned("a", "y"), scanned("b", "z")]);
  assert.deepEqual(plan.copies, [{ source: "a", skill: "x", dir: "skills/x", hash: "h-x", to: "ax" }]);
  assert.deepEqual(plan.collisions, []);
});

test("two skills with one output name are a collision", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true } } }),
    b: source({ skills: { x: { enabled: true } } }),
  });
  assert.deepEqual(buildPlan(config, [scanned("a", "x"), scanned("b", "x")]).collisions, [
    { to: "x", from: ["a/x", "b/x"] },
  ]);
});

test("a rename resolves the collision", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true } } }),
    b: source({ skills: { x: { enabled: true, as: "bx" } } }),
  });
  assert.deepEqual(buildPlan(config, [scanned("a", "x"), scanned("b", "x")]).collisions, []);
});

test("skills that are on but no longer scanned are reported missing", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true }, gone: { enabled: true }, off: { enabled: false } } }),
  });
  assert.deepEqual(buildPlan(config, [scanned("a", "x")]).missing, ["a/gone"]);
});

test("references to plugin files are reported per copied skill", () => {
  const text =
    'run `node ${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs` and see "${CLAUDE_PLUGIN_ROOT}/docs/b.md" or ${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs';
  assert.deepEqual(pluginRootReferences(text), [
    "${CLAUDE_PLUGIN_ROOT}/docs/b.md",
    "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs",
  ]);
  assert.deepEqual(pluginRootReferences("nothing here"), []);
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  assert.deepEqual(buildPlan(config, [scanned("a", "x", text)]).references, [
    { to: "x", paths: pluginRootReferences(text) },
  ]);
});

test("the output state follows the applied record", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const { copies } = buildPlan(config, [scanned("a", "x")]);
  const changed = copies.map((copy) => ({ ...copy, hash: "new" }));
  assert.equal(outputState(null, "p", copies), "not-applied");
  assert.equal(outputState(appliedRecord("p", copies), "p", copies), "current");
  assert.equal(outputState(appliedRecord("p", copies), "renamed", copies), "stale");
  assert.equal(outputState(appliedRecord("p", []), "p", copies), "stale");
  assert.equal(outputState(appliedRecord("p", copies), "p", changed), "stale");
});
