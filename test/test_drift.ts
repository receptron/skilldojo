import assert from "node:assert/strict";
import { test } from "node:test";
import { driftOf, type DriftInput } from "../src/core/drift.ts";
import type { EntryFacts } from "../src/core/facts.ts";
import { skillMentions } from "../src/core/mentions.ts";
import { suggestManifest } from "../src/core/suggest.ts";

const SIBLINGS = ["mortal", "godmode", "review", "ui"];

test("a mention is /<sibling> on its own, not part of a path", () => {
  const text = [
    "Run /godmode first.",
    "then (/review) or `/ui`",
    "/mortal at line start",
    "not /usr/bin, not a/godmode, not /godmode/x, not ${CLAUDE_PLUGIN_ROOT}/review",
    "not /unknown, not /godmode-x",
  ].join("\n");
  assert.deepEqual(skillMentions(text, SIBLINGS, "mortal"), ["godmode", "review", "ui"]);
  ["/godmode/x", "a/godmode", "/godmodes", "${CLAUDE_PLUGIN_ROOT}/godmode", "x/godmode."].forEach((alone) =>
    assert.deepEqual(skillMentions(alone, SIBLINGS, "mortal"), [], alone),
  );
  assert.deepEqual(skillMentions("end with /godmode.", SIBLINGS, "mortal"), ["godmode"]);
});

const input = (overrides: Partial<DriftInput>): DriftInput => ({
  skill: "mortal",
  text: "",
  manifestText: null,
  siblings: SIBLINGS,
  facts: new Map(),
  ...overrides,
});
const deps = (manifest: object) => JSON.stringify({ version: 1, ...manifest });
const present: EntryFacts = { present: true, files: [] };
const absent: EntryFacts = { present: false };

test("no manifest and no references is clean; references without a manifest are drift", () => {
  assert.deepEqual(driftOf(input({})), { errors: [], suggestions: [] });
  assert.deepEqual(driftOf(input({ text: "${CLAUDE_PLUGIN_ROOT}/docs/a.md" })).errors, [
    "${CLAUDE_PLUGIN_ROOT}/docs/a.md is not covered by a skill-deps.json",
  ]);
});

test("every kind of drift is an error", () => {
  const drift = driftOf(
    input({
      text: "${CLAUDE_PLUGIN_ROOT}/docs/a.md ${CLAUDE_PLUGIN_ROOT}/docs/new.md ${CLAUDE_PLUGIN_ROOT}/skills/godmode/SKILL.md",
      manifestText: deps({
        files: [{ path: "docs/a.md" }, { path: "gone.md" }],
        skills: [{ name: "godmode" }, { name: "ghost" }],
        mentions: ["also-gone.md"],
      }),
      facts: new Map<string, EntryFacts>([
        ["docs/a.md", present],
        ["gone.md", absent],
      ]),
    }),
  );
  assert.deepEqual(drift.errors, [
    "${CLAUDE_PLUGIN_ROOT}/docs/new.md is not covered by skill-deps.json",
    "files entry gone.md does not exist in the source",
    "mentions entry also-gone.md does not exist in the source",
    "skills entry ghost names no skill in the source",
  ]);
});

test("a malformed manifest is the only error reported", () => {
  const drift = driftOf(input({ text: "${CLAUDE_PLUGIN_ROOT}/x", manifestText: deps({ files: [{ path: "../x" }] }) }));
  assert.equal(drift.errors.length, 1);
  assert.match(drift.errors[0] ?? "", /^skill-deps\.json: .*\.\. segment/);
});

test("mentions of siblings no skills entry names are suggestions, never errors", () => {
  const drift = driftOf(
    input({ text: "see /godmode and /review", manifestText: deps({ skills: [{ name: "godmode", required: false }] }) }),
  );
  assert.deepEqual(drift, { errors: [], suggestions: ["/review is mentioned, but no skills entry names it"] });
});

test("suggest: references into files and skills, mentions as optional skills, bad paths left out", () => {
  const text = [
    "${CLAUDE_PLUGIN_ROOT}/docs/a.md ${CLAUDE_PLUGIN_ROOT}/tools/eb/",
    "${CLAUDE_PLUGIN_ROOT}/skills/godmode/SKILL.md, then /godmode and /review",
    "${CLAUDE_PLUGIN_ROOT}/../outside ${CLAUDE_PLUGIN_ROOT}/skills/../x ${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json",
  ].join("\n");
  const { manifest, leftOut } = suggestManifest(text, SIBLINGS, "mortal");
  assert.deepEqual(manifest, {
    version: 1,
    files: [{ path: "docs/a.md" }, { path: "tools/eb/" }],
    skills: [{ name: "godmode" }, { name: "review", required: false }],
  });
  assert.equal(leftOut.length, 3);
  assert.match(leftOut.join("\n"), /\.\.\/outside has a \. or \.\. segment/);
  assert.match(leftOut.join("\n"), /"\.\." is not a skill name/);
  assert.match(leftOut.join("\n"), /is reserved/);
});

test("what suggest writes passes the check, for the references it kept", () => {
  const text = "${CLAUDE_PLUGIN_ROOT}/docs/a.md ${CLAUDE_PLUGIN_ROOT}/skills/godmode/x and /review";
  const { manifest } = suggestManifest(text, SIBLINGS, "mortal");
  const drift = driftOf(
    input({ text, manifestText: JSON.stringify(manifest), facts: new Map([["docs/a.md", present]]) }),
  );
  assert.deepEqual(drift, { errors: [], suggestions: [] });
});

test("an empty suggestion is just the version", () => {
  assert.deepEqual(suggestManifest("nothing here", SIBLINGS, "mortal"), { manifest: { version: 1 }, leftOut: [] });
});
