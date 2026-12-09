import assert from "node:assert/strict";
import { test } from "node:test";
import { importedSkills, joinDir, missingWanted, relativeDir } from "../src/core/imported.ts";
import {
  marketplaceManifestSchema,
  pluginOrigin,
  splitPluginId,
  type KnownMarketplaces,
} from "../src/core/import-plugin.ts";
import { lockOrigins, removalCommand, type SkillsLock } from "../src/core/import-skills.ts";
import { source } from "./helpers.ts";

const known: KnownMarketplaces = {
  official: { source: { source: "github", repo: "acme/market" } },
  local: { source: { source: "directory", path: "/home/me/market" } },
  hosted: { source: { source: "url", url: "https://example.com/m.json" } },
};

const manifest = (plugins: unknown[]) => marketplaceManifestSchema.parse({ plugins });

test("relative folders are normalized and may not leave their root", () => {
  assert.equal(relativeDir("./plugins/x/"), "plugins/x");
  assert.equal(relativeDir("a\\b"), "a/b");
  assert.equal(relativeDir("."), "");
  assert.equal(relativeDir(""), "");
  ["..", "../x", "/abs", "a/../../x"].forEach((bad) => assert.equal(relativeDir(bad), null, bad));
  assert.equal(joinDir("", "skills"), "skills");
  assert.equal(joinDir("plugins/x", ""), "plugins/x");
});

test("a plugin id splits at its last @", () => {
  assert.deepEqual(splitPluginId("a@m"), { ok: true, value: { plugin: "a", marketplace: "m" } });
  ["a", "@m", "a@", ""].forEach((bad) => assert.equal(splitPluginId(bad).ok, false, bad));
});

test("a plugin in its marketplace's repository has its skills under <path>/skills", () => {
  const result = pluginOrigin("x@official", known, manifest([{ name: "x", source: "./plugins/x" }]));
  assert.deepEqual(result, {
    ok: true,
    value: { name: "x", kind: "git", location: "https://github.com/acme/market.git", skillsDir: "plugins/x/skills" },
  });
});

test("a plugin in a local marketplace folder is a path source", () => {
  const result = pluginOrigin("x@local", known, manifest([{ name: "x", source: "./" }]));
  assert.deepEqual(result, {
    ok: true,
    value: { name: "x", kind: "path", location: "/home/me/market", skillsDir: "skills" },
  });
});

test("github, url and git-subdir plugin sources name their own repository", () => {
  const entries = [
    { name: "g", source: { source: "github", repo: "o/g", ref: "v1" } },
    { name: "u", source: { source: "url", url: "https://h/u.git" } },
    { name: "s", source: { source: "git-subdir", url: "https://h/s.git", path: "plugins/s", ref: "main" } },
  ];
  const origin = (id: string) => pluginOrigin(id, known, manifest(entries));
  assert.deepEqual(origin("g@official"), {
    ok: true,
    value: { name: "g", kind: "git", location: "https://github.com/o/g.git", ref: "v1", skillsDir: "skills" },
  });
  assert.deepEqual(origin("u@official"), {
    ok: true,
    value: { name: "u", kind: "git", location: "https://h/u.git", skillsDir: "skills" },
  });
  assert.deepEqual(origin("s@official"), {
    ok: true,
    value: { name: "s", kind: "git", location: "https://h/s.git", ref: "main", skillsDir: "plugins/s/skills" },
  });
});

test("a plugin that lists its skills turns on only those, from their shared folder", () => {
  const entry = { name: "docs", source: "./", skills: ["./skills/xlsx", "./skills/pptx"] };
  const result = pluginOrigin("docs@official", known, manifest([entry]));
  assert.deepEqual(result, {
    ok: true,
    value: {
      name: "docs",
      kind: "git",
      location: "https://github.com/acme/market.git",
      skillsDir: "skills",
      only: [{ name: "xlsx" }, { name: "pptx" }],
    },
  });
});

test("listed skills are found from the plugin's own folder, not the repository's top", () => {
  const entry = { name: "tools", source: "./plugins/tools", skills: ["./skills/one", "./skills/two"] };
  const result = pluginOrigin("tools@official", known, manifest([entry]));
  assert.equal(result.ok && result.value.skillsDir, "plugins/tools/skills");
});

test("a renamed lock entry is found by its folder and written under its installed name", () => {
  const planned = lockOrigins(
    lock({ "my-pdf": { source: "o/r", sourceType: "github", skillPath: "skills/pdf", skillName: "pdf" } }),
    {},
  );
  assert.deepEqual(planned.origins[0]?.only, [{ name: "pdf", as: "my-pdf" }]);
});

