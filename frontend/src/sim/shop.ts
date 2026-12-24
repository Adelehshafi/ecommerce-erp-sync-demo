import { MINUTE, tehranIso, utcIso } from "./clock";
import { drivers, SITE_URL } from "./drivers";
import { hmacSha256 } from "./hmac";
import { isPhone, normalizePhone } from "../lib/format";
import { T } from "../lib/lang";
import { calculate, floorPrice, inspectPrice, riskMessage, taxNumber, withVat } from "./money";
import type {
  AccountingEvent, Amounts, Channel, Dashboard, DriverName, EventItem, EventOutcome, Feed, FeedProduct, HttpRequest,
  HttpResponse, Invoice, ListingState, MessageStatus, OrderData, OrderLine, OrderStatus, OrderSummary, PriceRisk,
} from "./types";

/**
 * The Laravel service of backend/ in the browser: same rules, same routes, same JSON.
 * Method names follow the PHP classes (StockService, OrderService, Outbox, ErpInbox …).
 */

export const RETRY_MINUTES = [2, 5, 15];
export const GIVE_UP_AFTER_HOURS = 48;
export const OFFLINE_AFTER_MINUTES = 3;
export const WEBHOOK_SECRET = "demo-secret";
const OFFLINE_BUFFER = 1;
const TOLERANCE_SECONDS = 300;
const PAGE_SIZE = 100;
const OPEN: OrderStatus[] = ["reserved", "shortage"];

export interface Listing {
  stock: number;
  price: number;
  syncedAt: number | null;
}

export interface Variant {
  id: number;
  sku: string;
  codes: Record<DriverName, string>;
  siteId: string;
  productCode: string;
  title: string;
  category: string;
  color: string;
  size: string;
  image: string;
  price: number;
  cost: number;
  onHand: number;
  reserved: number;
  stockSequence: number;
  countSequence: number;
  priceSequence: number;
  createdAt: number;
  updatedAt: number;
  listings: { site: Listing; torob: Listing };
}

export interface Order {
  id: number;
  uuid: string;
  number: string;
  key: string;
  requestHash: string;
  status: OrderStatus;
  total: number;
  customer: OrderData["customer"];
  items: { id: number; variant: Variant; quantity: number; unitPrice: number; discount: number }[];
  invoiceRequestedAt: number | null;
  erpInvoice: string | null;
  createdAt: number;
}

export interface Message {
  id: number;
  channel: Channel;
  subject: string;
  status: MessageStatus;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
  lastError: string | null;
}

interface Hold {
  id: number;
  variant: Variant;
  currentPrice: number;
  proposedPrice: number;
  risk: PriceRisk;
  status: "waiting" | "approved" | "rejected";
}

export type Send = (request: HttpRequest, channel: Channel) => Promise<HttpResponse>;

/** Error texts are read when the page loads, so that both languages know them. */
const SAYS = {
  signature: T("The request signature is not valid.", "امضای درخواست معتبر نیست."),
  phone: T("Enter a mobile number with its country code, such as +1 202 555 0123.", "شمارهٔ موبایل باید ۱۱ رقم باشد و با ۰۹ شروع شود."),
  keyReused: T("This key has already been used for another order.", "این شناسه قبلاً برای سفارش دیگری استفاده شده است."),
  totalChanged: T("The price has changed. Please review the new total and confirm again.", "قیمت عوض شده است. لطفاً مبلغ جدید را ببینید و دوباره تأیید کنید."),
  alreadyInvoiced: T("This order has already been invoiced. Record a sales return in the accounting software instead.", "فاکتور این سفارش صادر شده است. باید در نرم‌افزار حسابداری «برگشت از فروش» ثبت شود."),
  invoiceInProgress: T("This order is being invoiced right now. Please try again in a few seconds.", "فاکتور این سفارش همین الان در حال ثبت است. چند ثانیهٔ دیگر دوباره امتحان کنید."),
  alreadyDecided: T("This price has already been approved or rejected.", "دربارهٔ این قیمت قبلاً تصمیم گرفته شده است."),
  notFound: T("Item not found.", "این کالا پیدا نشد."),
};

class ApiError extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(String(body.message ?? body.error));
  }

  static rule(status: number, code: string, message: string, context: Record<string, unknown> = {}): ApiError {
    return new ApiError(status, { code, message, ...context });
  }
}

/** The other side cannot answer now. The same message may well work later. */
class ChannelUnavailable extends Error {}

