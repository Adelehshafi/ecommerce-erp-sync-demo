import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { code128 } from "../src/lib/barcode";
import { ago, amountInWords, counted, fromNow, inWords, isPhone, latinDigits, longDate, money, normalizePhone, priceInput, readPrice, skuText } from "../src/lib/format";
import { feedView, wire } from "../src/lib/market";
import { excerpt, samples } from "../src/lib/samples";
import { Clock } from "../src/sim/clock";
import { withVat, withoutVat } from "../src/sim/money";
import { Runtime } from "../src/sim/runtime";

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
  assert.equal(amountInWords(30_800_000), "one hundred twenty-three dollars and twenty cents");
  assert.equal(longDate("2026-12-23T02:00:00Z"), "December 22, 2026", "the shop keeps New York time");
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

test("the English page shows every request in dollars and without local names", async () => {
  const shop = new Runtime(new Clock(), 0);
  const customer = { name: "James Miller", phone: "+12025550142", address: "New York" };

  for (const driver of ["holoo", "sepidar", "rest"] as const) {
    shop.setDriver(driver);
    const { body } = await shop.buy([{ sku: "NEGIN-OLV-43", quantity: 1 }], customer);
    await shop.until(() => shop.shop.orders.find((one) => one.number === (body as { number: string }).number)?.status === "invoiced");
  }
  await shop.syncTorob();
  shop.setPrice("SAHEL-NVY-42", 15_000_000);

  const shown = JSON.stringify([shop.getSnapshot().exchanges.map(wire).map(({ request, response }) => ({ request, response })), feedView(shop.feed())]);
  assert.doesNotMatch(shown, /[آ-ی]|holoo|sepidar|torob|rahsepar|sahel|alborz|negin|\+03:30/i);
  assert.match(shown, /"UnitPrice":180}/);
  assert.match(shown, /"rate":180,/);
  assert.match(shown, /"price":"198.00 USD"/);
  assert.equal(skuText("RAHSEPAR-WHT-42"), "HARBOR-WHT-42");
});

test("a typed price in dollars comes back to the cent", () => {
  for (let cents = 1_000; cents < 40_000; cents += 7) assert.equal(money(withVat(withoutVat(cents * 2_500))), money(cents * 2_500));
});

test("the shop moves to another page with everything in it", async () => {
  const shop = new Runtime(new Clock(), 0);
  await shop.sell("SAHEL-NVY-42");
  await shop.settled("SAHEL-NVY-42");
  shop.setPrice("ALBORZ-BRN-42", 3_650_000);
  await shop.setLine(false);
  await shop.sell("SAHEL-NVY-42");

  const next = new Runtime(new Clock(), 0);
  next.load(JSON.parse(JSON.stringify(shop.save())));
  const plain = (one: Runtime) => { const { dashboard, books, unreported, online } = one.getSnapshot(); return { ...dashboard, books: [...books], unreported, online }; };
  assert.deepEqual(plain(next), plain(shop));

  await next.setLine(true);
  await next.settled("SAHEL-NVY-42");
  assert.equal(next.shop.variant("SAHEL-NVY-42").onHand, 5);
});
