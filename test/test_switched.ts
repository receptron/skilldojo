import assert from "node:assert/strict";
import { test } from "node:test";
import type { InstalledPlugin } from "../src/core/installed.ts";
import { switchPlugin } from "../src/io/claude.ts";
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
      { kind: "skip", id: "off@m", scope: "project", reason: "already off" },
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
    { kind: "forget", id: "on@m", scope: "user", reason: "already on" },
  ]);
});

test("a plugin installed in several scopes is switched in each of them", () => {
  const three = [
    installed("two@m", true, "user"),
    installed("two@m", false, "project"),
    installed("two@m", true, "local"),
  ];
  assert.deepEqual(switchSteps(["two@m"], three, "disable").steps, [
    { kind: "disable", id: "two@m", scope: "user" },
    { kind: "skip", id: "two@m", scope: "project", reason: "already off" },
    { kind: "disable", id: "two@m", scope: "local" },
  ]);
  assert.deepEqual(switchSteps(["two@m"], [...three, installed("two@m", true, "managed")], "disable"), {
    steps: [],
    errors: ['two@m has scope "managed", which skllz does not switch'],
  });
  const record: Switched = {
    version: 1,
    plugins: [
      { id: "two@m", scope: "user" },
      { id: "two@m", scope: "local" },
    ],
  };
  const now = [installed("two@m", false, "user"), installed("two@m", true, "local")];
  assert.deepEqual(restoreSteps(record, now).steps, [
    { kind: "enable", id: "two@m", scope: "user" },
    { kind: "forget", id: "two@m", scope: "local", reason: "already on" },
  ]);
});

test("restore: still off in the recorded scope is switched on; already on or gone is dropped", () => {
  assert.deepEqual(restoreSteps(recorded("off@m", "on@m", "gone@m"), [...listed, installed("off@m", false)]).steps, [
    { kind: "enable", id: "off@m", scope: "user" },
    { kind: "forget", id: "on@m", scope: "user", reason: "already on" },
    { kind: "forget", id: "gone@m", scope: "user", reason: "no longer installed in scope user" },
  ]);
  assert.deepEqual(restoreSteps(emptySwitched(), listed), { steps: [], errors: [] });
  assert.deepEqual(restoreSteps(recorded("odd@m"), [installed("odd@m", false, "managed")]).steps, [
    { kind: "forget", id: "odd@m", scope: "user", reason: "no longer installed in scope user" },
  ]);
});

test("the record follows each step, per id and scope", () => {
  const off = recordAfter(emptySwitched(), { kind: "disable", id: "a@m", scope: "local" });
  assert.deepEqual(off, { version: 1, plugins: [{ id: "a@m", scope: "local" }] });
  assert.deepEqual(recordAfter(off, { kind: "disable", id: "a@m", scope: "local" }), off);
  assert.deepEqual(recordAfter(off, { kind: "skip", id: "a@m", scope: "local", reason: "already off" }), off);
  assert.deepEqual(recordAfter(off, { kind: "enable", id: "a@m", scope: "local" }), emptySwitched());
  assert.deepEqual(recordAfter(off, { kind: "enable", id: "a@m", scope: "user" }), off);
  assert.deepEqual(
    recordAfter(off, { kind: "forget", id: "a@m", scope: "local", reason: "already on" }),
    emptySwitched(),
  );
  assert.deepEqual(recordAfter(off, { kind: "forget", id: "b@m", scope: "local", reason: "already on" }), off);
  assert.deepEqual(recordAfter(off, { kind: "disable", id: "a@m", scope: "user" }).plugins, [
    { id: "a@m", scope: "local" },
    { id: "a@m", scope: "user" },
  ]);
});

test("the record file: strict, ids and scopes checked", () => {
  assert.equal(parseSwitched(recorded("a@m")).ok, true);
  assert.equal(
    parseSwitched({
      version: 1,
      plugins: [
        { id: "a@m", scope: "user" },
        { id: "a@m", scope: "local" },
      ],
    }).ok,
    true,
  );
  [
    null,
    [],
    { version: 2, plugins: [] },
    { version: 1 },
    { version: 1, plugins: [{ id: "a b", scope: "user" }] },
    { version: 1, plugins: [{ id: "a@m", scope: "managed" }] },
    { version: 1, plugins: [{ id: "a@m", scope: "user", extra: 1 }] },
    { version: 1, plugins: [], extra: 1 },
    {
      version: 1,
      plugins: [
        { id: "a@m", scope: "user" },
        { id: "a@m", scope: "user" },
      ],
    },
  ].forEach((value) => assert.equal(parseSwitched(value).ok, false, JSON.stringify(value)));
});

test("the switch itself refuses an id or scope a shell could read, before running anything", async () => {
  const nowhere = { env: { PATH: "/nonexistent" } };
  const cases = [
    { kind: "disable" as const, id: "a@m&calc", scope: "user" },
    { kind: "enable" as const, id: "a@m", scope: "user;calc" },
    { kind: "enable" as const, id: "a@m", scope: "managed" },
  ];
  const results = await Promise.all(cases.map((change) => switchPlugin(change, nowhere)));
  results.forEach((result) => assert.deepEqual(result.ok ? null : result.error.startsWith("refusing to run"), true));
});