export class Shop {
  driver: DriverName = "holoo";
  readonly variants: Variant[] = [];
  readonly orders: Order[] = [];
  messages: Message[] = [];
  readonly holds: Hold[] = [];
  lastSeen: number | null = null;
  private readonly unmapped = new Map<string, number>();
  private readonly events = new Set<string>();
  private readonly movements = new Set<string>();
  private lastId = 0;

  constructor(private readonly now: () => number, private readonly random: () => number = Math.random) {}

  // --- HTTP --------------------------------------------------------------------

  handle(request: HttpRequest): HttpResponse {
    try {
      return this.route(request);
    } catch (error) {
      if (error instanceof ApiError) return { status: error.status, body: error.body };
      throw error;
    }
  }

  private route({ method, path, headers = {}, body }: HttpRequest): HttpResponse {
    const input = (body ?? {}) as Record<string, unknown>;
    const [, resource, id = "", action = ""] = path.split("/").filter(Boolean);

    switch (`${method} ${resource}${action && `/${action}`}`) {
      case "POST webhooks":
        return this.accountingWebhook(headers, input as unknown as AccountingEvent);
      case "POST orders":
        return this.storeOrder(headers, input as unknown as OrderData);
      case "GET orders/invoice":
        return { status: 200, body: this.invoice(this.order(id)) };
      case "POST orders/cancel":
        return { status: 200, body: this.summary(this.cancel(this.order(id))) };
      case "PUT variants/price":
        return this.updatePrice(this.variant(decodeURIComponent(id)), Number(input.price));
      case "POST price-holds/decision":
        return { status: 200, body: this.decide(Number(id), input.approve === true) };
      case "GET dashboard":
        return { status: 200, body: this.dashboard() };
      case "POST mismatches":
        return { status: 202, body: { queued: this.repair() } };
      case "POST messages/retry":
        return { status: 202, body: this.retry(Number(id)) };
      case "POST v3":
        return { status: 200, body: this.feed(input) };
      default:
        return { status: 404, body: { message: "Not Found" } };
    }
  }

  private accountingWebhook(headers: Record<string, string>, event: AccountingEvent): HttpResponse {
    const [, time = "0", signature = ""] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(headers["X-Sync-Signature"] ?? "") ?? [];
    const isFresh = Math.abs(this.now() / 1000 - Number(time)) <= TOLERANCE_SECONDS;

    if (!isFresh || signature !== hmacSha256(WEBHOOK_SECRET, `${time}.${JSON.stringify(event)}`)) {
      throw ApiError.rule(401, "INVALID_SIGNATURE", SAYS.signature);
    }

    this.lastSeen = this.now();
    const result: EventOutcome = event.type === "heartbeat" ? { outcome: "alive" } : this.receive(event);

    // Hearing from the shop means its line is up, so waiting invoices can go now. They go
    // after this event, because it may say that their last pair was sold at the counter.
    this.wake("erp");

    return { status: result.outcome === "applied" ? 202 : 200, body: result };
  }

  private storeOrder(headers: Record<string, string>, data: OrderData): HttpResponse {
    if (!isPhone(data.customer.phone)) {
      const message = SAYS.phone;
      throw new ApiError(422, { message, errors: { "customer.phone": [message] } });
    }

    const customer = { ...data.customer, phone: normalizePhone(data.customer.phone) };
    const { order, created } = this.place({ ...data, customer }, headers["Idempotency-Key"]);
    return { status: created ? 201 : 200, body: this.summary(order) };
  }

  private updatePrice(variant: Variant, price: number): HttpResponse {
    const hold = this.propose(variant, price);

    if (hold) {
      throw ApiError.rule(422, "PRICE_HELD", riskMessage[hold.risk], {
        hold_id: hold.id, risk: hold.risk, current_price: hold.currentPrice, proposed_price: hold.proposedPrice,
      });
    }

    return { status: 202, body: { sku: variant.sku, price: variant.price, final_price: withVat(variant.price) } };
  }

  private summary(order: Order): OrderSummary {
    return { number: order.number, status: order.status, total: order.total };
  }

  // --- Stock ---------------------------------------------------------------------

  available(variant: Variant): number {
    return Math.max(0, variant.onHand - variant.reserved - this.heldBack());
  }

  private heldBack(): number {
    return this.isDown() ? OFFLINE_BUFFER : 0;
  }

