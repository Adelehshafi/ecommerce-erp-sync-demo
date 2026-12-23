import assert from "node:assert/strict";
import { test } from "node:test";

// The language is read once, when the page loads, so it has to be there before the imports.
Object.assign(globalThis, { document: { documentElement: { lang: "fa" } } });
const { ago, inWords, longDate, money, num, priceInput, readPrice } = await import("../src/lib/format");
const { Runtime } = await import("../src/sim/runtime");
const { scenarios } = await import("../src/sim/scenarios");

test("amounts are written in Persian words", () => {
  const known: [number, string][] = [
    [0, "صفر"], [21, "بیست و یک"], [110, "صد و ده"], [1_000, "یک هزار"], [30_800_000, "سی میلیون و هشتصد هزار"],
    [1_002_003_019, "یک میلیارد و دو میلیون و سه هزار و نوزده"],
  ];
  known.forEach(([value, words]) => assert.equal(inWords(value), words));
});

test("prices are in tomans and dates follow the Persian calendar", () => {
  assert.equal(money(30_800_000), "۳٬۰۸۰٬۰۰۰ تومان");
  assert.equal(priceInput(30_800_000), num(3_080_000));
  assert.equal(readPrice("۳٬۰۸۰٬۰۰۰"), 30_800_000);
  assert.equal(longDate("2026-12-22T09:00:00Z"), "۱ دی ۱۴۰۵");
  assert.equal(ago("2026-12-22T09:00:00Z", Date.parse("2026-12-22T09:05:00Z")), "۵ دقیقه پیش");
});

test("the shop itself is Persian too", () => {
  const { shop } = new Runtime();
  assert.match(shop.title(shop.variants[0]), /^کتانی .* سایز 41$/);
  assert.ok(scenarios.every(({ title, problem }) => /[آ-ی]/.test(title) && /[آ-ی]/.test(problem)));
});
