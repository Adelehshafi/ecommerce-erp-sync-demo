import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { code128 } from "../src/lib/barcode";
import { inWords, latinDigits } from "../src/lib/format";
import { excerpt, samples } from "../src/lib/samples";

const backend = new URL("../../backend/", import.meta.url);

test("amounts are written in words", () => {
  const known: [number, string][] = [
    [0, "صفر"], [21, "بیست و یک"], [110, "صد و ده"], [1_000, "یک هزار"], [30_800_000, "سی میلیون و هشتصد هزار"],
    [1_002_003_019, "یک میلیارد و دو میلیون و سه هزار و نوزده"],
  ];
  known.forEach(([value, words]) => assert.equal(inWords(value), words));
});

test("digits of every keyboard are understood", () => assert.equal(latinDigits("۰۹١٢3"), "09123"));

test("a barcode has a start, a check symbol and a stop", () => {
  // Every symbol is 11 modules wide and the stop symbol 13.
  assert.equal(code128("R-ABCD2345").reduce((sum, width) => sum + width, 0), 11 * (1 + 10 + 1) + 13);
  assert.throws(() => code128("سفارش"));
});

test("the code on the page is the code of the project, and its tests exist", () => {
  const tests = ["Feature/ConcurrencyTest", "Feature/OutboxTest", "Unit/MoneyTest"].map((file) => readFileSync(new URL(`tests/${file}.php`, backend), "utf8")).join("\n");

  for (const { before, after, proof } of samples) {
    for (const { file, method } of [before, after]) assert.match(excerpt(readFileSync(new URL(file, backend), "utf8"), method), /^public [\s\S]+\{[\s\S]+\}$/);
    assert.ok(tests.includes(`function ${proof}(`), proof);
  }
});
