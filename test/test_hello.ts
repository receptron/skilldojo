import assert from "node:assert/strict";
import { test } from "node:test";
import { greeting } from "../src/hello.ts";

test("greeting names the tool and its version", () => {
  assert.equal(greeting("1.2.3"), "skllz 1.2.3 — hello");
});
