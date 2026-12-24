import assert from "node:assert/strict";
import { test } from "node:test";
import { Clock } from "../src/sim/clock";
import { Runtime } from "../src/sim/runtime";
import { scenarios } from "../src/sim/scenarios";

/** Time runs forty times faster here, so an outage of minutes takes a moment. */
const fastShop = (): Runtime => new Runtime(new Clock(() => performance.now() * 40 + 1_797_950_000_000), 0);

const run = async (id: string, shop = fastShop()) => {
  const story: { text: string; status?: number }[] = [];
  const scenario = scenarios.find((one) => one.id === id)!;
  const outcome = await scenario.run(shop, (text, status) => story.push({ text, status }));
  const variant = shop.shop.variant(scenario.sku);

  assert.equal(shop.world.books.get(scenario.sku), variant.onHand, "the service knows what is really on the shelf");
  assert.equal(variant.listings.site.stock, shop.shop.available(variant), "the site shows it");

  return { shop, variant, outcome, statuses: story.flatMap((line) => line.status ?? []) };
};

test("the last pair is sold once and the other customer gets a choice", async () => {
  const { variant, statuses, outcome } = await run("race");
  assert.deepEqual(statuses, [201, 409]);
  assert.deepEqual([variant.onHand, variant.reserved], [0, 0]);
  assert.match(outcome.usual, /^2 orders/);
});

test("an outage delays an invoice but never loses it or books it twice", async () => {
  const { shop, variant, statuses } = await run("outage");
  assert.deepEqual(statuses, [201, 504, 504, 504, 200]);
  assert.equal(variant.onHand, 4);
  const [order] = shop.shop.dashboard().orders;
  assert.equal(order.status, "invoiced");
  assert.equal(shop.world.invoices.filter((invoice) => invoice.reference === order.number).length, 1);
});

test("one sale delivered three times counts once", async () => {
  const { variant, statuses } = await run("duplicate");
  assert.deepEqual(statuses, [202, 200, 200]);
  assert.equal(variant.onHand, 6);
});

test("a price with a missing zero stays inside", async () => {
  const { shop, variant, statuses } = await run("price");
  assert.deepEqual(statuses, [422]);
  assert.equal(variant.price, 36_500_000);
  assert.deepEqual(shop.shop.dashboard().price_holds.map((hold) => hold.risk), ["tenfold"]);
});

test("a pair sold twice during an outage becomes a visible shortage", async () => {
  const { shop, variant } = await run("twice");
  assert.equal(shop.shop.dashboard().orders[0].status, "shortage");
  assert.deepEqual([variant.onHand, variant.reserved], [0, 1]);
});

test("an old stock count does not bring a sold pair back", async () => {
  const { variant, statuses } = await run("late");
  assert.deepEqual(statuses, [202, 200]);
  assert.equal(variant.onHand, 2);
});

test("forged and replayed requests are refused", async () => {
  const { variant, statuses } = await run("forged");
  assert.deepEqual(statuses, [401, 401]);
  assert.equal(variant.onHand, 4);
});

test("an unknown code does not stop the rest of the invoice", async () => {
  const { shop, variant, statuses } = await run("unknown");
  assert.deepEqual(statuses, [202]);
  assert.equal(variant.onHand, 5);
  assert.equal(shop.shop.dashboard().unmapped_codes.length, 1);
});

test("every scenario can run after every other one, twice", async () => {
  const shop = fastShop();
  for (const { id } of [...scenarios, ...scenarios]) await run(id, shop);
});

test("a lost answer is looked up instead of booking a second invoice", async () => {
  for (const driver of ["holoo", "sepidar"] as const) {
    const shop = fastShop();
    shop.setDriver(driver);
    const answer = shop.world.answer.bind(shop.world);
    let calls = 0;
    // The first invoice is booked, but its answer never arrives.
    shop.world.answer = (request) => (answer(request).status < 300 && request.path.includes("nvoice") && ++calls === 1 ? { status: 504, body: null } : answer(request));

    await shop.buy([{ sku: "NEGIN-OLV-43", quantity: 1 }], { name: "Ali", phone: "09500000002" });
    shop.clock.setSpeed(60);
    await shop.until(() => shop.shop.orders.at(-1)!.status === "invoiced");
    assert.equal(shop.world.invoices.length, 1, driver);
  }
});

test("the first visit shows five wrong numbers and one button repairs them", async () => {
  const shop = fastShop();
  const wrong = () => shop.shop.dashboard().variants.flatMap((variant) => Object.values(variant.channels)).filter((channel) => channel.state === "mismatch").length;
  assert.equal(wrong(), 5);
  assert.equal(shop.repair().body.queued, 5);
  await shop.until(() => shop.getSnapshot().dashboard.variants.every((variant) => variant.channels.site.state === "synced" && variant.channels.torob.state === "synced"));
  assert.equal(wrong(), 0);
});

test("a website that asks for a pause gets the update once, later", async () => {
  const { shop, variant, statuses } = await run("limit");
  assert.deepEqual(statuses, [202, 429, 200]);
  assert.equal(variant.listings.site.stock, 6);
  assert.equal(shop.clock.speed, 1);
});

test("a bot is stopped at the door and holds no stock", async () => {
  const { shop, variant, statuses } = await run("bot");
  assert.deepEqual(statuses, [422, 403]);
  assert.deepEqual([variant.onHand, variant.reserved], [1, 0]);
  assert.equal(shop.getSnapshot().exchanges.filter((one) => one.response.status === 403).length, 7);
});
