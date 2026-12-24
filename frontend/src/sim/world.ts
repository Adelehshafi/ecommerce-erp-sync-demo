import { HOLOO_CUSTOMER } from "./drivers";
import type { Shop } from "./shop";
import type { AccountingEvent, DriverName, EventItem, HttpRequest, HttpResponse } from "./types";

interface BookedInvoice {
  driver: DriverName;
  number: string;
  /** Our order number, found in the comment or description of the invoice. */
  reference: string;
  /** The key the software itself uses against duplicates, when it has one. */
  guid: string | null;
  time: string;
  total: number;
}

/**
 * Everything outside our service: the shop with its accounting software, the site and Torob.
 * `books` is the truth about the shelf. Our service only knows what it has been told.
 */
export class World {
  /** The shop's internet connection. */
  online = true;
  readonly books = new Map<string, number>();
  /** Facts the bridge program next to the accounting software could not send yet. */
  waiting: AccountingEvent[] = [];
  readonly invoices: BookedInvoice[] = [];
  /** How many of the next website updates are answered with "too many requests". */
  throttled = 0;
  private sequence = 0;
  private lastInvoice: Record<DriverName, number> = { holoo: 2040, sepidar: 5520, rest: 1040 };

  constructor(private readonly shop: Shop, private readonly now: () => number) {}

  sell(sku: string, quantity = 1): AccountingEvent {
    this.change(sku, -quantity);
    return this.event("invoice.created", this.nextInvoice(), [{ code: this.code(sku), quantity }]);
  }

  count(sku: string, onHand: number): AccountingEvent {
    this.books.set(sku, onHand);
    return this.event("stock.counted", `count-${this.sequence + 1}`, [{ code: this.code(sku), on_hand: onHand }]);
  }

  reprice(skus: string[], price: number): AccountingEvent {
    return this.event("price.changed", `price-${this.sequence + 1}`, skus.map((sku) => ({ code: this.code(sku), price })));
  }

  event(type: AccountingEvent["type"], reference: string, items: EventItem[]): AccountingEvent {
    // Rises with time, also when the page is reloaded, like the row version of a real database.
    this.sequence = Math.max(this.sequence + 1, Math.floor(this.now() / 1000));
    return { type, event_id: `evt-${this.sequence}`, sequence: this.sequence, reference, items };
  }

  /** An online order that is already in the books comes back as an ordinary invoice. */
  receiptFor(orderNumber: string, items: { sku: string; quantity: number }[]): AccountingEvent {
    items.forEach(({ sku, quantity }) => this.change(sku, -quantity));
    const lines = items.map(({ sku, quantity }) => ({ code: this.code(sku), quantity }));
    return { ...this.event("invoice.created", this.nextInvoice(), lines), external_ref: orderNumber };
  }

  /** The other end of every request that our service sends. */
  answer(request: HttpRequest): HttpResponse {
    if (request.path.includes("/variations/batch")) {
      if (this.throttled > 0) {
        this.throttled -= 1;
        return { status: 429, headers: { "Retry-After": "120" }, body: { code: "rate_limited", message: "Too many requests" } };
      }
      return { status: 200, body: { update: (request.body as { update: { id: number }[] }).update.map(({ id }) => ({ id })) } };
    }

    if (request.path.includes("api.torob.com")) return { status: 200, body: { message: "success" } };
    if (!this.online) return { status: 504, body: null };

    return request.method === "GET" ? this.listInvoices() : this.book(request);
  }

  code(sku: string): string {
    return this.shop.variant(sku).codes[this.shop.driver];
  }

  save() {
    return { online: this.online, books: [...this.books], waiting: this.waiting, invoices: this.invoices, sequence: this.sequence, lastInvoice: this.lastInvoice };
  }

  load({ books, invoices, ...rest }: ReturnType<World["save"]>): void {
    Object.assign(this, rest);
    books.forEach(([sku, pairs]) => this.books.set(sku, pairs));
    this.invoices.splice(0, Infinity, ...invoices);
  }

  private book(request: HttpRequest): HttpResponse {
    const driver = this.shop.driver;
    const { reference, guid, time, total, lines } = this.read(driver, request);
    const again = guid === null ? undefined : this.invoices.find((invoice) => invoice.guid === guid);
    const number = again?.number ?? this.nextInvoice();

    if (!again) {
      this.invoices.push({ driver, number, reference, guid, time, total });
      lines.forEach(([code, quantity]) => {
        const variant = this.shop.variants.find((one) => one.codes[driver] === code);
        if (variant) this.change(variant.sku, -quantity);
      });
    }

    if (driver === "holoo") return { status: 200, body: { Header: "Invoice", Success: { Id: "1", ErpCode: btoa(`inv${number}`), ReturnParam1: number } } };
    return driver === "sepidar" ? { status: 201, body: { InvoiceID: Number(number) + 9000, Number: Number(number) } } : { status: 201, body: { number } };
  }

  private read(driver: DriverName, request: HttpRequest): { reference: string; guid: string | null; time: string; total: number; lines: [string, number][] } {
    if (driver === "holoo") {
      const [row] = (request.body as { invoiceinfo: { time: string; Bank: number; detailinfo: { ProductErpCode: string; few: number; Comment: string }[] }[] }).invoiceinfo;
      return { reference: row.detailinfo[0].Comment, guid: null, time: row.time, total: row.Bank, lines: row.detailinfo.map((line) => [line.ProductErpCode, line.few]) };
    }

    if (driver === "sepidar") {
      const body = request.body as { GUID: string; Description: string; Price: number; Items: { ItemRef: number; Quantity: number }[] };
      return { reference: body.Description, guid: body.GUID, time: "", total: body.Price, lines: body.Items.map((line) => [String(line.ItemRef), line.Quantity]) };
    }

    const body = request.body as { external_ref: string; issued_at: string; total: number; items: { code: string; quantity: number }[] };
    return { reference: body.external_ref, guid: request.headers?.["Idempotency-Key"] ?? null, time: body.issued_at, total: body.total, lines: body.items.map((line) => [line.code, line.quantity]) };
  }

  private listInvoices(): HttpResponse {
    const mine = this.invoices.filter((invoice) => invoice.driver === this.shop.driver);

    return this.shop.driver === "holoo"
      ? { status: 200, body: { invoice: mine.map((row) => ({ Code: row.number, Time: row.time, CustomerErpCode: HOLOO_CUSTOMER, SumPrice: row.total.toExponential().replace("e+", "E") })) } }
      : { status: 200, body: mine.map((row) => ({ Number: Number(row.number), Description: row.reference })) };
  }

  private nextInvoice(): string {
    const { driver } = this.shop;
    this.lastInvoice[driver] += 1;
    return driver === "rest" ? `F-${this.lastInvoice.rest}` : String(this.lastInvoice[driver]);
  }

  private change(sku: string, by: number): void {
    this.books.set(sku, (this.books.get(sku) ?? 0) + by);
  }
}
