import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSourceName, isGitLocation } from "../src/core/location.ts";

test("git locations are URLs or scp-style addresses", () => {
  ["https://github.com/a/b", "git://h/x", "ssh://git@h/x", "file:///tmp/x", "git@github.com:a/b.git"].forEach((l) =>
    assert.ok(isGitLocation(l), l),
  );
  ["./skills", "/abs/path", "C:\\Users\\x", "~/x", "github.com/a/b"].forEach((l) => assert.ok(!isGitLocation(l), l));
});

test("a source is named after the last segment, without .git", () => {
  assert.deepEqual(defaultSourceName("https://github.com/receptron/centaur.git"), { ok: true, value: "centaur" });
  assert.deepEqual(defaultSourceName("git@github.com:a/b.git"), { ok: true, value: "b" });
  assert.deepEqual(defaultSourceName("/home/me/skills/"), { ok: true, value: "skills" });
  assert.deepEqual(defaultSourceName("C:\\work\\mine"), { ok: true, value: "mine" });
  assert.equal(defaultSourceName("/").ok, false);
  assert.equal(defaultSourceName("https://h/.git").ok, false);
});