  isDown(): boolean {
    return this.lastSeen !== null && this.lastSeen < this.now() - OFFLINE_AFTER_MINUTES * MINUTE;
  }

  private ship(variant: Variant, quantity: number, reference: string): void {
    if (this.move(variant, -quantity, "online_sale", reference)) {
      variant.reserved -= quantity;
      this.announce(variant);
    }
  }

  private shopMovement(variant: Variant, change: number, reference: string, sequence: number): boolean {
    // A later stock count has this movement in it already.
    if (sequence <= variant.countSequence) return false;

    variant.stockSequence = Math.max(variant.stockSequence, sequence);
    return this.move(variant, change, change < 0 ? "shop_sale" : "shop_return", reference);
  }

  /** A count that was taken before a sale but arrives after it would bring the sold pair back. */
  private count(variant: Variant, onHand: number, reference: string, sequence: number): boolean {
    if (sequence <= variant.stockSequence) return false;

    variant.stockSequence = sequence;
    variant.countSequence = sequence;
    return onHand === variant.onHand || this.move(variant, onHand - variant.onHand, "count", reference);
  }

  /** Returns false when this exact movement is already in the ledger. */
  private move(variant: Variant, change: number, reason: string, reference: string): boolean {
    const key = `${variant.id}:${reason}:${reference}`;
    if (this.movements.has(key)) return false;

    this.movements.add(key);
    variant.onHand += change;
    this.announce(variant);
    return true;
  }

  private announce(variant: Variant): void {
    variant.updatedAt = this.now();
    this.push("site", variant.sku);
    this.push("torob", variant.sku);
  }

  // --- Orders ----------------------------------------------------------------------

  private place(data: OrderData, key: string, paid = false): { order: Order; created: boolean } {
    const requestHash = JSON.stringify(data);
    const existing = this.orders.find((order) => order.key === key);

    if (existing) {
      if (paid || existing.requestHash === requestHash) return { order: existing, created: false };
      throw ApiError.rule(422, "IDEMPOTENCY_KEY_REUSED", SAYS.keyReused);
    }

    const lines = data.items.map((line): [Variant, OrderLine] => [this.variant(line.sku), line]);
    const missing = paid ? undefined : lines.find(([variant, line]) => this.available(variant) < line.quantity)?.[0];
    if (missing) throw this.outOfStock(missing);

    const items = lines.map(([variant, line]) => ({
      id: this.nextId(), variant, quantity: line.quantity, unitPrice: line.unit_price ?? variant.price, discount: line.discount ?? 0,
    }));
    const total = this.amounts(items).total;

    if (data.expected_total !== undefined && data.expected_total !== total) {
      throw ApiError.rule(409, "TOTAL_CHANGED", SAYS.totalChanged, { current_total: total });
    }

    const order: Order = {
      id: this.nextId(), uuid: this.uuid(), number: `R-${this.code(8)}`, key, requestHash, status: "reserved", total,
      customer: data.customer, items, invoiceRequestedAt: null, erpInvoice: null, createdAt: this.now(),
    };
    this.orders.push(order);

    for (const { variant, quantity } of items) {
      variant.reserved += quantity;
      this.announce(variant);
    }

    order.status = this.isCovered(order) ? "reserved" : "shortage";
    if (order.status === "reserved") this.push("erp", order.number);

    return { order, created: true };
  }

  /** The accounting software accepted the invoice, so the reserved pairs leave the shelf. */
  private confirmInvoice(order: Order, invoice: string): void {
    if (!OPEN.includes(order.status)) return;

    order.status = "invoiced";
    order.erpInvoice = invoice;
    order.items.forEach((item) => this.ship(item.variant, item.quantity, order.number));
  }

  private cancel(order: Order): Order {
    if (order.status === "cancelled") return order;

    if (order.status === "invoiced") {
      throw ApiError.rule(409, "ALREADY_INVOICED", SAYS.alreadyInvoiced);
    }

    if (!this.recall("erp", order.number)) {
      throw ApiError.rule(409, "INVOICE_IN_PROGRESS", SAYS.invoiceInProgress);
    }

    order.status = "cancelled";

    for (const { variant, quantity } of order.items) {
      variant.reserved -= quantity;
      this.announce(variant);
      this.review(variant);
    }

    return order;
  }

