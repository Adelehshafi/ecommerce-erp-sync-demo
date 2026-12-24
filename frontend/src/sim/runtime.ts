import { COMPETITORS, recallPastOrders, stockShelves } from "./catalog";
import { Clock, MINUTE, tehranIso } from "./clock";
import { hmacSha256 } from "./hmac";
import { counted, num } from "../lib/format";
import { T } from "../lib/lang";
import { calculate } from "./money";
import { Shop, WEBHOOK_SECRET, type Send } from "./shop";
import type {
  AccountingEvent, ApiFailure, Channel, Customer, Dashboard, DriverName, EventOutcome, Feed, HttpRequest, HttpResponse, Invoice, OrderSummary,
} from "./types";
import { World } from "./world";

export type Party = "shop" | "site" | "torob" | "panel";
export type Leg = "shop-hub" | "hub-shop" | "site-hub" | "hub-site" | "torob-hub" | "hub-torob";

/** One HTTP request with its answer, as the console lists it. */
export interface Exchange {
  id: number;
  at: string;
  direction: "in" | "out";
  party: Party;
  request: HttpRequest;
  response: HttpResponse;
  ms: number;
}

/** A request that is on its way right now, drawn as a moving label. */
export interface Flight {
  id: number;
  leg: Leg;
  label: string;
}

/** From a change in one place until all three places agree. */
export interface Journey {
  sku: string;
  startedAt: number;
  tookMs: number | null;
}

export interface Snapshot {
  dashboard: Dashboard;
  books: ReadonlyMap<string, number>;
  /** Sales that the shop could not report yet. */
  unreported: number;
  online: boolean;
  speed: number;
  flights: Flight[];
  exchanges: Exchange[];
  journey: Journey | null;
}

export interface OrderAnswer extends HttpResponse<OrderSummary | ApiFailure> {
  key: string;
}

export interface SavedRuntime {
  shop: ReturnType<Shop["save"]>;
  world: ReturnType<World["save"]>;
  exchanges: Exchange[];
  lastId: number;
  repairsItself: boolean;
  /** The time in the shop and on the wall when the page closed. */
  shopTime: number;
  realTime: number;
}

interface Forgery {
  secret?: string;
  signedAt?: number;
}

/** While the shop is cut off, one second on the page is one minute in the shop. */
const OUTAGE_SPEED = MINUTE / 1000;
/** Order attempts from one address before the guard in front of the website stops them. */
export const TRIES_PER_ADDRESS = 5;
const LATENCY: Record<Party, [number, number]> = { panel: [12, 30], shop: [240, 600], site: [180, 420], torob: [120, 380] };
const PLACES: Record<Channel, "shop" | "site" | "torob"> = { erp: "shop", site: "site", torob: "torob" };

const SAYS = { blocked: T("Too many order attempts from this address.", "از این نشانی بیش از حد سفارش فرستاده شده است.") };

const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

const changes = (count: number): string => T(counted(count, "change", ""), `تغییر ${num(count)} کالا`);

/** Moves the simulated shop through time and tells the page what happens. */
export class Runtime {
  readonly shop: Shop;
  readonly world: World;
  private flights: Flight[] = [];
  private exchanges: Exchange[] = [];
  private journey: Journey | null = null;
  private readonly busy = new Set<Channel>();
  private readonly listeners = new Set<() => void>();
  private snapshot: Snapshot | null = null;
  private lastId = 0;
  private minute: number;
  /** The wrong numbers of the first visit stay until somebody asks for a repair. */
  private repairsItself = false;

  constructor(readonly clock = new Clock(), private readonly flightMs = 650, private readonly random: () => number = Math.random) {
    const now = () => clock.now();
    this.shop = new Shop(now, random);
    this.world = new World(this.shop, now);
    stockShelves(this.shop, this.world, now());
    recallPastOrders(this.shop, this.world, clock, (event) => this.signed(event));
    this.shop.lastSeen = now();
    this.minute = Math.floor(now() / MINUTE);
  }

