import catalog from "../../../backend/database/data/catalog.json";
import { MINUTE, type Clock } from "./clock";
import { drivers } from "./drivers";
import { withVat } from "./money";
import type { Shop } from "./shop";
import type { HttpRequest, OrderSummary } from "./types";
import type { World } from "./world";

/** Lowest price of other shops, in Rial. Invented: Torob's API does not hand out competitor prices. */
export const COMPETITORS: Record<string, number> = {
  "rahsepar-white.jpg": 29_900_000,
  "rahsepar-tan.jpg": 32_400_000,
  "sahel-navy.jpg": 11_900_000,
  "alborz-brown.jpg": 38_900_000,
  "negin-olive.jpg": 52_900_000,
};

interface Size {
  size: string;
  on_hand: number;
  /** What a channel wrongly shows, to have something to repair. */
  shown?: { site?: number; torob?: number };
}

/** Puts the same shoes on the shelf as backend/database/seeders/DatabaseSeeder.php. */
export function stockShelves(shop: Shop, world: World, now: number): void {
  const createdAt = now - 40 * 24 * 60 * MINUTE;
  let row = 0;

  catalog.products.forEach((product, index) => {
    for (const color of product.colors) {
      for (const { size, on_hand: onHand, shown } of color.sizes as Size[]) {
        row += 1;
        const sku = `${product.code.split("-")[0].toUpperCase()}-${color.code}-${size}`;
        const listing = (stock = onHand) => ({ stock, price: withVat(product.price), syncedAt: now - 20 * MINUTE });

        shop.variants.push({
          id: row, sku, siteId: `${index + 101}:${row + 5000}`,
          codes: { holoo: drivers.holoo.code(row), sepidar: drivers.sepidar.code(row), rest: drivers.rest.code(row) },
          productCode: product.code, title: product.title, category: product.category, color: color.name, size, image: color.image,
          price: product.price, cost: product.cost, onHand, reserved: 0,
          stockSequence: 0, countSequence: 0, priceSequence: 0, createdAt, updatedAt: createdAt,
          listings: { site: listing(shown?.site), torob: listing(shown?.torob) },
        });
        world.books.set(sku, onHand);
      }
    }
  });
}

const PAST_ORDERS = [
  {
    minutesAgo: 205,
    customer: { name: "نگار احمدی", phone: "09500000001", address: "شیراز، خیابان ارم، کوچهٔ ۴، پلاک ۱۲" },
    items: [{ sku: "NEGIN-OLV-42", quantity: 1 }, { sku: "SAHEL-NVY-42", quantity: 2 }],
  },
  {
    minutesAgo: 48,
    customer: { name: "علی رضایی", phone: "09500000002", address: "تهران، خیابان شریعتی، پلاک ۸۱۰، واحد ۳" },
    items: [{ sku: "RAHSEPAR-TAN-42", quantity: 1 }],
  },
];

/** Two orders from earlier today, so there is an invoice to print before anything has been sold. */
export function recallPastOrders(shop: Shop, world: World, clock: Clock, signed: (event: ReturnType<World["event"]>) => HttpRequest): void {
  for (const { minutesAgo, customer, items } of PAST_ORDERS) {
    clock.travel(-minutesAgo * MINUTE);

    items.forEach(({ sku, quantity }) => {
      shop.variant(sku).onHand += quantity;
      world.books.set(sku, (world.books.get(sku) ?? 0) + quantity);
    });

    const order = shop.handle({ method: "POST", path: "/api/orders", headers: { "Idempotency-Key": customer.phone }, body: { items, customer } }).body as OrderSummary;
    shop.handle(signed(world.receiptFor(order.number, items)));

    clock.travel(minutesAgo * MINUTE);
  }

  shop.messages = [];
}