  /**
   * While the shop is offline, the shop and the site can both sell the last pair. The oldest
   * orders get the stock; a newer one waits for a person and moves on if the stock comes back.
   */
  private review(variant: Variant): void {
    for (const order of this.orders.filter((one) => OPEN.includes(one.status) && one.items.some((item) => item.variant === variant))) {
      const covered = this.isCovered(order);

      if (!covered && order.status === "reserved" && this.recall("erp", order.number)) {
        order.status = "shortage";
      } else if (covered && order.status === "shortage") {
        order.status = "reserved";
        this.push("erp", order.number);
      }
    }
  }

  /** Is there enough on the shelf for this order and every open order before it? */
  private isCovered(order: Order): boolean {
    const before = this.orders.filter((one) => one.id <= order.id && OPEN.includes(one.status)).flatMap((one) => one.items);

    return order.items.every(({ variant }) =>
      variant.onHand >= before.filter((item) => item.variant === variant).reduce((sum, item) => sum + item.quantity, 0));
  }

  private amounts(items: Order["items"]): Amounts & { lines: Amounts[] } {
    return calculate(items.map((item) => ({ unit_price: item.unitPrice, quantity: item.quantity, discount: item.discount })));
  }

  private invoice(order: Order): Invoice {
    const { lines, ...totals } = this.amounts(order.items);

    return {
      ...this.summary(order),
      tax_number: taxNumber("A00000", order.createdAt, order.id),
      issued_at: tehranIso(order.createdAt),
      erp_invoice: order.erpInvoice,
      seller: T("Harbor Shoes (sample store)", "کفش رهسپار (فروشگاه نمونه)"),
      customer: { name: order.customer.name, phone: order.customer.phone, address: order.customer.address ?? null },
      vat_percent: 10,
      lines: order.items.map((item, row) => ({
        sku: item.variant.sku, title: this.title(item.variant), quantity: item.quantity, unit_price: item.unitPrice, ...lines[row],
      })),
      totals,
    };
  }

  // --- Prices ------------------------------------------------------------------------

  /** Returns the hold when the price looks wrong; the old price then stays everywhere. */
  private propose(variant: Variant, price: number): Hold | null {
    const risk = inspectPrice(variant.price, price, variant.cost);

    if (risk === null) {
      this.applyPrice(variant, price);
      return null;
    }

    const hold: Hold = { id: this.nextId(), variant, currentPrice: variant.price, proposedPrice: price, risk, status: "waiting" };
    this.holds.push(hold);
    return hold;
  }

  private decide(id: number, approve: boolean): { hold_id: number; status: Hold["status"] } {
    const hold = this.holds.find((one) => one.id === id);

    if (hold?.status !== "waiting") throw ApiError.rule(409, "ALREADY_DECIDED", SAYS.alreadyDecided);

    hold.status = approve ? "approved" : "rejected";
    if (approve) this.applyPrice(hold.variant, hold.proposedPrice);
    return { hold_id: hold.id, status: hold.status };
  }

  private applyPrice(variant: Variant, price: number): void {
    if (variant.price === price) return;
    variant.price = price;
    this.announce(variant);
  }

  // --- Events from the accounting software ---------------------------------------------

  private receive(event: AccountingEvent): EventOutcome {
    const { event_id = "", sequence = 0, reference = "", items = [] } = event;
    const key = `${this.driver}:${event_id}`;

    if (this.events.has(key)) return { outcome: "duplicate", unmapped: [], held: [] };
    this.events.add(key);

    if (this.isOwnInvoice(event)) return { outcome: "echo", unmapped: [], held: [] };

    const byCode = new Map<string, EventItem>();
    for (const item of items) {
      byCode.set(item.code, { ...item, quantity: (byCode.get(item.code)?.quantity ?? 0) + (item.quantity ?? 0) });
    }

    const known = this.variants.filter((variant) => byCode.has(variant.codes[this.driver]));
    const held: number[] = [];
    let applied = false;

    for (const variant of known) {
      const item = byCode.get(variant.codes[this.driver])!;

      if (event.type === "price.changed") {
        if (sequence > variant.priceSequence) {
          variant.priceSequence = sequence;
          const hold = this.propose(variant, item.price!);
          if (hold) held.push(hold.id);
          applied = true;
        }
        continue;
      }

      const changed =
        event.type === "stock.counted" ? this.count(variant, item.on_hand!, reference, sequence)
        : event.type === "invoice.returned" ? this.shopMovement(variant, item.quantity!, reference, sequence)
        : this.shopMovement(variant, -item.quantity!, reference, sequence);

      applied ||= changed;
      this.review(variant);
    }

    // One unknown code must not stop the rest of the invoice.
    const unmapped = [...byCode.keys()].filter((code) => !known.some((variant) => variant.codes[this.driver] === code));
    unmapped.forEach((code) => this.unmapped.set(code, (this.unmapped.get(code) ?? 0) + 1));

    return { outcome: applied ? "applied" : unmapped.length === 0 ? "stale" : "unmapped", unmapped, held };
  }

