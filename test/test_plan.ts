import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntryFacts, Facts } from "../src/core/facts.ts";
import { appliedRecord, appliedSchema, outputState } from "../src/core/output.ts";
import { manifestSchema } from "../src/core/manifest.ts";
import { buildPlan } from "../src/core/plan.ts";
import type { Layout } from "../src/core/layout.ts";
import { PLUGIN_ROOT_PREFIX, references } from "../src/core/references.ts";
import type { ScannedSkill } from "../src/core/scanned.ts";
import { configWith, source } from "./helpers.ts";

const scanned = (src: string, skill: string, text = ""): ScannedSkill => ({
  source: src,
  skill,
  dir: `skills/${skill}`,
  hash: `h-${skill}`,
  text,
  pluginRoot: "",
  manifestText: null,
});

test("only enabled skills of enabled sources are copied, under their output names", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true, as: "ax" }, y: { enabled: false } } }),
    b: source({ enabled: false, skills: { z: { enabled: true } } }),
  });
  const plan = buildPlan(config, [scanned("a", "x"), scanned("a", "y"), scanned("b", "z")]);
  assert.deepEqual(plan.copies, [
    { source: "a", skill: "x", dir: "skills/x", hash: "h-x", to: "ax", pulledBy: [], via: "link" },
  ]);
  assert.deepEqual(plan.collisions, []);
});

test("two skills with one output name are both renamed <source>-<skill>", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true } } }),
    b: source({ skills: { X: { enabled: true } } }),
  });
  const plan = buildPlan(config, [scanned("a", "x"), scanned("b", "X")]);
  assert.deepEqual(plan.collisions, []);
  assert.deepEqual(
    plan.copies.map((copy) => copy.to),
    ["a-x", "b-X"],
  );
  assert.deepEqual(plan.renamed, [
    { key: "a/x", from: "x", to: "a-x" },
    { key: "b/X", from: "X", to: "b-X" },
  ]);
});

test("names given with rename are kept; a clash between two of them still stops", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true, as: "same" } } }),
    b: source({ skills: { y: { enabled: true, as: "same" } } }),
    c: source({ skills: { same: { enabled: true } } }),
  });
  const plan = buildPlan(config, [scanned("a", "x"), scanned("b", "y"), scanned("c", "same")]);
  assert.deepEqual(plan.renamed, [{ key: "c/same", from: "same", to: "c-same" }]);
  assert.deepEqual(plan.collisions, [{ to: "same", from: ["a/x", "b/y"] }]);
});

test("a linked skill whose name is already in the skills folder is renamed; a plugin skill is not", () => {
  const config = configWith({ a: source({ skills: { mine: { enabled: true }, deep: { enabled: true } } }) });
  const taken = new Set(["mine", "deep"]);
  const facts: Facts = { entries: new Map(), commands: new Set(), taken };
  const plan = buildPlan(config, [scanned("a", "mine"), scanned("a", "deep", "${CLAUDE_PLUGIN_ROOT}/x.md")], facts);
  assert.deepEqual(
    plan.copies.map((copy) => [copy.to, copy.via]),
    [
      ["a-mine", "link"],
      ["deep", "plugin"],
    ],
  );
});

test("the plugin layout puts every skill in the plugin", () => {
  const base = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const layout: Layout = "plugin";
  const config = { ...base, plugin: { ...base.plugin, layout } };
  assert.deepEqual(
    buildPlan(config, [scanned("a", "x")]).copies.map((copy) => copy.via),
    ["plugin"],
  );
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
  assert.deepEqual(references(text), ["docs/b.md", "scripts/a.mjs"]);
  assert.deepEqual(references("nothing here"), []);
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  assert.deepEqual(buildPlan(config, [scanned("a", "x", text)]).references, [
    { to: "x", paths: references(text).map((path) => `${PLUGIN_ROOT_PREFIX}${path}`) },
  ]);
});

test("the output state follows the applied record", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const planned = buildPlan(config, [scanned("a", "x")]);
  const changed = { ...planned, copies: planned.copies.map((copy) => ({ ...copy, hash: "new" })) };
  const empty = { copies: [], files: [] };
  assert.equal(outputState(null, "p", planned), "not-applied");
  assert.equal(outputState(appliedRecord("p", planned), "p", planned), "current");
  assert.equal(outputState(appliedRecord("p", planned), "renamed", planned), "stale");
  assert.equal(outputState(appliedRecord("p", empty), "p", planned), "stale");
  assert.equal(outputState(appliedRecord("p", planned), "p", changed), "stale");
});

