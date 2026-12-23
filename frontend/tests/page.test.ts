import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { code128 } from "../src/lib/barcode";
import { ago, counted, fromNow, inWords, isPhone, latinDigits, longDate, money, normalizePhone, priceInput, readPrice } from "../src/lib/format";
import { excerpt, samples } from "../src/lib/samples";

const backend = new URL("../../backend/", import.meta.url);

test("amounts are written in words", () => {
  const known: [number, string][] = [
    [0, "zero"], [21, "twenty-one"], [110, "one hundred ten"], [1_000, "one thousand"], [30_800_000, "thirty million eight hundred thousand"],
    [1_002_003_019, "one billion two million three thousand nineteen"],
  ];
  known.forEach(([value, words]) => assert.equal(inWords(value), words));
});

test("the page speaks English unless it is told otherwise", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(money(30_800_000), "$123.20");
  assert.equal(longDate("2026-12-22T22:00:00Z"), "December 23, 2026", "the shop keeps Tehran time");
  assert.deepEqual([counted(1, "pair", ""), counted(2, "pair", ""), counted(0, "pair", "")], ["1 pair", "2 pairs", "0 pairs"]);
  assert.deepEqual([ago("2026-12-22T11:59:00Z", now), ago("2026-12-22T09:00:00Z", now), ago(null, now)], ["1 minute ago", "3 hours ago", "not yet"]);
  assert.deepEqual([fromNow("2026-12-22T12:02:00Z", now), fromNow("2026-12-22T12:00:00Z", now)], ["in 2 minutes", "now"]);
});

test("a price in dollars survives the way through the input field", () => {
  for (const rial of [30_800_000, 29_900_000, 3_080_000, 40_150_000]) assert.equal(readPrice(priceInput(rial)), rial);
  assert.deepEqual([readPrice(""), readPrice("."), readPrice("1.2.3")], [0, 0, 0]);
});

test("phone numbers: Iranian mobiles and international numbers", () => {
  assert.equal(normalizePhone("+98 (950) 000-0005"), "+989500000005");
  for (const good of ["09500000005", "۰۹۵۰۰۰۰۰۰۰۵", "+1 202 555 0123"]) assert.ok(isPhone(good), good);
  for (const bad of ["", "123", "0950000000", "+0123456789"]) assert.ok(!isPhone(bad), bad);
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