  /** An online order comes back as a new invoice and must not lower the stock twice. */
  private isOwnInvoice(event: AccountingEvent): boolean {
    const order = this.orders.find((one) => one.number === event.external_ref);
    if (!order || event.type !== "invoice.created") return false;

    if (order.status === "cancelled") {
      order.erpInvoice = event.reference ?? null;
      return false;
    }

    this.confirmInvoice(order, event.reference ?? "");
    return true;
  }

  // --- Outbox --------------------------------------------------------------------------

  /** A message names an item, not a number: the latest stock is read when it is sent. */
  push(channel: Channel, subject: string): void {
    if (this.waiting(channel).some((message) => message.subject === subject)) return;

    const now = this.now();
    this.messages.push({ id: this.nextId(), channel, subject, status: "pending", attempts: 0, nextAttemptAt: now, createdAt: now, lastError: null });

    const finished = this.messages.filter((message) => message.status === "delivered" || message.status === "superseded");
    if (finished.length > 150) this.messages = this.messages.filter((message) => !finished.slice(0, 50).includes(message));
  }

  /** Sends what is due on one channel. Returns false when there is nothing to do or the line is dead. */
  async deliver(channel: Channel, send: Send): Promise<boolean> {
    const batch = this.claim(channel);
    if (batch.length === 0) return false;

    try {
      const call: Send = async (request, to) => {
        const response = await send(request, to);
        if (response.status >= 500 || [401, 403, 408, 425, 429].includes(response.status)) throw new ChannelUnavailable(`HTTP ${response.status}`);
        return response;
      };

      const refused = channel === "erp" ? await this.sendInvoices(batch, call) : channel === "site" ? await this.updateSite(batch, call) : await this.notifyTorob(batch, call);
      this.settle(batch, refused);
      return true;
    } catch (error) {
      if (!(error instanceof ChannelUnavailable)) throw error;
      this.retryLater(batch, error.message);
      return false;
    }
  }

  hasDue(channel: Channel): boolean {
    return this.waiting(channel).some((message) => message.nextAttemptAt <= this.now());
  }

  private claim(channel: Channel): Message[] {
    const due = this.waiting(channel).filter((message) => message.nextAttemptAt <= this.now()).slice(0, channel === "erp" ? 1 : 100);

    due.forEach((message) => {
      message.status = "sending";
      message.attempts += 1;
    });

    return due;
  }

  private settle(batch: Message[], refused: Map<string, string>): void {
    for (const message of batch) {
      message.lastError = refused.get(message.subject) ?? null;
      message.status = message.lastError === null ? "delivered" : "dead";
      if (message.lastError !== null) continue;

      // An older failure of the same item is settled by a newer success.
      this.messages.filter((one) => one.channel === message.channel && one.subject === message.subject && one.status === "dead")
        .forEach((one) => { one.status = "superseded"; });
    }
  }

  private retryLater(batch: Message[], error: string): void {
    for (const message of batch) {
      message.lastError = error;

      if (message.createdAt < this.now() - GIVE_UP_AFTER_HOURS * 60 * MINUTE) {
        message.status = "dead";
      } else {
        this.requeue(message, RETRY_MINUTES[Math.min(message.attempts, RETRY_MINUTES.length) - 1]);
      }
    }
  }

  private requeue(message: Message, minutes: number): void {
    // The item may have changed again meanwhile; that newer message is already waiting.
    const newer = this.waiting(message.channel).some((one) => one.subject === message.subject);
    message.status = newer ? "superseded" : "pending";
    message.nextAttemptAt = this.now() + minutes * MINUTE;
  }

  /** The other side answers again, so nobody has to sit out the rest of the wait. */
  private wake(channel: Channel): void {
    this.waiting(channel).forEach((message) => { message.nextAttemptAt = Math.min(message.nextAttemptAt, this.now()); });
  }