const withDeps = (src: string, skill: string, manifest: object, text = ""): ScannedSkill => ({
  ...scanned(src, skill, text),
  manifestText: JSON.stringify({ version: 1, ...manifest }),
});

const facts = (entries: Record<string, EntryFacts>, commands: string[] = []): Facts => ({
  entries: new Map(Object.entries(entries).map(([key, value]) => [key.replaceAll("|", "\0"), value])),
  commands: new Set(commands),
});

const present = (...paths: string[]): EntryFacts => ({
  present: true,
  files: paths.map((path) => ({ path, hash: `h:${path}` })),
});

test("declared files are copied at their path, once however many skills declare them", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true }, y: { enabled: true } } }) });
  const plan = buildPlan(
    config,
    [
      withDeps("a", "x", { files: [{ path: "docs/u.md" }, { path: "tools/t/" }] }),
      withDeps("a", "y", { files: [{ path: "docs/u.md" }] }),
    ],
    facts({ "a||docs/u.md": present("docs/u.md"), "a||tools/t/": present("tools/t/a.js", "tools/t/b/c.js") }),
  );
  assert.deepEqual(
    plan.files.map((file) => [file.to, file.from]),
    [
      ["docs/u.md", "docs/u.md"],
      ["tools/t/a.js", "tools/t/a.js"],
      ["tools/t/b/c.js", "tools/t/b/c.js"],
    ],
  );
  assert.deepEqual([plan.errors, plan.conflicts], [[], []]);
});

test("files are read under the plugin root and land at the same relative path", () => {
  const skill = { ...withDeps("m", "fd", { files: [{ path: "docs/a.md" }] }), pluginRoot: "plugins/fd" };
  const config = configWith({ m: source({ skills: { fd: { enabled: true } } }) });
  const plan = buildPlan(config, [skill], facts({ "m|plugins/fd|docs/a.md": present("docs/a.md") }));
  assert.deepEqual(plan.files, [
    {
      source: "m",
      from: "plugins/fd/docs/a.md",
      to: "docs/a.md",
      hash: "h:docs/a.md",
      entry: "docs/a.md",
      entryFrom: "plugins/fd/docs/a.md",
    },
  ]);
});

test("a missing required file is an error, a missing optional one a warning", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const plan = buildPlan(
    config,
    [withDeps("a", "x", { files: [{ path: "need.md" }, { path: "nice.md", required: false }] })],
    facts({ "a||need.md": { present: false } }),
  );
  assert.deepEqual(plan.errors, ["a/x needs need.md, which is missing in source a"]);
  assert.deepEqual(plan.warnings, ["a/x can use nice.md, which is missing in source a; skipped"]);
  assert.deepEqual(plan.files, []);
});

test("one path from two sources with different files is a conflict", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true } } }),
    b: source({ skills: { y: { enabled: true } } }),
  });
  const plan = buildPlan(
    config,
    [withDeps("a", "x", { files: [{ path: "docs/g.md" }] }), withDeps("b", "y", { files: [{ path: "Docs/G.md" }] })],
    facts({ "a||docs/g.md": present("docs/g.md"), "b||Docs/G.md": present("Docs/G.md") }),
  );
  assert.deepEqual(plan.conflicts, [{ to: "docs/g.md", from: ["a/docs/g.md", "b/Docs/G.md"] }]);
});

test("an empty folder entry is a folder in the plan, and conflicts with a file on its path", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true } } }),
    b: source({ skills: { y: { enabled: true } } }),
  });
  const emptyFolder = withDeps("a", "x", { files: [{ path: "docs/" }] });
  const alone = buildPlan(config, [emptyFolder], facts({ "a||docs/": { present: true, files: [] } }));
  assert.deepEqual([alone.folders, alone.conflicts], [[{ source: "a", from: "docs", to: "docs" }], []]);
  const plan = buildPlan(
    config,
    [emptyFolder, withDeps("b", "y", { files: [{ path: "Docs" }] })],
    facts({ "a||docs/": { present: true, files: [] }, "b||Docs": present("Docs") }),
  );
  assert.equal(plan.conflicts.length, 1);
});

test("names given with rename that differ only in case collide", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true, as: "review" } } }),
    b: source({ skills: { y: { enabled: true, as: "Review" } } }),
  });
  assert.deepEqual(buildPlan(config, [scanned("a", "x"), scanned("b", "y")]).collisions, [
    { to: "review", from: ["a/x", "b/y"] },
  ]);
});

