import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, beforeEach, test } from "node:test";
import { cliIn } from "./cli-harness.ts";
import { writeFakeClaude } from "./fake-claude.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-import-"));
const home = path.join(root, "home");
const bin = path.join(root, "bin");
const state = path.join(root, "state.json");
const calls = path.join(root, "calls.log");
const record = path.join(home, ".skllz", "plugins-off.json");
const market = path.join(root, "market");
const marketUrl = pathToFileURL(market).href;
const claudeDir = path.join(home, ".claude");

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const skill = (dir: string, name: string) => write(path.join(dir, name, "SKILL.md"), `---\nname: ${name}\n---\n`);
const git = (...args: string[]) => execFileSync("git", ["-C", market, ...args], { stdio: "ignore" });

const makeMarket = () => {
  ["xlsx", "pptx", "pdf"].forEach((name) => skill(path.join(market, "skills"), name));
  ["one", "two"].forEach((name) => skill(path.join(market, "plugins", "tools", "skills"), name));
  const plugins = [
    { name: "docs", source: "./", skills: ["./skills/xlsx", "./skills/pptx"] },
    { name: "tools", source: "./plugins/tools" },
    { name: "remote", source: { source: "npm", package: "x" } },
    { name: "lsp", source: "./plugins/lsp" },
  ];
  write(path.join(market, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "m", plugins }));
  execFileSync("git", ["init", "-q", market]);
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
};

const writeKnown = () =>
  write(
    path.join(claudeDir, "plugins", "known_marketplaces.json"),
    JSON.stringify({ m: { source: { source: "git", url: marketUrl }, installLocation: market } }),
  );

const installed = path.join(root, "installed");
const setPlugins = (plugins: { id: string; enabled: boolean }[]) =>
  writeFileSync(
    state,
    JSON.stringify(
      plugins.map((plugin) => ({ ...plugin, scope: "user", installPath: path.join(installed, plugin.id) })),
    ),
  );
const installCopies = () => {
  ["docs@m", "tools@m", "remote@m"].forEach((id) => skill(path.join(installed, id, "skills"), "any"));
  mkdirSync(path.join(installed, "lsp@m"), { recursive: true });
};

const skllzWith = () =>
  cliIn(home, {
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    FAKE_STATE: state,
    FAKE_CALLS: calls,
    FAKE_RECORD: record,
    XDG_STATE_HOME: path.join(home, "state"),
  });

const config = () => JSON.parse(readFileSync(path.join(home, ".skllz", "config.json"), "utf8"));
const enabledOf = (): Record<string, boolean> =>
  Object.fromEntries(
    (JSON.parse(readFileSync(state, "utf8")) as { id: string; enabled: boolean }[]).map((p) => [p.id, p.enabled]),
  );

makeMarket();
installCopies();
writeFakeClaude(bin);
beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(calls, { force: true });
  writeKnown();
  setPlugins([
    { id: "docs@m", enabled: true },
    { id: "tools@m", enabled: true },
    { id: "remote@m", enabled: true },
    { id: "quiet@m", enabled: false },
    { id: "lsp@m", enabled: true },
  ]);
});
after(() => rmSync(root, { recursive: true, force: true }));

test("import plugin adds each enabled plugin's repository, turns on its skills, and switches it off", async () => {
  const { skllz } = skllzWith();
  const result = await skllz("import", "plugin");
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /added docs <- .* \(skills in skills; on: xlsx, pptx\)/);
  assert.match(result.stdout, /added tools <- .* \(skills in plugins\/tools\/skills; all skills on\)/);
  assert.match(result.stderr, /remote@m: its source type "npm" is not a git repository/);
  assert.match(result.stderr, /lsp@m: its installed copy has no skills; left as it is/);
  const sources = config().sources;
  assert.deepEqual(Object.keys(sources).sort(), ["docs", "tools"]);
  assert.deepEqual(sources.docs.skills, {
    pdf: { enabled: false },
    pptx: { enabled: true },
    xlsx: { enabled: true },
  });
  assert.deepEqual(sources.tools.skills, { one: { enabled: true }, two: { enabled: true } });
  assert.deepEqual(enabledOf(), {
    "docs@m": false,
    "tools@m": false,
    "remote@m": true,
    "quiet@m": false,
    "lsp@m": true,
  });
  assert.match((await skllz("plugins", "restore")).stdout, /switched on: docs@m/);
});

test("import plugin --dry-run shows the plan and changes nothing", async () => {
  const { skllz } = skllzWith();
  const result = await skllz("import", "plugin", "docs@m", "--dry-run");
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /would add docs <- /);
  assert.match(result.stdout, /would switch off docs@m/);
  assert.equal(existsSync(path.join(home, ".skllz", "config.json")), false);
  assert.equal(enabledOf()["docs@m"], true);
});

test("a plugin whose name is already a source is left as it is, and stays on", async () => {
  const { skllz } = skllzWith();
  assert.equal((await skllz("import", "plugin", "tools@m")).code, 0);
  const again = await skllz("import", "plugin", "tools@m", "docs@m");
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stderr, /tools@m: a source named "tools" already exists; left as it is/);
  assert.match(again.stdout, /added docs/);
});

const writeLock = (file: string, skills: Record<string, unknown>) =>
  write(file, JSON.stringify({ version: 3, skills }));

test("import skills adds the global lock's repositories with only the installed skills on", async () => {
  writeLock(path.join(home, "state", "skills", ".skill-lock.json"), {
    xlsx: { source: "m", sourceType: "git", sourceUrl: marketUrl, skillPath: "skills/xlsx/SKILL.md" },
    sheet: { source: "m", sourceType: "git", sourceUrl: marketUrl, skillPath: "skills/pdf/SKILL.md", skillName: "pdf" },
    web: { source: "x", sourceType: "well-known" },
  });
  const { skllz } = skllzWith();
  const result = await skllz("import", "skills");
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /added market <- .* on: xlsx, pdf as sheet/);
  assert.match(result.stderr, /web: its source type "well-known"/);
  assert.match(result.stderr, /npx skills remove -g xlsx sheet/);
  assert.deepEqual(config().sources.market.skills, {
    pdf: { enabled: true, as: "sheet" },
    pptx: { enabled: false },
    xlsx: { enabled: true },
  });
});

test("a project lock is read from the path given, and its removal command has no -g", async () => {
  const lockFile = path.join(root, "project", "skills-lock.json");
  writeLock(lockFile, {
    one: { source: "m", sourceType: "git", sourceUrl: marketUrl, skillPath: "plugins/tools/skills/one" },
  });
  const result = await skllzWith().skllz("import", "skills", lockFile);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stderr, /npx skills remove one$/m);
  assert.deepEqual(config().sources.market.skills, { one: { enabled: true }, two: { enabled: false } });
});

test("a missing lock says so", async () => {
  const result = await skllzWith().skllz("import", "skills", path.join(root, "nowhere.json"));
  assert.equal(result.code, 1);
  assert.match(result.stderr, /does not exist/);
});
