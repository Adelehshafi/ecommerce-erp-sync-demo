import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { hmacSha256 } from "../src/sim/hmac";
import { calculate, floorPrice, inspectPrice, readTaxNumber, taxNumber, withoutVat, withVat } from "../src/sim/money";

test("the signature equals the one of node:crypto", () => {
  for (const message of ["", "سلام", "a".repeat(55), "b".repeat(56), "c".repeat(64), '{"type":"heartbeat"}'.repeat(40)]) {
    for (const secret of ["demo-secret", "k".repeat(100)]) {
      assert.equal(hmacSha256(secret, message), createHmac("sha256", secret).update(message).digest("hex"));
    }
  }
});

test("lines always add up to the total", () => {
  for (let price = 1; price < 60_000_000; price = price * 3 + 7) {
    const { lines, ...sum } = calculate([{ unit_price: price, quantity: 3, discount: price % 11 }, { unit_price: 27_999_999, quantity: 1, discount: 0 }]);
    assert.equal(sum.net + sum.vat, sum.total);
    assert.equal(lines.reduce((total, line) => total + line.total, 0), sum.total);
  }
});

test("a final price typed by a person survives the way to the net price and back", () => {
  for (let toman = 1_000; toman < 9_000_000; toman += 1_234) {
    const back = withVat(withoutVat(toman * 10)) / 10;
    assert.ok(back === toman || back === toman - 1, `${toman} became ${back}`);
  }
});

test("the price guard names the risk", () => {
  const [current, cost] = [28_000_000, 19_600_000];
  assert.equal(inspectPrice(current, 28_000_000, cost), null);
  assert.equal(inspectPrice(current, 30_000_000, cost), null);
  assert.equal(inspectPrice(current, 2_800_000, cost), "tenfold");
  assert.equal(inspectPrice(current, 280_000_000, cost), "tenfold");
  assert.equal(inspectPrice(current, 21_951_999, cost), "below_floor");
  assert.equal(inspectPrice(current, 35_000_001, cost), "deviation");
  assert.equal(floorPrice(cost), 21_952_000);
});

test("tax numbers equal the known ones", () => {
  // The same three numbers as in backend/tests/Unit/TaxNumberTest.php.
  const known: [number, string][] = [[12, "DEF5GH0481F000000000C2"], [8173, "DEF5GH0481F0000001FED8"], [2572613409, "DEF5GH0481F009956F7211"]];
  for (const [serial, expected] of known) {
    assert.equal(taxNumber("DEF5GH", Date.UTC(2020, 6, 20), serial), expected);
    assert.deepEqual(readTaxNumber(expected), { issuedOn: Date.UTC(2020, 6, 20), serial });
    assert.equal(readTaxNumber(expected.replace("481F", "481E")), null);
  }
});
