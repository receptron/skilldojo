import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { moveOwned, readOwner, removeOwned } from "../src/io/owned.ts";

const root = mkdtempSync(path.join(tmpdir(), "skllz-owned-"));
after(() => rmSync(root, { recursive: true, force: true }));

const MARKER = JSON.stringify({ version: 1, plugin: "p", copies: [] });
let counter = 0;
const fresh = (): string => path.join(root, `entry-${(counter += 1)}`);
const ours = (): string => {
  const dir = fresh();
  mkdirSync(dir);
  writeFileSync(path.join(dir, ".skllz-output.json"), MARKER);
  return dir;
};
const plainDir = (): string => {
  const dir = fresh();
  mkdirSync(dir);
  writeFileSync(path.join(dir, "keep.txt"), "keep");
  return dir;
};
const linkTo = (target: string): string | null => {
  const link = fresh();
  try {
    symlinkSync(target, link, "dir");
    return link;
  } catch {
    return null;
  }
};

test("ownership needs a real directory with a valid marker", async () => {
  assert.equal((await readOwner(fresh())).kind, "absent");
  assert.equal((await readOwner(ours())).kind, "ours");
  assert.equal((await readOwner(plainDir())).kind, "foreign");
  const file = fresh();
  writeFileSync(file, MARKER);
  assert.equal((await readOwner(file)).kind, "foreign");
  const badMarker = plainDir();
  writeFileSync(path.join(badMarker, ".skllz-output.json"), JSON.stringify({ version: 2 }));
  assert.equal((await readOwner(badMarker)).kind, "foreign");
});

test("a symbolic link is foreign even when it points at a skllz folder or nowhere", async (t) => {
  const toOurs = linkTo(ours());
  const dangling = linkTo(fresh());
  if (toOurs === null || dangling === null) return t.skip("symbolic links are not permitted here");
  assert.equal((await readOwner(toOurs)).kind, "foreign");
  assert.equal((await readOwner(dangling)).kind, "foreign");
  await assert.rejects(removeOwned(toOurs), /not written by skllz/);
  await assert.rejects(removeOwned(dangling), /not written by skllz/);
});

test("a marker that is a symbolic link does not make a folder skllz's", async (t) => {
  const dir = plainDir();
  const realMarker = path.join(ours(), ".skllz-output.json");
  try {
    symlinkSync(realMarker, path.join(dir, ".skllz-output.json"), "file");
  } catch {
    return t.skip("symbolic links are not permitted here");
  }
  assert.equal((await readOwner(dir)).kind, "foreign");
  await assert.rejects(removeOwned(dir), /not written by skllz/);
  assert.ok(existsSync(path.join(dir, "keep.txt")));
});

test("removeOwned removes only skllz folders", async () => {
  const mine = ours();
  await removeOwned(mine);
  assert.ok(!existsSync(mine));
  await removeOwned(fresh());
  const theirs = plainDir();
  await assert.rejects(removeOwned(theirs), /not written by skllz/);
  assert.equal(readFileSync(path.join(theirs, "keep.txt"), "utf8"), "keep");
});

test("moveOwned moves a skllz folder only onto nothing", async () => {
  const from = ours();
  const to = fresh();
  await moveOwned(from, to);
  assert.ok(existsSync(to) && !existsSync(from));
  const emptyTarget = fresh();
  mkdirSync(emptyTarget);
  await assert.rejects(moveOwned(ours(), emptyTarget), /not written by skllz/);
  assert.ok(!existsSync(path.join(emptyTarget, ".skllz-output.json")));
  await assert.rejects(moveOwned(ours(), ours()), /not written by skllz/);
  await assert.rejects(moveOwned(plainDir(), fresh()), /not written by skllz/);
});
