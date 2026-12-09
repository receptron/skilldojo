import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { entryKey, type EntryRequest } from "../src/core/facts.ts";
import { inspectEntries } from "../src/io/declared.ts";
import { writeOutput } from "../src/io/output.ts";
import { isOnPath } from "../src/io/path-lookup.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-declared-"));
const put = (relative: string, body = relative) => {
  mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  writeFileSync(path.join(root, relative), body);
};

put("docs/a.md");
put("tools/t/x.js");
put("tools/t/sub/y.js");
put("tools/t/.git/HEAD");
put("tools/t/node_modules/m/index.js");
put("plugins/fd/docs/b.md");
put("linked/real.md");
put("outside/secret.md");
mkdirSync(path.join(root, "empty"));
after(() => rmSync(root, { recursive: true, force: true }));

const linksWork = (() => {
  try {
    symlinkSync(path.join(root, "outside"), path.join(root, "tools-link"), "dir");
    symlinkSync(path.join(root, "outside", "secret.md"), path.join(root, "linked", "link.md"), "file");
    return true;
  } catch {
    return false;
  }
})();

const inspect = async (request: Omit<EntryRequest, "source">) => {
  const full = { source: "s", ...request };
  return (await inspectEntries([full], () => root)).get(entryKey(full));
};

test("a file entry is present with its hash; a folder entry lists every file inside", async () => {
  const file = await inspect({ pluginRoot: "", path: "docs/a.md" });
  assert.equal(file?.present, true);
  if (file?.present)
    assert.deepEqual(
      file.files.map((item) => item.path),
      ["docs/a.md"],
    );
  const folder = await inspect({ pluginRoot: "", path: "tools/t/" });
  if (!folder?.present) assert.fail("folder should be present");
  assert.deepEqual(
    folder.files.map((item) => item.path),
    ["tools/t/.git/HEAD", "tools/t/node_modules/m/index.js", "tools/t/sub/y.js", "tools/t/x.js"],
  );
  assert.match(folder.files[0]?.hash ?? "", /^[0-9a-f]{64}$/);
});

test("paths are taken under the plugin root and reported relative to it", async () => {
  const facts = await inspect({ pluginRoot: "plugins/fd", path: "docs/b.md" });
  if (!facts?.present) assert.fail("should be present");
  assert.deepEqual(
    facts.files.map((item) => item.path),
    ["docs/b.md"],
  );
});

test("absent paths, and an entry whose kind does not match, are missing", async () => {
  assert.deepEqual(await inspect({ pluginRoot: "", path: "docs/none.md" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "none/x.md" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "tools/t" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "docs/a.md/" }), { present: false });
});

test("an empty folder entry is present with no files", async () => {
  assert.deepEqual(await inspect({ pluginRoot: "", path: "empty/" }), { present: true, files: [] });
});

test("a symbolic link on, on the way to, or inside an entry makes it missing", { skip: !linksWork }, async () => {
  assert.deepEqual(await inspect({ pluginRoot: "", path: "tools-link/" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "tools-link/secret.md" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "linked/link.md" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "", path: "linked/" }), { present: false });
  assert.deepEqual(await inspect({ pluginRoot: "tools-link", path: "secret.md" }), { present: false });
});

test("commands are found on PATH only as runnable files", { skip: process.platform === "win32" }, async () => {
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "tool"), "#!/bin/sh\n");
  chmodSync(path.join(bin, "tool"), 0o755);
  writeFileSync(path.join(bin, "plain"), "");
  mkdirSync(path.join(bin, "dir"));
  const env = { PATH: [path.join(root, "nowhere"), bin].join(path.delimiter) };
  assert.equal(await isOnPath("tool", env), true);
  assert.equal(await isOnPath("plain", env), false);
  assert.equal(await isOnPath("dir", env), false);
  assert.equal(await isOnPath("absent", env), false);
  assert.equal(await isOnPath("bin/tool", { PATH: root }), false);
  assert.equal(await isOnPath("tool", {}), false);
});

test("on Windows, PATHEXT extensions are tried", async () => {
  const bin = path.join(root, "winbin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "codex.CMD"), "");
  assert.equal(await isOnPath("codex", { PATH: bin, PATHEXT: ".EXE;.CMD" }, "win32"), true);
  assert.equal(await isOnPath("codex", { PATH: bin, PATHEXT: ".EXE" }, "win32"), false);
});

test("a declared file that changed since it was inspected stops the write", async () => {
  const outDir = path.join(root, "out", "mine");
  const stale = {
    source: "s",
    from: "docs/a.md",
    to: "docs/a.md",
    hash: "0".repeat(64),
    entry: "docs/a.md",
    entryFrom: "docs/a.md",
  };
  await assert.rejects(
    writeOutput(outDir, "mine", { copies: [], files: [stale], folders: [] }, () => root),
    /s\/docs\/a\.md changed while it was being copied/,
  );
  assert.equal(existsSync(outDir), false);
});

test("an empty folder entry is created in the output", async () => {
  const outDir = path.join(root, "out", "folders");
  await writeOutput(
    outDir,
    "mine",
    { copies: [], files: [], folders: [{ source: "s", from: "empty", to: "empty" }] },
    () => root,
  );
  assert.equal(existsSync(path.join(outDir, "empty")), true);
});