  private retry(id: number): { id: number; status: MessageStatus } {
    const message = this.messages.find((one) => one.id === id);
    if (!message || !["dead", "pending"].includes(message.status)) throw new ApiError(409, { message: "Conflict" });

    message.status = "sending";
    message.attempts = 0;
    message.createdAt = this.now();
    this.requeue(message, 0);
    return { id, status: message.status };
  }

  /** Takes back a message that has not left yet. False means it is on its way right now. */
  private recall(channel: Channel, subject: string): boolean {
    this.waiting(channel).filter((message) => message.subject === subject).forEach((message) => { message.status = "superseded"; });
    return !this.messages.some((message) => message.channel === channel && message.subject === subject && message.status === "sending");
  }

  private waiting(channel: Channel): Message[] {
    return this.messages.filter((message) => message.channel === channel && message.status === "pending");
  }

  // --- Gateways ------------------------------------------------------------------------

  private async sendInvoices(batch: Message[], send: Send): Promise<Map<string, string>> {
    const refused = new Map<string, string>();
    const driver = drivers[this.driver];

    for (const order of this.orders.filter((one) => one.status === "reserved" && batch.some((message) => message.subject === one.number))) {
      const amounts = this.amounts(order.items);
      const askedBefore = order.invoiceRequestedAt !== null;

      // Saved before sending. If the answer is lost, the next attempt must first look
      // whether the invoice is already in the books, or the customer is billed twice.
      order.invoiceRequestedAt = this.now();

      const search = askedBefore ? driver.findInvoice?.(order) : undefined;
      const found = search ? driver.foundNumber((await send(search, "erp")).body, order, amounts) : null;
      const answer = found ?? driver.invoiceNumber(await send(driver.createInvoice(order, amounts), "erp"));

      if (typeof answer === "string") this.confirmInvoice(order, answer);
      else refused.set(order.number, answer.refused);
    }

    this.lastSeen = this.now();
    return refused;
  }

  private async updateSite(batch: Message[], send: Send): Promise<Map<string, string>> {
    const products = new Map<string, Variant[]>();

    for (const variant of this.named(batch)) {
      const [product] = variant.siteId.split(":");
      products.set(product, [...(products.get(product) ?? []), variant]);
    }

    for (const [product, variants] of products) {
      const rows = variants.map((variant) => ({ variant, stock: this.available(variant), price: withVat(variant.price) }));

      await send({
        method: "POST",
        path: `${SITE_URL}/wp-json/wc/v3/products/${product}/variations/batch`,
        headers: { Authorization: "Basic ••••••" },
        // Absolute numbers, so sending the same message twice changes nothing.
        body: { update: rows.map(({ variant, stock, price }) => ({ id: Number(variant.siteId.split(":")[1]), manage_stock: true, stock_quantity: stock, regular_price: String(price / 10) })) },
      }, "site");

      rows.forEach(({ variant, stock, price }) => { variant.listings.site = { stock, price, syncedAt: this.now() }; });
    }

    return new Map();
  }

  /** Torob only hears which pages changed. It then reads the new values from our feed. */
  private async notifyTorob(batch: Message[], send: Send): Promise<Map<string, string>> {
    await send({
      method: "POST",
      path: "https://api.torob.com/update/webhook/v1/",
      headers: { Authorization: "Bearer ••••••" },
      body: { items: this.named(batch).map((variant) => ({ page_url: this.url(variant), page_unique: variant.sku })) },
    }, "torob");

    return new Map();
  }

  private named(batch: Message[]): Variant[] {
    return this.variants.filter((variant) => batch.some((message) => message.subject === variant.sku));
  }

  // --- Torob feed --------------------------------------------------------------------------

  private feed(input: Record<string, unknown>): Feed {
    const { page_uniques: uniques, sort, page } = input;

    if (Array.isArray(uniques)) {
      if (uniques.length === 0 || uniques.length > PAGE_SIZE) throw new ApiError(400, { error: "the list must have 1 to 100 items" });
      const variants = this.variants.filter((variant) => uniques.includes(variant.sku));
      return this.feedPage(variants, { current_page: 1, total: variants.length, max_pages: 1, next_cursor: null });
    }

    // The specification forbids default values: a missing parameter is an error.
    const by = ({ date_added_desc: "createdAt", date_updated_desc: "updatedAt", product_id_desc: "id" } as const)[String(sort)];
    if (sort === undefined) throw new ApiError(400, { error: "sort parameter is not provided" });
    if (by === undefined) throw new ApiError(400, { error: "sort parameter is not valid" });

    const sorted = [...this.variants].sort((a, b) => b[by] - a[by] || b.id - a.id);

    if (page === undefined) {
      // Twenty shoes fit on one page, so the cursor of the real API never comes up here.
      if (by === "id") return this.feedPage(sorted, { total: null, max_pages: null, next_cursor: null });
      throw new ApiError(400, { error: "page parameter is not provided" });
    }

    if (!Number.isInteger(page) || Number(page) < 1) throw new ApiError(400, { error: "page parameter is not valid" });

    const from = (Number(page) - 1) * PAGE_SIZE;

    return this.feedPage(sorted.slice(from, from + PAGE_SIZE), {
      current_page: Number(page), total: sorted.length, max_pages: Math.max(1, Math.ceil(sorted.length / PAGE_SIZE)), next_cursor: null,
    });
  }