test("plugins are not checked yet; commands are looked up", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const plan = buildPlan(
    config,
    [
      withDeps("a", "x", {
        plugins: [
          { name: "gate", source: "https://g/gate" },
          { name: "extra", source: "extra@market", required: false },
        ],
        commands: [{ name: "codex" }, { name: "gh" }, { name: "jq", required: false }],
      }),
    ],
    facts({}, ["gh"]),
  );
  assert.deepEqual(plan.warnings, [
    "a/x needs plugin gate (https://g/gate); not checked: skllz cannot read the installed plugins yet",
    "a/x needs command codex, which is not on the PATH",
  ]);
  assert.deepEqual(plan.notes, [
    "a/x needs plugin extra (extra@market); not checked: skllz cannot read the installed plugins yet",
    "a/x needs command jq, which is not on the PATH",
  ]);
});

test("a renamed skill named by a dependency or read by path is a warning", () => {
  const config = configWith({
    a: source({ skills: { x: { enabled: true }, y: { enabled: true, as: "yy" }, z: { enabled: true, as: "zz" } } }),
  });
  const plan = buildPlan(config, [
    withDeps("a", "x", { skills: [{ name: "y" }] }, "read ${CLAUDE_PLUGIN_ROOT}/skills/z/SKILL.md"),
    scanned("a", "y"),
    scanned("a", "z"),
  ]);
  assert.deepEqual(plan.warnings, [
    "a/x refers to a/y by name, but it is copied as yy",
    "a/x refers to a/z by name, but it is copied as zz",
  ]);
});

test("references covered by the manifest are not reported", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const text = "${CLAUDE_PLUGIN_ROOT}/docs/a.md ${CLAUDE_PLUGIN_ROOT}/docs/b.md ${CLAUDE_PLUGIN_ROOT}/more.md";
  const plan = buildPlan(
    config,
    [withDeps("a", "x", { files: [{ path: "docs/a.md" }], mentions: ["more.md"] }, text)],
    facts({ "a||docs/a.md": present("docs/a.md") }),
  );
  assert.deepEqual(plan.references, [{ to: "x", paths: ["${CLAUDE_PLUGIN_ROOT}/docs/b.md"] }]);
});

test("the applied record covers declared files and pulled-in skills", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const skills = [withDeps("a", "x", { files: [{ path: "d.md" }], skills: [{ name: "y" }] }), scanned("a", "y")];
  const planned = buildPlan(config, skills, facts({ "a||d.md": present("d.md") }));
  const record = appliedRecord("p", planned);
  const fileChanged = buildPlan(
    config,
    skills,
    facts({ "a||d.md": { present: true, files: [{ path: "d.md", hash: "new" }] } }),
  );
  const noLongerPulled = buildPlan(config, [scanned("a", "x"), scanned("a", "y")], facts({}));
  assert.equal(outputState(record, "p", planned), "current");
  assert.equal(outputState(record, "p", fileChanged), "stale");
  assert.equal(outputState(record, "p", noLongerPulled), "stale");
  const onByItself = configWith({ a: source({ skills: { x: { enabled: true }, y: { enabled: true } } }) });
  const samePulledFiles = buildPlan(onByItself, skills, facts({ "a||d.md": present("d.md") }));
  assert.deepEqual(
    samePulledFiles.copies.map((copy) => copy.hash),
    planned.copies.map((copy) => copy.hash),
  );
  assert.equal(outputState(record, "p", samePulledFiles), "stale");
});

test("a record written before dependencies existed still reads as current", () => {
  const config = configWith({ a: source({ skills: { x: { enabled: true } } }) });
  const planned = buildPlan(config, [scanned("a", "x")]);
  const old = appliedSchema.parse({
    version: 1,
    plugin: "p",
    copies: [{ to: "x", source: "a", skill: "x", hash: "h-x" }],
  });
  assert.equal(outputState(old, "p", planned), "current");
});

test("an off optional skill is not reported when a skill that is on is written under its name, and is once clashes rename it", () => {
  const refersToY = { x: manifestSchema.parse({ version: 1, skills: [{ name: "y", required: false }] }) };
  const a = source({ skills: { x: { enabled: true }, y: { enabled: false } }, dependencies: refersToY });
  const items = [scanned("a", "x"), scanned("a", "y"), scanned("b", "y"), scanned("c", "y")];
  const offWarning = "a/x can use a/y, which is off";
  const one = configWith({ a, b: source({ skills: { y: { enabled: true } } }) });
  assert.equal(buildPlan(one, items).warnings.includes(offWarning), false);
  const two = configWith({
    a,
    b: source({ skills: { y: { enabled: true } } }),
    c: source({ skills: { y: { enabled: true } } }),
  });
  assert.equal(buildPlan(two, items).warnings.includes(offWarning), true);
});
