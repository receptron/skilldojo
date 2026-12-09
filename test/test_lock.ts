import assert from "node:assert/strict";
import { test } from "node:test";
import { lockVerdict, parseLockPid } from "../src/core/lock.ts";

test("a lock is held only while its pid is alive", () => {
  assert.equal(
    lockVerdict("123\n", () => true),
    "held",
  );
  assert.equal(
    lockVerdict("123\n", () => false),
    "stale",
  );
});

test("a lock with no readable pid is stale", () => {
  ["", "abc", "-1", "0", "1.5", "12 34"].forEach((text) => {
    assert.equal(parseLockPid(text), null, text);
    assert.equal(
      lockVerdict(text, () => true),
      "stale",
      text,
    );
  });
  assert.equal(parseLockPid(" 42 \n"), 42);
});