  private feedPage(variants: Variant[], paging: Pick<Feed, "current_page" | "total" | "max_pages" | "next_cursor">): Feed {
    // Torob has read these values now, so this is what it will show.
    variants.forEach((variant) => {
      variant.listings.torob = { stock: this.available(variant), price: withVat(variant.price), syncedAt: this.now() };
    });

    return { api_version: "torob_api_v3", ...paging, products: variants.map((variant) => this.feedProduct(variant)) };
  }

  /** The first page of the feed for people to look at. Torob has not read anything yet. */
  feedPreview(): Feed {
    const products = [...this.variants].reverse().map((variant) => this.feedProduct(variant));
    return { api_version: "torob_api_v3", current_page: 1, total: products.length, max_pages: 1, next_cursor: null, products };
  }

  private feedProduct(variant: Variant): FeedProduct {
    const available = this.available(variant) > 0;

    return {
      page_unique: variant.sku,
      page_url: this.url(variant),
      product_group_id: variant.productCode,
      title: this.title(variant),
      // Whole Toman, and 0 when it cannot be bought.
      current_price: available ? Math.floor(withVat(variant.price) / 10) : 0,
      availability: available,
      category_name: variant.category,
      image_links: [`${SITE_URL}/images/${variant.image}`],
      spec: { [T("Color", "رنگ")]: variant.color, [T("Size", "سایز")]: variant.size },
      date_added: tehranIso(variant.createdAt),
      date_updated: tehranIso(variant.updatedAt),
    };
  }

  // --- Mismatches and dashboard ---------------------------------------------------------------

  /** Torob shows only "available or not" and the price; the site shows the number too. */
  private shows(channel: "site" | "torob", variant: Variant): boolean {
    const listing = variant.listings[channel];
    const available = this.available(variant);
    const stock = channel === "torob" ? listing.stock > 0 === available > 0 : listing.stock === available;

    return stock && (listing.price === withVat(variant.price) || (channel === "torob" && available === 0));
  }

  repair(): number {
    let queued = 0;

    for (const variant of this.variants) {
      for (const channel of ["site", "torob"] as const) {
        const refused = this.messages.some((message) => message.status === "dead" && message.channel === channel && message.subject === variant.sku);

        if (!refused && !this.shows(channel, variant)) {
          this.push(channel, variant.sku);
          queued++;
        }
      }
    }

    return queued;
  }

  dashboard(): Dashboard {
    const listing = (variant: Variant, channel: "site" | "torob") => {
      const { stock, price, syncedAt } = variant.listings[channel];
      const isQueued = this.messages.some((message) => message.channel === channel && message.subject === variant.sku && ["pending", "sending"].includes(message.status));
      const state: ListingState = isQueued ? "queued" : this.shows(channel, variant) ? "synced" : "mismatch";

      return { stock, price, synced_at: syncedAt === null ? null : tehranIso(syncedAt), state };
    };

    return {
      accounting: { driver: this.driver, online: !this.isDown(), last_seen_at: this.lastSeen === null ? null : tehranIso(this.lastSeen) },
      variants: this.variants.map((variant) => ({
        sku: variant.sku, erp_code: variant.codes[this.driver], title: variant.title, color: variant.color, size: variant.size, image: variant.image,
        on_hand: variant.onHand, reserved: variant.reserved, held_back: this.heldBack(), available: this.available(variant),
        price: variant.price, final_price: withVat(variant.price), floor_price: withVat(floorPrice(variant.cost)),
        channels: { site: listing(variant, "site"), torob: listing(variant, "torob") },
      })),
      orders: this.orders.slice(-20).reverse().map((order) => ({
        number: order.number, customer_name: order.customer.name, status: order.status, total: order.total, erp_invoice: order.erpInvoice, created_at: utcIso(order.createdAt),
      })),
      messages: this.messages.slice(-30).reverse().map((message) => ({
        id: message.id, channel: message.channel, subject: message.subject, status: message.status, attempts: message.attempts,
        next_attempt_at: utcIso(message.nextAttemptAt), last_error: message.lastError,
      })),
      price_holds: this.holds.filter((hold) => hold.status === "waiting").map((hold) => ({
        id: hold.id, sku: hold.variant.sku, current_price: hold.currentPrice, proposed_price: hold.proposedPrice, risk: hold.risk,
      })),
      unmapped_codes: [...this.unmapped].map(([code, seen]) => ({ code, seen })),
    };
  }