  // --- For React ------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Snapshot => {
    this.snapshot ??= {
      dashboard: this.shop.dashboard(), books: new Map(this.world.books), unreported: this.world.waiting.length, online: this.world.online,
      speed: this.clock.speed, flights: this.flights, exchanges: this.exchanges, journey: this.journey,
    };
    return this.snapshot;
  };

  /** Runs until the returned function is called. */
  start = (): (() => void) => {
    const timer = setInterval(() => this.tick(), 100);
    return () => clearInterval(timer);
  };

  tick(): void {
    const minute = Math.floor(this.clock.now() / MINUTE);

    if (minute !== this.minute) {
      this.minute = minute;
      // The bridge in the shop reports in, and sync:sweep looks for differences.
      if (this.world.online) this.shop.lastSeen = this.clock.now();
      if (this.repairsItself) this.shop.repair();
      this.changed();
    }

    this.pump();
  }

  // --- What a visitor can do -----------------------------------------------------------

  /** A sale at the counter. */
  async sell(sku: string): Promise<void> {
    if ((this.world.books.get(sku) ?? 0) < 1) return;
    this.follow(sku);
    await this.report(this.world.sell(sku), T("1 pair sold", "فروش ۱ جفت"));
  }

  /** Somebody corrects the stock in the accounting software. */
  async count(sku: string, onHand: number): Promise<void> {
    if (onHand < 0 || onHand === this.world.books.get(sku)) return;
    this.follow(sku);
    await this.report(this.world.count(sku, onHand), `${T("Stock", "موجودی")} ${num(onHand)}`);
  }

  /** A new price in the accounting software, in Rial before VAT. */
  async reprice(skus: string[], price: number): Promise<HttpResponse<EventOutcome> | null> {
    this.follow(skus[0]);
    return this.report(this.world.reprice(skus, price), T("New price", "قیمت تازه"));
  }

  /** A customer pays on the site. */
  async buy(items: { sku: string; quantity: number }[], customer: Customer, key: string = crypto.randomUUID()): Promise<OrderAnswer> {
    this.follow(items[0].sku);
    const total = calculate(items.map((item) => ({ unit_price: this.shop.variant(item.sku).price, quantity: item.quantity, discount: 0 }))).total;
    const response = await this.receive<OrderSummary | ApiFailure>("site", T("Order", "سفارش"), {
      method: "POST", path: "/api/orders", headers: { Authorization: "Bearer ••••••", "Idempotency-Key": key }, body: { items, customer, expected_total: total },
    });

    return { ...response, key };
  }

  async setLine(online: boolean): Promise<void> {
    if (online === this.world.online) return;
    this.world.online = online;
    this.clock.setSpeed(online ? 1 : OUTAGE_SPEED);
    this.repairsItself = true;
    this.changed();
    if (!online) return;

    // What happened in the shop goes first; only then do online invoices follow.
    const facts = this.world.waiting.splice(0);
    for (const event of facts) await this.fromShop(event, T("Delayed sale", "فروش عقب‌افتاده"));
    if (facts.length === 0) await this.fromShop({ type: "heartbeat" }, T("Back online", "دوباره وصل شد"));
    this.shop.repair();
    this.changed();
  }

  setDriver(driver: DriverName): void {
    this.shop.driver = driver;
    this.changed();
  }

  repair(): HttpResponse<{ queued: number }> {
    this.repairsItself = true;
    return this.panel({ method: "POST", path: "/api/mismatches/repair" });
  }

  retry = (id: number): HttpResponse => this.panel({ method: "POST", path: `/api/messages/${id}/retry` });

  cancel = (orderNumber: string): HttpResponse<OrderSummary | ApiFailure> => this.panel({ method: "POST", path: `/api/orders/${orderNumber}/cancel` });

  decide = (holdId: number, approve: boolean): HttpResponse => this.panel({ method: "POST", path: `/api/price-holds/${holdId}/decision`, body: { approve } });

  /** A price typed in the panel itself, in Rial before VAT. */
  setPrice = (sku: string, price: number): HttpResponse<ApiFailure | { final_price: number }> =>
    this.panel({ method: "PUT", path: `/api/variants/${sku}/price`, body: { price } });

  /** Reading changes nothing, so this one stays out of the console. */
  invoice = (orderNumber: string): Invoice => this.shop.handle({ method: "GET", path: `/api/orders/${orderNumber}/invoice` }).body as Invoice;

  feed = (): Feed => this.shop.feedPreview();

  /** Tells Torob about every shoe now and waits until its robot has read the list. */
  async syncTorob(): Promise<{ products: number; ms: number }> {
    const last = this.exchanges[0]?.id ?? 0;
    this.shop.variants.forEach((variant) => this.shop.push("torob", variant.sku));
    this.changed();
    this.pump();
    await this.until(() => this.exchanges.some((one) => one.id > last && one.party === "torob" && one.direction === "in"));

    const mine = this.exchanges.filter((one) => one.id > last && one.party === "torob");
    return { products: this.shop.variants.length, ms: mine.reduce((sum, one) => sum + one.ms, 0) };
  }

  competitor = (image: string): number => COMPETITORS[image];

  // --- For another language ------------------------------------------------------------------

  save = (): SavedRuntime => ({
    shop: this.shop.save(), world: this.world.save(), exchanges: this.exchanges.slice(0, 60), lastId: this.lastId, repairsItself: this.repairsItself,
    shopTime: this.clock.now(), realTime: Date.now(),
  });

  load(saved: SavedRuntime, reconnect = false): void {
    this.clock.travel(saved.shopTime + Date.now() - saved.realTime - this.clock.now());
    this.shop.load(saved.shop);
    this.world.load(saved.world);
    this.exchanges = saved.exchanges;
    this.lastId = saved.lastId;
    this.repairsItself = saved.repairsItself;
    this.clock.setSpeed(this.world.online ? 1 : OUTAGE_SPEED);
    this.changed();
    if (reconnect) void this.setLine(true);
  }

  clearExchanges = (): void => {
    this.exchanges = [];
    this.changed();
  };

  // --- For the scenarios ---------------------------------------------------------------------

  /** Sends one event from the shop, signed. A scenario may forge the signature or its time. */
  fromShop = (event: AccountingEvent, label: string, forge: Forgery = {}): Promise<HttpResponse<EventOutcome>> => this.receive("shop", label, this.signed(event, forge));

  /**
   * A script that hammers the order form. The guard is a rule of the web server in front of the
   * website, so it answers before the request reaches our service.
   */
  async knock(sku: string, address: string, attempt: number): Promise<HttpResponse> {
    const request: HttpRequest = {
      method: "POST", path: "/api/orders", headers: { "X-Forwarded-For": address, "Idempotency-Key": crypto.randomUUID() },
      body: { items: [{ sku, quantity: 1 }], customer: { name: "test", phone: "000" } },
    };
    const guard = attempt > TRIES_PER_ADDRESS ? { status: 403, body: { code: "BOT_BLOCKED", message: SAYS.blocked } } : undefined;
    return this.receive("site", T("Order?", "سفارش؟"), request, guard);
  }

  /** Resolves when a condition about the shop comes true. */
  async until(condition: () => boolean, limitMs = 20_000): Promise<void> {
    for (const deadline = Date.now() + limitMs; !condition();) {
      if (Date.now() > deadline) throw new Error("The shop did not get there in time.");
      await pause(Math.min(40, this.flightMs));
      if (this.flightMs === 0) this.tick();
    }
  }

  /** Resolves when nothing is on its way and every place shows this shoe correctly. */
  settled = (sku: string): Promise<void> => this.until(() => this.isSettled(sku));

  // --- Inside --------------------------------------------------------------------------------------

  private signed(event: AccountingEvent, forge: Forgery = {}): HttpRequest {
    const time = Math.floor((forge.signedAt ?? this.clock.now()) / 1000);
    const signature = hmacSha256(forge.secret ?? WEBHOOK_SECRET, `${time}.${JSON.stringify(event)}`);

    return { method: "POST", path: "/api/webhooks/accounting", headers: { "X-Sync-Signature": `t=${time},v1=${signature}` }, body: event };
  }

  private async report(event: AccountingEvent, label: string): Promise<HttpResponse<EventOutcome> | null> {
    if (this.world.online) return this.fromShop(event, label);
    this.world.waiting.push(event);
    this.changed();
    return null;
  }

  private async receive<T>(party: "shop" | "site" | "torob", label: string, request: HttpRequest, guard?: HttpResponse): Promise<HttpResponse<T>> {
    const land = this.launch(`${party}-hub`, label);
    await pause(this.flightMs);
    const response = (guard ?? this.shop.handle(request)) as HttpResponse<T>;
    this.log("in", party, request, response, 18 + Math.round(this.random() * 42));
    land();
    this.pump();
    return response;
  }

  private panel<T>(request: HttpRequest): HttpResponse<T> {
    const response = this.shop.handle(request) as HttpResponse<T>;
    this.log("in", "panel", request, response);
    this.pump();
    return response;
  }

  private pump(): void {
    for (const channel of ["erp", "site", "torob"] as const) {
      if (this.busy.has(channel) || !this.shop.hasDue(channel)) continue;
      this.busy.add(channel);
      void this.drain(channel);
    }
  }

  /** One worker per channel, or an older number could arrive after a newer one. */
  private async drain(channel: Channel): Promise<void> {
    while (await this.shop.deliver(channel, this.send)) this.changed();
    this.busy.delete(channel);
    this.changed();
  }

  private send: Send = async (request, channel) => {
    const place = PLACES[channel];
    const land = this.launch(`hub-${place}`, this.labelFor(request, channel));
    await pause(this.flightMs);
    const response = this.world.answer(request);
    this.log("out", place, request, response, response.status === 504 ? 5000 : undefined);
    land();

    if (channel === "torob" && response.status === 200) void this.torobReads((request.body as { items: { page_unique: string }[] }).items.map((item) => item.page_unique));
    return response;
  };

  /** After our notice, Torob's robot comes back and reads the changed products. */
  private async torobReads(skus: string[]): Promise<void> {
    await this.receive("torob", T("Reading prices", "خواندن قیمت"), { method: "POST", path: "/torob_api/v3/products", headers: { "X-Torob-Token": "••••••", "X-Torob-Token-Version": "1" }, body: { page_uniques: skus } });
  }

  private labelFor(request: HttpRequest, channel: Channel): string {
    if (channel === "erp") return request.method === "GET" ? T("Invoice lookup", "جست‌وجوی فاکتور") : T("Invoice", "فاکتور");
    const body = request.body as { update?: { stock_quantity: number }[]; items?: unknown[] };
    if (body.update?.length === 1) return `${T("Stock", "موجودی")} ${num(body.update[0].stock_quantity)}`;
    return changes((body.update ?? body.items ?? []).length);
  }

  private launch(leg: Leg, label: string): () => void {
    const flight: Flight = { id: this.nextId(), leg, label };
    this.flights = [...this.flights, flight];
    this.changed();

    return () => {
      this.flights = this.flights.filter((one) => one !== flight);
      this.changed();
    };
  }

  private log(direction: Exchange["direction"], party: Party, request: HttpRequest, response: HttpResponse, ms?: number): void {
    const [from, to] = LATENCY[party];
    const exchange: Exchange = { id: this.nextId(), at: tehranIso(this.clock.now()), direction, party, request, response, ms: ms ?? Math.round(from + this.random() * (to - from)) };
    this.exchanges = [exchange, ...this.exchanges].slice(0, 200);
    this.changed();
  }

  private follow(sku: string): void {
    this.journey = { sku, startedAt: Date.now(), tookMs: null };
  }

  private isSettled(sku: string): boolean {
    const variant = this.shop.dashboard().variants.find((one) => one.sku === sku);
    return this.flights.length === 0 && variant?.channels.site.state === "synced" && variant.channels.torob.state === "synced"
      && this.world.books.get(sku) === variant.on_hand && this.world.waiting.length === 0;
  }

  private changed(): void {
    if (this.journey?.tookMs === null && this.isSettled(this.journey.sku)) this.journey = { ...this.journey, tookMs: Date.now() - this.journey.startedAt };
    this.snapshot = null;
    this.listeners.forEach((listener) => listener());
  }

  private nextId(): number {
    this.lastId += 1;
    return this.lastId;
  }
}