test("plugins that cannot be imported say why", () => {
  const entries = [
    { name: "npm", source: { source: "npm", package: "x" } },
    { name: "out", source: "../elsewhere" },
    { name: "split", source: "./", skills: ["./a/x", "./b/y"] },
    { name: "top", source: "./", skills: ["./"] },
    { name: "deep", source: { source: "git-subdir", url: "https://h/s.git", path: "../x" } },
    { name: "rel", source: "./p" },
  ];
  const reason = (id: string, market: KnownMarketplaces = known) => {
    const result = pluginOrigin(id, market, manifest(entries));
    assert.equal(result.ok, false, id);
    return result.ok ? "" : result.error;
  };
  assert.match(reason("npm@official"), /source type "npm"/);
  assert.match(reason("out@official"), /leaves the marketplace/);
  assert.match(reason("split@official"), /more than one folder/);
  assert.match(reason("top@official"), /outside the plugin/);
  assert.match(reason("deep@official"), /leaves the repository/);
  assert.match(reason("rel@hosted"), /not a git repository or a local folder/);
  assert.match(reason("gone@official"), /not listed/);
  assert.match(reason("x@nowhere"), /not in known_marketplaces/);
  assert.match(reason("Bad Name@official"), /cannot name a source/);
  assert.match(pluginOrigin("x@official", known, null).ok ? "" : "not listed", /not listed/);
});

const lock = (skills: SkillsLock["skills"]): SkillsLock => ({ skills });

test("lock entries from one repository folder become one source with only those skills on", () => {
  const planned = lockOrigins(
    lock({
      a: { source: "o/r", sourceType: "github", skillPath: "skills/a/SKILL.md" },
      b: { source: "o/r", sourceType: "github", skillPath: "skills/b-src", skillName: "b-src" },
      c: { source: "o/r", sourceType: "github", skillPath: "other/c/SKILL.md" },
    }),
    {},
  );
  assert.deepEqual(planned.skipped, []);
  assert.deepEqual(planned.origins, [
    {
      name: "r",
      kind: "git",
      location: "https://github.com/o/r.git",
      skillsDir: "skills",
      only: [{ name: "a" }, { name: "b-src", as: "b" }],
    },
    { name: "r-2", kind: "git", location: "https://github.com/o/r.git", skillsDir: "other", only: [{ name: "c" }] },
  ]);
});

test("a skill at the top of its repository is that repository's single skill", () => {
  const planned = lockOrigins(lock({ solo: { source: "o/solo", sourceType: "github", skillPath: "SKILL.md" } }), {});
  assert.deepEqual(planned.origins, [
    { name: "solo", kind: "git", location: "https://github.com/o/solo.git", skillsDir: ".", only: [{ name: "solo" }] },
  ]);
});

test("lock entries that cannot be imported, or are already a source, are reported", () => {
  const existing = { r: { ...source({ location: "https://github.com/o/r.git", skillsDir: "skills" }) } };
  const planned = lockOrigins(
    lock({
      npm: { source: "pkg", sourceType: "node_modules", skillPath: "x/SKILL.md" },
      nopath: { source: "o/r", sourceType: "github" },
      out: { source: "o/r", sourceType: "github", skillPath: "../x/SKILL.md" },
      have: { source: "o/r", sourceType: "github", skillPath: "skills/have/SKILL.md" },
      "Bad Name": { source: "o/q", sourceType: "github", skillPath: "skills/ok/SKILL.md" },
    }),
    existing,
  );
  assert.deepEqual(planned.origins, []);
  assert.equal(planned.skipped.length, 5);
  assert.match(planned.skipped.join("\n"), /source type "node_modules"/);
  assert.match(planned.skipped.join("\n"), /does not say where/);
  assert.match(planned.skipped.join("\n"), /leaves the source/);
  assert.match(planned.skipped.join("\n"), /already a source \(r\); run "skllz on r\/have"/);
  assert.match(planned.skipped.join("\n"), /"Bad Name" is not a name/);
});

test("local and git lock entries keep their location and ref", () => {
  const planned = lockOrigins(
    lock({
      l: { source: "/home/me/s", sourceType: "local", skillPath: "skills/l/SKILL.md" },
      g: { source: "x", sourceType: "git", sourceUrl: "https://h/g.git", ref: "dev", skillPath: "g" },
    }),
    {},
  );
  assert.deepEqual(planned.origins, [
    { name: "s", kind: "path", location: "/home/me/s", skillsDir: "skills", only: [{ name: "l" }] },
    { name: "g", kind: "git", location: "https://h/g.git", ref: "dev", skillsDir: "", only: [{ name: "g" }] },
  ]);
});

test("imported settings switch on only the wanted skills, and name the missing ones", () => {
  const scanned = source({ lastScan: { a: "1", b: "2" }, skills: { a: { enabled: true }, b: { enabled: true } } });
  assert.deepEqual(importedSkills(scanned, undefined), scanned.skills);
  assert.deepEqual(importedSkills(scanned, [{ name: "b", as: "bee" }, { name: "c" }]), {
    a: { enabled: false },
    b: { enabled: true, as: "bee" },
  });
  assert.deepEqual(missingWanted(scanned, [{ name: "b" }, { name: "c" }]), ["c"]);
  assert.deepEqual(missingWanted(scanned, undefined), []);
});

test("the removal command names the installed names, with -g for the global lock", () => {
  assert.equal(removalCommand(["a", "b"], true), "npx skills remove -g a b");
  assert.equal(removalCommand(["a"], false), "npx skills remove a");
});