  // --- For another language ------------------------------------------------------------------

  /** Everything that has happened, as plain data. */
  save() {
    return {
      driver: this.driver, lastSeen: this.lastSeen, lastId: this.lastId, messages: this.messages,
      unmapped: [...this.unmapped], events: [...this.events], movements: [...this.movements], variants: this.variants,
      orders: this.orders.map((order) => ({ ...order, items: order.items.map((item) => ({ ...item, variant: item.variant.sku })) })),
      holds: this.holds.map((hold) => ({ ...hold, variant: hold.variant.sku })),
    };
  }

  load(saved: ReturnType<Shop["save"]>): void {
    this.driver = saved.driver;
    this.lastSeen = saved.lastSeen;
    this.lastId = saved.lastId;
    // Names and codes belong to the language, so the new page keeps its own.
    saved.variants.forEach((old) => {
      const variant = this.variant(old.sku);
      const { codes, title, category, color } = variant;
      Object.assign(variant, old, { codes, title, category, color });
    });
    this.orders.splice(0, Infinity, ...saved.orders.map((order) => ({ ...order, items: order.items.map((item) => ({ ...item, variant: this.variant(item.variant) })) })));
    this.holds.splice(0, Infinity, ...saved.holds.map((hold) => ({ ...hold, variant: this.variant(hold.variant) })));
    // What was on its way when the page closed goes again; both sides recognise a repeat.
    this.messages = saved.messages.map((message) => (message.status === "sending" ? { ...message, status: "pending", nextAttemptAt: this.now() } : message));
    saved.unmapped.forEach(([code, seen]) => this.unmapped.set(code, seen));
    saved.events.forEach((event) => this.events.add(event));
    saved.movements.forEach((movement) => this.movements.add(movement));
  }

  /** Asking for these texts once lets old answers in the trace change language as well. */
  nameEverything(): void {
    this.variants.forEach((variant) => this.outOfStock(variant));
  }

  // --- Helpers -------------------------------------------------------------------------------

  variant(sku: string): Variant {
    const variant = this.variants.find((one) => one.sku === sku);
    if (!variant) throw new ApiError(422, { message: SAYS.notFound, errors: { "items.0.sku": [SAYS.notFound] } });
    return variant;
  }

  title(variant: Variant): string {
    return T(`${variant.title}, ${variant.color}, size ${variant.size}`, `${variant.title} ${variant.color} سایز ${variant.size}`);
  }

  private url(variant: Variant): string {
    return `${SITE_URL}/product/${variant.productCode}/?sku=${variant.sku}`;
  }

  private order(number: string): Order {
    const order = this.orders.find((one) => one.number === number);
    if (!order) throw new ApiError(404, { message: "Not Found" });
    return order;
  }

  private outOfStock(variant: Variant): ApiError {
    const others = this.variants.filter((one) => one.productCode === variant.productCode && one.color === variant.color && one !== variant && this.available(one) > 0);

    return ApiError.rule(409, "OUT_OF_STOCK", T(`${this.title(variant)}, sold out a moment ago.`, `«${this.title(variant)}» چند لحظه پیش تمام شد.`), {
      sku: variant.sku, available: this.available(variant), other_sizes: others.map((one) => one.size),
    });
  }

  private nextId(): number {
    this.lastId += 1;
    return this.lastId;
  }

  private code(length: number): string {
    return Array.from({ length }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(this.random() * 32)]).join("");
  }

  private uuid(): string {
    const hex = Array.from({ length: 32 }, (_, i) => (i === 12 ? "4" : Math.floor(this.random() * 16).toString(16))).join("");
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }
}
