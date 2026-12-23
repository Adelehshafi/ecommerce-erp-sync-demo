import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Clock, MINUTE } from "../src/sim/clock";
import { Runtime } from "../src/sim/runtime";
import type { ApiFailure, DriverName, HttpRequest, HttpResponse, OrderSummary } from "../src/sim/types";

/** Written by backend/tests/Feature/ContractTest.php from real Laravel answers. */
const contract = JSON.parse(readFileSync(new URL("../../contracts/api.json", import.meta.url), "utf8")) as Record<string, unknown>;

function shape(value: unknown): unknown {
  if (value === null) return "null";
  if (Array.isArray(value)) return value.length === 0 ? [] : [shape(value[0])];
  if (typeof value === "object") return Object.fromEntries(Object.entries(value!).filter(([, item]) => item !== undefined).map(([key, item]) => [key, shape(item)]));
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "float";
  return typeof value === "boolean" ? "bool" : typeof value;
}

const customer = { name: "Ali", phone: "09500000002", address: "Tehran" };

test("the simulator speaks the same JSON as Laravel", async () => {
  const seen = new Set<string>();
  const keep = (name: string, response: HttpResponse): HttpResponse => {
    const key = / ([A-Z_]+|heartbeat)$/.test(name) ? name : `${name} ${response.status}`;
    assert.ok(key in contract, `${key} is not in the contract`);
    assert.deepEqual({ status: response.status, body: shape(response.body) }, contract[key], key);
    seen.add(key);
    return response;
  };

  const shop = new Runtime(new Clock(), 0);
  const { shop: api } = shop;
  const [shoe, last] = ["SAHEL-NVY-42", "RAHSEPAR-WHT-42"];
  const line = [{ sku: shoe, quantity: 1 }];

  const order = keep("POST /api/orders", await shop.buy(line, customer, "one")).body as OrderSummary;
  keep("POST /api/orders", await shop.buy(line, customer, "one"));
  keep("POST /api/orders OUT_OF_STOCK", await shop.buy([{ sku: last, quantity: 2 }], customer));
  keep("POST /api/orders IDEMPOTENCY_KEY_REUSED", await shop.buy([{ sku: shoe, quantity: 2 }], customer, "one"));
  keep("POST /api/orders TOTAL_CHANGED", api.handle({ method: "POST", path: "/api/orders", headers: { "Idempotency-Key": "two" }, body: { items: line, customer, expected_total: 1 } }));
  await shop.settled(shoe);
  keep("GET /api/orders/{number}/invoice", api.handle({ method: "GET", path: `/api/orders/${order.number}/invoice` }));

  const sale = shop.world.event("invoice.created", "INV-1", [{ code: shop.world.code(shoe), quantity: 1 }, { code: "unknown", quantity: 1 }]);
  keep("POST /api/webhooks/accounting heartbeat", await shop.fromShop({ type: "heartbeat" }, ""));
  keep("POST /api/webhooks/accounting", await shop.fromShop(sale, ""));
  keep("POST /api/webhooks/accounting", await shop.fromShop(sale, ""));
  keep("POST /api/webhooks/accounting", await shop.fromShop(sale, "", { signedAt: shop.clock.now() - 6 * MINUTE }));

  keep("PUT /api/variants/{sku}/price", shop.setPrice(shoe, 15_000_000));
  const held = keep("PUT /api/variants/{sku}/price PRICE_HELD", shop.setPrice(shoe, 1_500_000)).body as ApiFailure;

  // A listing that Torob has never read has no time yet, as in the Laravel test.
  api.variants[0].listings.torob.syncedAt = null;
  keep("GET /api/dashboard", api.handle({ method: "GET", path: "/api/dashboard" }));
  keep("POST /api/price-holds/{id}/decision", shop.decide(held.hold_id!, true));

  await shop.setLine(false);
  const waiting = (await shop.buy(line, customer)).body as OrderSummary;
  await shop.until(() => api.messages.some((message) => message.subject === waiting.number && message.attempts === 1 && message.status === "pending"));
  keep("POST /api/messages/{id}/retry", shop.retry(api.messages.find((message) => message.subject === waiting.number)!.id));
  await shop.until(() => api.messages.some((message) => message.subject === waiting.number && message.attempts === 1 && message.status === "pending"));
  keep("POST /api/orders/{number}/cancel", shop.cancel(waiting.number));
  await shop.setLine(true);
  keep("POST /api/mismatches/repair", shop.repair());

  const feed = (body: unknown): HttpRequest => ({ method: "POST", path: "/torob_api/v3/products", body });
  keep("POST /torob_api/v3/products", api.handle(feed({ page: 1, sort: "date_added_desc" })));
  keep("POST /torob_api/v3/products", api.handle(feed({ page: 1 })));

  for (const driver of ["holoo", "sepidar", "rest"] satisfies DriverName[]) {
    shop.setDriver(driver);
    const { number } = (await shop.buy([{ sku: "NEGIN-OLV-43", quantity: 1 }], customer)).body as OrderSummary;
    await shop.until(() => api.orders.find((one) => one.number === number)?.status === "invoiced");
    const sent = shop.getSnapshot().exchanges.find((one) => one.party === "shop" && one.direction === "out")!;
    assert.deepEqual(shape(sent.request.body), contract[`-> ${driver}`], driver);
    seen.add(`-> ${driver}`);
  }

  const { exchanges } = shop.getSnapshot();
  for (const party of ["site", "torob"] as const) {
    assert.deepEqual(shape(exchanges.find((one) => one.party === party && one.direction === "out")!.request.body), contract[`-> ${party}`]);
    seen.add(`-> ${party}`);
  }

  assert.deepEqual(Object.keys(contract).filter((key) => !seen.has(key)), [], "every recorded answer was compared");
});
