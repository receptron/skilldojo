import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInstalled, type InstalledPlugin } from "../src/core/installed.ts";
import { elsewhereLines, sharedNames, type Elsewhere } from "../src/core/loaded.ts";

const plugin = (id: string, enabled = true): InstalledPlugin => ({
  id,
  enabled,
  scope: "user",
  installPath: `/cache/${id}`,
});
const builtIn = (id: string): InstalledPlugin => ({ id, enabled: true, scope: "user" });

test("claude plugin list output is read, unknown fields kept out, scope defaulted", () => {
  const text = JSON.stringify([
    { id: "tne@tne-plugins", enabled: true, scope: "user", installPath: "/c/tne", version: "1", mcpServers: {} },
    { id: "cc-plugin-easel@builtin", enabled: false, displayName: "Easel" },
  ]);
  assert.deepEqual(parseInstalled(text), {
    ok: true,
    value: [
      { id: "tne@tne-plugins", enabled: true, scope: "user", installPath: "/c/tne" },
      { id: "cc-plugin-easel@builtin", enabled: false, scope: "user" },
    ],
  });
});

test("output that is not the expected list is refused with a reason", () => {
  const refused = (text: string, reason: RegExp) => {
    const parsed = parseInstalled(text);
    assert.equal(parsed.ok, false, text);
    if (!parsed.ok) assert.match(parsed.error, reason);
  };
  refused("Not logged in", /did not print JSON/);
  refused("{}", /claude plugin list --json/);
  refused('[{"id":"x"}]', /enabled/);
  refused('[{"enabled":true}]', /id/);
});

const elsewhere = (overrides: Partial<Elsewhere>): Elsewhere => ({
  skillsRoot: "/c/skills",
  installed: [],
  standalone: [],
  skillsDirPlugins: [],
  ...overrides,
});
const written = [{ to: "ui-review", source: "centaur", skill: "ui-review" }];

test("a name shared with an enabled plugin, a skills-dir plugin or a standalone folder is reported", () => {
  const seen = elsewhere({
    installed: [{ plugin: plugin("centaur@m"), skills: ["UI-Review", "other"] }],
    skillsDirPlugins: [{ name: "theirs", skills: ["ui-review"] }],
    standalone: [{ name: "ui-review", origin: { kind: "folder" } }],
  });
  assert.deepEqual(sharedNames(written, seen), [
    'ui-review is also loaded from plugin centaur@m; "claude plugin disable centaur@m" or "skllz off centaur/ui-review" leaves one',
    'ui-review is also loaded from plugin theirs@skills-dir; removing /c/skills/theirs or "skllz off centaur/ui-review" leaves one',
    'ui-review is also loaded from the standalone skill /c/skills/ui-review; removing that folder or "skllz off centaur/ui-review" leaves one',
  ]);
});

test("disabled plugins do not load, so they share nothing; Unicode forms compare equal", () => {
  assert.deepEqual(
    sharedNames(written, elsewhere({ installed: [{ plugin: plugin("c@m", false), skills: ["ui-review"] }] })),
    [],
  );
  const cafe = [{ to: "café", source: "a", skill: "café" }];
  assert.equal(sharedNames(cafe, elsewhere({ standalone: [{ name: "café", origin: { kind: "folder" } }] })).length, 1);
  assert.deepEqual(sharedNames([], elsewhere({ standalone: [{ name: "x", origin: { kind: "folder" } }] })), []);
  assert.deepEqual(sharedNames(written, elsewhere({ installed: [{ plugin: builtIn("b@builtin"), skills: [] }] })), []);
});

test("the view lists marketplace plugins with skill counts and built-ins apart", () => {
  const seen = elsewhere({
    installed: [
      { plugin: plugin("tne@tne-plugins"), skills: ["a", "b"] },
      { plugin: plugin("off@m", false), skills: [] },
      { plugin: builtIn("cc-plugin-easel@builtin"), skills: [] },
    ],
    skillsDirPlugins: [{ name: "theirs", skills: ["x"] }],
    standalone: [
      { name: "a", origin: { kind: "folder" } },
      { name: "b", origin: { kind: "link", target: "/x/b" } },
    ],
  });
  assert.deepEqual(elsewhereLines(seen), [
    "installed plugins:",
    "  [x] tne@tne-plugins  user, 2 skill(s)",
    "  [ ] off@m  user, 0 skill(s)",
    "built-in plugins:",
    "  [x] cc-plugin-easel@builtin",
    "other plugin in /c/skills: theirs (1 skill(s))",
    "standalone skills in /c/skills: 2 (1 linked)",
  ]);
  assert.deepEqual(elsewhereLines(elsewhere({})), []);
});
