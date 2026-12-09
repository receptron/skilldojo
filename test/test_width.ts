import assert from "node:assert/strict";
import { test } from "node:test";
import { cutToWidth, displayWidth, graphemeWidth } from "../src/core/width.ts";

test("ASCII is one column, East Asian text, emoji and the view's marks two, combining marks none", () => {
  assert.equal(displayWidth("skill-a"), 7);
  assert.equal(displayWidth("設定"), 4);
  assert.equal(displayWidth("ｱ"), 1);
  assert.equal(displayWidth("Ａ"), 2);
  assert.equal(displayWidth("한글"), 4);
  ["●", "○", "◐", "▸", "▾", "↑", "→", "👍", "👩‍💻", "🇯🇵"].forEach((mark) => assert.equal(graphemeWidth(mark), 2, mark));
  assert.equal(displayWidth("é"), 1);
  assert.equal(displayWidth(""), 0);
  assert.equal(graphemeWidth("\u200b"), 0);
  assert.equal(displayWidth("a\u200bb"), 2);
});

test("cutting keeps whole characters and never goes over the width", () => {
  assert.equal(cutToWidth("abcdef", 4), "abcd");
  assert.equal(cutToWidth("abc", 10), "abc");
  assert.equal(cutToWidth("設定ファイル", 5), "設定");
  assert.equal(cutToWidth("a設定", 2), "a");
  assert.equal(cutToWidth("👩‍💻x", 1), "");
  assert.equal(cutToWidth("👩‍💻x", 2), "👩‍💻");
  assert.equal(cutToWidth("éé", 1), "é");
  assert.equal(cutToWidth("abc", 0), "");
  assert.equal(cutToWidth("ab設c", 3), "ab");
});

test("a cut line is a prefix of the line, for any width", () => {
  const text = "▾ ◐ 設定 skill 👩‍💻 é Ａ end";
  Array.from({ length: 40 }, (_, columns) => columns).forEach((columns) => {
    const cut = cutToWidth(text, columns);
    assert.ok(text.startsWith(cut));
    assert.ok(displayWidth(cut) <= columns);
    assert.ok(cut === text || displayWidth(cut) >= columns - 1, `${columns}: "${cut}"`);
  });
});
