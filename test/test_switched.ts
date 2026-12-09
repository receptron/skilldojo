import assert from "node:assert/strict";
import { test } from "node:test";
import type { InstalledPlugin } from "../src/core/installed.ts";
import {
  emptySwitched,
  isPluginId,
  parseSwitched,
  recordAfter,
  restoreSteps,
  switchSteps,
  type Switched,
} from "../src/core/switched.ts";

const installed = (id: string, enabled: boolean, scope = "user"): InstalledPlugin => ({
  id,
  enabled,
  scope,
  installPath: `/plugins/${id}`,
});

const listed = [installed("on@m", true), installed("off@m", false, "project"), installed("odd@m", true, "managed")];

const recorded = (...ids: string[]): Switched => ({ version: 1, plugins: ids.map((id) => ({ id, scope: "user" })) });

test("plugin ids: name@marketplace only, nothing a shell would read", () => {
  ["a@b", "centaur@my-market", "x.y_z@m-1"].forEach((id) => assert.equal(isPluginId(id), true, id));
  ["", "a", "@b", "a@", "a@b@c", "a b@c", "a@b;rm", "a@b&echo", "-a@b", "a@-b", '"a"@b', "a@b\n"].forEach((id) =>
    assert.equal(isPluginId(id), false, JSON.stringify(id)),
  );
});

test("off switches off what is on, leaves what is already off, refuses what it cannot", () => {
  assert.deepEqual(switchSteps(["on@m", "off@m", "on@m"], listed, "disable"), {
    steps: [
      { kind: "disable", id: "on@m", scope: "user" },
      { kind: "skip", id: "off@m", reason: "already off" },
    ],
    errors: [],
  });
  assert.deepEqual(switchSteps(["gone@m", "bad id", "odd@m"], listed, "disable").errors, [
    "gone@m is not installed",
    '"bad id" is not a plugin id (<name>@<marketplace>)',
    'odd@m has scope "managed", which skllz does not switch',
  ]);
  assert.deepEqual(switchSteps([], listed, "disable"), { steps: [], errors: [] });
});

test("on switches on what is off, in its own scope, and drops what is already on", () => {
  assert.deepEqual(switchSteps(["off@m", "on@m"], listed, "enable").steps, [
    { kind: "enable", id: "off@m", scope: "project" },
    { kind: "forget", id: "on@m", reason: "already on" },
  ]);
});

test("restore: still off is switched on; already on or gone is dropped", () => {
  assert.deepEqual(restoreSteps(recorded("off@m", "on@m", "gone@m"), listed).steps, [
    { kind: "enable", id: "off@m", scope: "project" },
    { kind: "forget", id: "on@m", reason: "already on" },
    { kind: "forget", id: "gone@m", reason: "no longer installed" },
  ]);
  assert.deepEqual(restoreSteps(emptySwitched(), listed), { steps: [], errors: [] });
  assert.deepEqual(restoreSteps(recorded("odd@m"), [installed("odd@m", false, "managed")]).steps, [
    { kind: "enable", id: "odd@m", scope: "user" },
  ]);
});

test("the record follows each step", () => {
  const off = recordAfter(emptySwitched(), { kind: "disable", id: "a@m", scope: "local" });
  assert.deepEqual(off, { version: 1, plugins: [{ id: "a@m", scope: "local" }] });
  assert.deepEqual(recordAfter(off, { kind: "disable", id: "a@m", scope: "user" }).plugins, [
    { id: "a@m", scope: "user" },
  ]);
  assert.deepEqual(recordAfter(off, { kind: "skip", id: "a@m", reason: "already off" }), off);
  assert.deepEqual(recordAfter(off, { kind: "enable", id: "a@m", scope: "local" }), emptySwitched());
  assert.deepEqual(recordAfter(off, { kind: "forget", id: "a@m", reason: "already on" }), emptySwitched());
  assert.deepEqual(recordAfter(off, { kind: "forget", id: "b@m", reason: "already on" }), off);
});

test("the record file: strict, ids and scopes checked", () => {
  assert.equal(parseSwitched(recorded("a@m")).ok, true);
  [
    null,
    [],
    { version: 2, plugins: [] },
    { version: 1 },
    { version: 1, plugins: [{ id: "a b", scope: "user" }] },
    { version: 1, plugins: [{ id: "a@m", scope: "managed" }] },
    { version: 1, plugins: [{ id: "a@m", scope: "user", extra: 1 }] },
    { version: 1, plugins: [], extra: 1 },
  ].forEach((value) => assert.equal(parseSwitched(value).ok, false, JSON.stringify(value)));
});
