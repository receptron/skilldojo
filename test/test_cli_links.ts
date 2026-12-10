import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { linkRecordSchema } from "../src/core/layout.ts";
import { cliIn } from "./cli-harness.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-links-"));
const home = path.join(root, "home");
const skillsRoot = path.join(home, ".claude", "skills");
const outDir = path.join(skillsRoot, "mine");
const local = path.join(root, "local");
const other = path.join(root, "other");
const record = path.join(home, ".skllz", "links.json");

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const skill = (dir: string, name: string, body = `# ${name}\n`) =>
  write(path.join(dir, "skills", name, "SKILL.md"), body);
const { skllz } = cliIn(home);

const isLink = (at: string): boolean => existsSync(at) && lstatSync(at).isSymbolicLink();
const pointsTo = (at: string): string => realpathSync(path.resolve(path.dirname(at), readlinkSync(at)));
const recorded = (): string[] =>
  linkRecordSchema.parse(JSON.parse(readFileSync(record, "utf8"))).links.map((link) => link.name);

beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(local, { recursive: true, force: true });
  rmSync(other, { recursive: true, force: true });
  skill(local, "plain");
  skill(local, "deep", "Run ${CLAUDE_PLUGIN_ROOT}/scripts/x.mjs\n");
  write(
    path.join(home, ".skllz", "config.json"),
    JSON.stringify({ version: 1, plugin: { name: "mine", outDir }, sources: {} }),
  );
});
after(() => rmSync(root, { recursive: true, force: true }));

test("a plain skill is linked into the skills folder; one that needs plugin files goes into the plugin", async () => {
  assert.equal((await skllz("add", local)).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stdout, /linked 1 skill\(s\) into /);
  assert.match(applied.stdout, /wrote 1 skill\(s\) to /);
  const link = path.join(skillsRoot, "plain");
  assert.ok(isLink(link));
  assert.equal(pointsTo(link), realpathSync(path.join(local, "skills", "plain")));
  assert.ok(existsSync(path.join(outDir, "skills", "deep", "SKILL.md")));
  assert.ok(!existsSync(path.join(outDir, "skills", "plain")));
  assert.deepEqual(recorded(), ["plain"]);
  assert.match((await skllz("status")).stdout, /links: 1 skill\(s\) in .*\n.*up to date|up to date[\s\S]*links: 1/);
  write(path.join(local, "skills", "plain", "SKILL.md"), "edited\n");
  assert.equal(readFileSync(path.join(link, "SKILL.md"), "utf8"), "edited\n");
});

test("switching a skill off removes its link, and an empty plugin folder goes too", async () => {
  assert.equal((await skllz("add", local)).code, 0);
  assert.equal((await skllz("apply")).code, 0);
  assert.equal((await skllz("off", "local/plain", "local/deep")).code, 0);
  assert.match((await skllz("status")).stdout, /behind the config/);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.ok(!existsSync(path.join(skillsRoot, "plain")));
  assert.ok(!existsSync(outDir));
  assert.deepEqual(recorded(), []);
  assert.ok(existsSync(path.join(local, "skills", "plain", "SKILL.md")));
});

test("a folder of the user's with the same name is left alone; the skill is linked as <source>-<skill>", async () => {
  write(path.join(skillsRoot, "plain", "SKILL.md"), "mine\n");
  assert.equal((await skllz("add", local)).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stderr, /local\/plain is written as local-plain: plain is already taken/);
  assert.equal(readFileSync(path.join(skillsRoot, "plain", "SKILL.md"), "utf8"), "mine\n");
  assert.ok(isLink(path.join(skillsRoot, "local-plain")));
  const status = await skllz("status");
  assert.doesNotMatch(status.stderr, /local-plain/);
});

test("two sources with one name are both renamed, and keep their links on the next apply", async () => {
  skill(other, "plain");
  assert.equal((await skllz("add", local)).code, 0);
  assert.equal((await skllz("add", other)).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.deepEqual(recorded(), ["local-plain", "other-plain"]);
  const again = await skllz("apply");
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(recorded(), ["local-plain", "other-plain"]);
  assert.match((await skllz("status")).stdout, /up to date/);
});

test("a link the user replaced is left as it is, and dropped from the record", async () => {
  assert.equal((await skllz("add", local)).code, 0);
  assert.equal((await skllz("apply")).code, 0);
  rmSync(path.join(skillsRoot, "plain"));
  write(path.join(skillsRoot, "plain", "SKILL.md"), "replaced\n");
  assert.equal((await skllz("off", "local/plain")).code, 0);
  const applied = await skllz("apply");
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stderr, /is no longer the link skllz made; left as it is/);
  assert.equal(readFileSync(path.join(skillsRoot, "plain", "SKILL.md"), "utf8"), "replaced\n");
  assert.deepEqual(recorded(), []);
});

test("a dry run lists the links and changes nothing", async () => {
  assert.equal((await skllz("add", local)).code, 0);
  const dry = await skllz("apply", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.match(dry.stdout, /would link 1 skill\(s\) into [\s\S]*plain {2}<- local\/plain/);
  assert.ok(!existsSync(path.join(skillsRoot, "plain")));
  assert.ok(!existsSync(record));
});
