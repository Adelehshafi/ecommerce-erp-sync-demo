import { comma, counted, localDigits, money, num } from "../lib/format";
import { T } from "../lib/lang";
import { MINUTE } from "./clock";
import * as legacy from "./legacy";
import { withVat } from "./money";
import { RETRY_MINUTES } from "./shop";
import { TRIES_PER_ADDRESS, type Runtime } from "./runtime";
import type { ApiFailure, Customer, OrderSummary } from "./types";

/** One line of the story, with the HTTP status when there is one and the time of the next attempt. */
export type Say = (text: string, status?: number, retryAt?: number) => void;

export interface Outcome {
  /** What the usual code did with the same input. */
  usual: string;
  /** What this service did. */
  here: string;
}

export interface Scenario {
  id: string;
  title: string;
  problem: string;
  /** The HTTP status it is about. */
  code: string;
  /** The shoe to watch while it runs. */
  sku: string;
  run(shop: Runtime, say: Say): Promise<Outcome>;
}

const pairs = (count: number): string => counted(count, "pair", "جفت");
const ali: Customer = { name: T("James Miller", "علی رضایی"), phone: T("+12025550142", "09500000002"), address: T("810 Madison Avenue, New York, NY 10065", "تهران، خیابان شریعتی، پلاک ۸۱۰") };
const sara: Customer = { name: T("Sofia Rossi", "سارا کریمی"), phone: T("+390612345678", "09500000003"), address: T("Via Roma 21, 20121 Milan", "اصفهان، خیابان حکیم نظامی، پلاک ۲۱") };

/** Puts the shelf in the state a scenario starts from, whatever was sold before. */
async function prepare(shop: Runtime, sku: string, stock: number, say: Say): Promise<void> {
  await shop.setLine(true);
  const { reserved } = shop.shop.variant(sku);

  if (shop.world.books.get(sku) !== stock + reserved) {
    say(T(`The stock was set to ${pairs(stock)} to start.`, `انبار برای شروع روی ${pairs(stock)} تنظیم شد.`));
    await shop.count(sku, stock + reserved);
  }

  shop.repair();
  await shop.settled(sku);
}

const UNKNOWN_CODE = T("800000F1-1788", "bBAHOw5m0000");
const attempts = (shop: Runtime, orderNumber: string): number => shop.shop.messages.find((message) => message.subject === orderNumber)?.attempts ?? 0;
const orderOf = (shop: Runtime, orderNumber: string) => shop.shop.orders.find((order) => order.number === orderNumber)!;

export const scenarios: Scenario[] = [
  {
    id: "race",
    code: "409",
    title: T("Two customers, one last pair", "تداخل خرید هم‌زمان آخرین موجودی"),
    problem: T("One pair is left, and two customers press “Pay” at the same moment.", "یک جفت مانده و دو مشتری در یک لحظه «پرداخت» را می‌زنند."),
    sku: "RAHSEPAR-WHT-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 1, say);
      say(T("One pair in size 42 is left. James and Sofia pay at the same time.", "یک جفت سایز ۴۲ مانده است. علی و سارا با هم پرداخت می‌کنند."));

      const line = [{ sku: this.sku, quantity: 1 }];
      const [first, second] = await Promise.all([shop.buy(line, ali), shop.buy(line, sara)]);
      say(T("James’s order was placed, and the pair was set aside for him.", "سفارش علی ثبت شد و کفش برای او کنار رفت."), first.status);

      const { other_sizes: sizes = [] } = second.body as ApiFailure;
      say(T(
        `Before paying, Sofia was told that this size had sold out and that these sizes were available: ${sizes.join(", ")}.`,
        `به سارا پیش از پرداخت گفته شد این سایز تمام شده و سایزهای ${sizes.map((size) => num(Number(size))).join(comma)} موجود است.`,
      ), second.status);

      await shop.settled(this.sku);
      say(T("James’s invoice was booked, and the website and Google Shopping now show the size as unavailable.", "فاکتور علی در حسابداری ثبت شد و سایت و ترب «ناموجود» شدند."));

      const usual = await legacy.sellLastPair(2);
      return {
        usual: T(
          `${counted(usual.sold, "order", "سفارش")} were placed for 1 pair, and the stock still read ${num(usual.stock)}, so nobody would notice.`,
          `${num(usual.sold)} سفارش برای ۱ جفت ثبت شد و عدد انبار ${num(usual.stock)} ماند؛ یعنی هیچ‌کس متوجه نمی‌شود.`,
        ),
        here: T("1 order was placed. The stock is 0, and the second customer was offered other sizes.", "۱ سفارش ثبت شد. موجودی ۰ است و به مشتری دوم سایز جایگزین پیشنهاد شد."),
      };
    },
  },
  {
    id: "outage",
    code: "504",
    title: T("Store internet outage", "قطعی اینترنت سرور فروشگاه فیزیکی"),
    problem: T("An online order comes in, but the store’s computer does not respond.", "سفارش آنلاین می‌رسد ولی کامپیوتر مغازه جواب نمی‌دهد."),
    sku: "RAHSEPAR-TAN-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 5, say);
      await shop.setLine(false);
      say(T("The store’s internet went down. From here on, each second counts as one minute.", "اینترنت مغازه قطع شد. از اینجا هر ثانیه، یک دقیقه حساب می‌شود."));

      const order = (await shop.buy([{ sku: this.sku, quantity: 1 }], ali)).body as OrderSummary;
      say(T(`Order ${order.number} was placed. The customer does not notice the outage.`, `سفارش ${order.number} ثبت شد. مشتری چیزی از قطعی نمی‌فهمد.`), 201);

      for (const [tries, minutes] of RETRY_MINUTES.slice(0, 2).entries()) {
        await shop.until(() => attempts(shop, order.number) > tries && !shop.getSnapshot().flights.length);
        say(T(`The invoice did not reach the store. Next attempt in ${num(minutes)} minutes.`, `فاکتور به مغازه نرسید. تلاش بعدی: ${num(minutes)} دقیقهٔ دیگر.`), 504);
        if (tries === 0) {
          await shop.until(() => shop.shop.isDown());
          say(T("The website temporarily stopped selling the last pair of each size because the store may have just sold it.", "سایت فروش آخرین جفتِ هر سایز را موقتاً بست، چون شاید همان لحظه در مغازه فروخته شده باشد."));
        }
      }

      await shop.until(() => attempts(shop, order.number) > 2 && !shop.getSnapshot().flights.length);
      say(T(
        `The third attempt failed too. The message is not thrown away; it is sent again every ${num(RETRY_MINUTES[2])} minutes.`,
        `تلاش سوم هم نرسید. پیام دور ریخته نمی‌شود و هر ${num(RETRY_MINUTES[2])} دقیقه دوباره می‌رود.`,
      ), 504);

      const left = Date.now();
      const usual = await legacy.sendInvoiceOnce(() => Promise.resolve(shop.world.answer({ method: "POST", path: "/invoices" }).status));
      await shop.until(() => Date.now() - left > 1200);
      say(T("The internet is back. The invoice went out immediately instead of waiting its turn.", "اینترنت وصل شد. فاکتور منتظر نوبت نماند و همان لحظه رفت."));
      await shop.setLine(true);
      await shop.until(() => orderOf(shop, order.number).status === "invoiced");
      await shop.settled(this.sku);
      const invoice = localDigits(orderOf(shop, order.number).erpInvoice ?? "");
      say(T(`Invoice ${invoice} was booked, and all three places match again.`, `فاکتور ${invoice} ثبت شد و هر سه عدد دوباره یکی است.`), 200);

      return {
        usual: T(
          `It tried once and booked ${counted(usual.invoices, "invoice", "فاکتور")}. The customer has paid, but the sale is missing from the books.`,
          `یک بار تلاش شد و ${num(usual.invoices)} فاکتور ثبت شد. پول گرفته شده ولی در حسابداری اثری از فروش نیست.`,
        ),
        here: T("No invoice was lost, and none was booked twice.", "هیچ فاکتوری گم نشد و دو بار هم ثبت نشد."),
      };
    },
  },
  {
    id: "duplicate",
    code: "200",
    title: T("Duplicate webhook", "درخواست تکراری وب‌هوک"),
    problem: T("Because of a slow network, the store’s software sends the same sale three times.", "نرم‌افزار مغازه یک فروش را به‌خاطر کندی شبکه سه بار می‌فرستد."),
    sku: "SAHEL-NVY-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 7, say);
      const before = shop.shop.variant(this.sku).onHand;
      const sale = shop.world.sell(this.sku);
      say(T(`One pair was sold in the store (invoice ${sale.reference}).`, `یک جفت در مغازه فروخته شد (فاکتور ${localDigits(sale.reference ?? "")}).`));

      for (const text of [T("First delivery: the stock went down by one pair.", "بار اول: موجودی یک جفت کم شد."), T("Second delivery: same ID, so nothing changed.", "بار دوم: همان شناسه است؛ چیزی کم نشد."), T("Third delivery: again, no effect.", "بار سوم: باز هم بی‌اثر.")]) {
        say(text, (await shop.fromShop(sale, T("1 pair sold", "فروش ۱ جفت"))).status);
      }

      await shop.settled(this.sku);
      const usual = legacy.receiveWebhook(before, 3);
      return {
        usual: T(`The stock went from ${num(before)} to ${num(usual.stock)} after a single sale!`, `موجودی از ${num(before)} به ${num(usual.stock)} رسید، با یک فروش!`),
        here: T(
          `The stock went from ${num(before)} to ${num(shop.shop.variant(this.sku).onHand)}. Repeats are answered with 200 so that the sender stops.`,
          `موجودی از ${num(before)} به ${num(shop.shop.variant(this.sku).onHand)} رسید. پاسخ تکرارها ۲۰۰ است تا فرستنده دست بردارد.`,
        ),
      };
    },
  },
  {
    id: "price",
    code: "422",
    title: T("A price that is far off", "اختلاف شدید قیمت با ترب"),
    problem: T("A zero is dropped, and the price becomes one tenth of what it should be.", "یک صفر جا می‌افتد و قیمت یک‌دهم می‌شود."),
    sku: "ALBORZ-BRN-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 2, say);
      shop.getSnapshot().dashboard.price_holds.filter((hold) => hold.sku === this.sku).forEach((hold) => shop.decide(hold.id, false));
      const { price } = shop.shop.variant(this.sku);
      const wrong = price / 10;
      say(T(`The price should be ${money(withVat(price))}, but ${money(withVat(wrong))} was entered.`, `قیمت باید ${money(withVat(price))} باشد، ولی ${money(withVat(wrong))} وارد شد.`));

      const answer = shop.setPrice(this.sku, wrong);
      const failure = answer.body as ApiFailure;
      say(failure.message, answer.status);
      await shop.settled(this.sku);
      say(T("The website and Google Shopping kept the old price. The manager decides: approve or reject it under “Queue and errors.”", "قیمت در سایت و ترب همان قبلی ماند. تصمیم با مدیر است؛ در بخش «صف و خطاها» تأیید یا رد کنید."));

      const usual = legacy.publishPrice(wrong);
      return {
        usual: T(
          `The website and Google Shopping showed ${money(usual.finalPrice)}, a loss of ${money(shop.shop.variant(this.sku).cost - wrong)} on every pair.`,
          `سایت و ترب ${money(usual.finalPrice)} نشان دادند؛ زیان هر جفت ${money(shop.shop.variant(this.sku).cost - wrong)}.`,
        ),
        here: T("The wrong price never left this system.", "قیمت اشتباه از این سامانه بیرون نرفت."),
      };
    },
  },
  {
    id: "twice",
    code: "504",
    title: T("Last pair sold both in the store and online", "فروش آخرین جفت، هم در مغازه و هم در سایت"),
    problem: T("During an outage, the salesperson and an online customer both take the last pair.", "وسط قطعی، فروشنده و مشتری آنلاین هر دو آخرین جفت را می‌برند."),
    sku: "ALBORZ-BRN-43",
    async run(shop, say) {
      await prepare(shop, this.sku, 1, say);
      await shop.setLine(false);
      say(T("The store’s internet went down with one last pair on the shelf.", "اینترنت مغازه قطع شد و آخرین جفت در قفسه است."));

      const order = (await shop.buy([{ sku: this.sku, quantity: 1 }], sara)).body as OrderSummary;
      say(T(`Sofia bought it on the website right away (${order.number}).`, `سارا همان لحظهٔ اول در سایت خرید (${order.number}).`), 201);
      await shop.sell(this.sku);
      say(T("The salesperson sold the same pair in the store, but that news has not arrived yet.", "فروشنده همان جفت را در مغازه فروخت؛ خبرش هنوز نرسیده است."));
      await shop.until(() => attempts(shop, order.number) > 1 && !shop.getSnapshot().flights.length);
      say(T("The internet is back. The store sale arrives first, and then it is the website invoice’s turn.", "اینترنت وصل شد. اول فروش مغازه می‌رسد و بعد نوبت فاکتور سایت است."));
      await shop.setLine(true);
      await shop.until(() => orderOf(shop, order.number).status !== "reserved");
      await shop.settled(this.sku);
      say(T("No pair is left for this order. No wrong invoice was issued, and the order was marked “Short on stock” so that you can contact the customer.", "برای این سفارش کفشی نمانده است. فاکتور اشتباه صادر نشد و سفارش علامت «کسری» گرفت تا با مشتری تماس بگیرید."));

      return {
        usual: T("The second invoice is booked as well, and the stock drops to −1. You find out from an unhappy customer.", `فاکتور دوم هم ثبت می‌شود و انبار به ${num(-1)} می‌رسد؛ خبرش را مشتری ناراضی می‌دهد.`),
        here: T("The shortage was caught right away: the oldest order gets the shoes, and the rest wait for your decision.", "کسری همان لحظه دیده شد: سفارش قدیمی‌تر کفش را می‌گیرد و بقیه منتظر تصمیم شما می‌مانند."),
      };
    },
  },
  {
    id: "late",
    code: "200",
    title: T("An old stock count that arrives late", "انبارگردانی قدیمی که دیر می‌رسد"),
    problem: T("A count taken before a sale arrives after it.", "عددی که پیش از فروش شمرده شده، بعد از فروش می‌رسد."),
    sku: "NEGIN-OLV-41",
    async run(shop, say) {
      await prepare(shop, this.sku, 3, say);
      const old = shop.world.event("stock.counted", `count-old-${Date.now()}`, [{ code: shop.world.code(this.sku), on_hand: 3 }]);
      say(T("The stock clerk counts 3 pairs, but the update is delayed.", "انباردار ۳ جفت می‌شمارد، ولی خبرش در راه می‌ماند."));
      await shop.sell(this.sku);
      say(T("Meanwhile, one pair is sold, leaving 2 in stock.", "در همین فاصله یک جفت فروخته می‌شود: موجودی ۲."), 202);
      const answer = await shop.fromShop(old, T("Old count", "شمارش قدیمی"));
      say(T("The old count arrived. Its sequence number is behind the sale, so it was ignored.", "شمارش قدیمی رسید. شمارهٔ ترتیبش از فروش عقب‌تر است و کنار گذاشته شد."), answer.status);
      await shop.settled(this.sku);

      return {
        usual: T(`The stock went back to ${num(legacy.applyCount(3).stock)}, and the sold pair reappeared on the website.`, `موجودی دوباره ${num(legacy.applyCount(3).stock)} شد و جفتِ فروخته‌شده به سایت برگشت.`),
        here: T(`The stock stayed at ${num(shop.shop.variant(this.sku).onHand)}.`, `موجودی ${num(shop.shop.variant(this.sku).onHand)} ماند.`),
      };
    },
  },
  {
    id: "forged",
    code: "401",
    title: T("Forged request", "درخواست جعلی"),
    problem: T("Someone outside the store pretends to be the accounting software.", "کسی بیرون از مغازه خودش را نرم‌افزار حسابداری جا می‌زند."),
    sku: "SAHEL-NVY-44",
    async run(shop, say) {
      await prepare(shop, this.sku, 4, say);
      const event = shop.world.event("stock.counted", "count-0", [{ code: shop.world.code(this.sku), on_hand: 0 }]);
      say(T("A request with a fake signature tries to set the stock to zero.", "درخواستی با امضای ساختگی می‌خواهد موجودی را صفر کند."), (await shop.fromShop(event, T("?", "؟"), { secret: "guess" })).status);
      say(T("A genuine but old request is sent again. The time is part of the signature, too.", "یک درخواستِ واقعی ولی قدیمی دوباره فرستاده می‌شود. زمان هم جزو امضاست."), (await shop.fromShop(event, T("?", "؟"), { signedAt: shop.clock.now() - 10 * MINUTE })).status);

      return {
        usual: T(
          `Anyone who knows the webhook address can set the stock to ${num(legacy.applyCount(0).stock)} and stop your sales.`,
          `هر کس نشانی وب‌هوک را بداند موجودی را ${num(legacy.applyCount(0).stock)} می‌کند و فروش می‌خوابد.`,
        ),
        here: T(`Both were rejected, and the stock stayed at ${num(shop.shop.variant(this.sku).onHand)}.`, `هر دو رد شد و موجودی ${num(shop.shop.variant(this.sku).onHand)} ماند.`),
      };
    },
  },
  {
    id: "unknown",
    code: "202",
    title: T("An item the website does not know", "کالایی که در سایت تعریف نشده"),
    problem: T("An invoice contains a known shoe and an unknown code.", "در یک فاکتور، کنار کفشِ شناخته‌شده یک کد تازه هم هست."),
    sku: "RAHSEPAR-WHT-43",
    async run(shop, say) {
      await prepare(shop, this.sku, 6, say);
      const sale = shop.world.sell(this.sku);
      const answer = await shop.fromShop({ ...sale, items: [...sale.items!, { code: UNKNOWN_CODE, quantity: 2 }] }, T("2 items sold", "فروش ۲ قلم"));
      say(T("The shoe sale was recorded, and the unknown code was added to the list of unmapped items.", "فروش کفش ثبت شد و کد ناشناس در فهرست «کالاهای بدون نگاشت» آمد."), answer.status);
      await shop.settled(this.sku);

      return {
        usual: T("The whole invoice is rejected with an error, and the shoe sale is never deducted from the stock.", "کل فاکتور با خطا رد می‌شود و فروش کفش هم از موجودی کم نمی‌شود."),
        here: T(
          `The shoe was deducted from the stock (${pairs(shop.shop.variant(this.sku).onHand)} left), and the new code is waiting to be set up.`,
          `کفش از موجودی کم شد (${pairs(shop.shop.variant(this.sku).onHand)} ماند) و کد تازه منتظر معرفی است.`,
        ),
      };
    },
  },
  {
    id: "limit",
    code: "429",
    title: T("The website asks us to slow down", "سایت می‌گوید آهسته‌تر"),
    problem: T("The online store’s API answers “too many requests” in the middle of an update.", "وسط به‌روزرسانی، وب‌سرویس سایت پاسخ «درخواست بیش از حد» می‌دهد."),
    sku: "SAHEL-NVY-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 7, say);
      shop.world.throttled = 1;
      await shop.sell(this.sku);
      say(T("One pair was sold in the store, and the website has to show the new number.", "یک جفت در مغازه فروخته شد و سایت باید عدد تازه را نشان بدهد."), 202);
      const update = () => shop.shop.messages.find((message) => message.channel === "site" && message.subject === this.sku && message.status === "pending" && message.attempts > 0);
      await shop.until(() => update() !== undefined);
      const stale = shop.shop.variant(this.sku).listings.site.stock;

      try {
        // Two minutes pass in six seconds.
        shop.clock.setSpeed(20);
        say(T("The website refused the update and asked for a pause of 2 minutes. The message stays in the queue.", "سایت خبر را نپذیرفت و ۲ دقیقه فرصت خواست. پیام در صف می‌ماند."), 429, update()!.nextAttemptAt);
        await shop.settled(this.sku);
      } finally {
        shop.clock.setSpeed(1);
      }
      say(T("The same message went out again and was accepted. It carries the latest number, so nothing is counted twice.", "همان پیام دوباره رفت و پذیرفته شد. عددِ آخر را می‌برد، پس چیزی دو بار حساب نمی‌شود."), 200);

      return {
        usual: T(`The update is lost, and the website keeps showing ${num(stale)} pairs until the next sale.`, `خبر گم می‌شود و سایت تا فروش بعدی همان ${num(stale)} جفت را نشان می‌دهد.`),
        here: T(`The website waited its turn and now shows ${num(shop.shop.variant(this.sku).listings.site.stock)}.`, `سایت به نوبت خبردار شد و حالا ${num(shop.shop.variant(this.sku).listings.site.stock)} را نشان می‌دهد.`),
      };
    },
  },
  {
    id: "bot",
    code: "403",
    title: T("A bot hammers the order form", "ربات فرم سفارش را بمباران می‌کند"),
    problem: T("A script sends one fake order after another from a single address.", "یک اسکریپت از یک نشانی پشت سر هم سفارش جعلی می‌فرستد."),
    sku: "NEGIN-OLV-44",
    async run(shop, say) {
      await prepare(shop, this.sku, 1, say);
      const TRIES = 12;
      const wave = (from: number, to: number) => Promise.all(Array.from({ length: to - from + 1 }, (_, index) => shop.knock(this.sku, "203.0.113.24", from + index)));

      const first = await wave(1, TRIES_PER_ADDRESS);
      say(T(`The first ${num(first.length)} fake orders have no valid phone number and are refused.`, `${num(first.length)} سفارش جعلیِ اول شمارهٔ موبایل درست ندارند و رد می‌شوند.`), first[0].status);
      const blocked = await wave(TRIES_PER_ADDRESS + 1, TRIES);
      say(T(`The address is now blocked. ${num(blocked.length)} more attempts never reach the order code.`, `نشانی بسته شد. ${num(blocked.length)} تلاش بعدی اصلاً به کد سفارش نمی‌رسد.`), blocked[0].status);
      await shop.settled(this.sku);

      return {
        usual: T(`All ${num(TRIES)} requests take up the server, and one valid-looking phone number is enough to hold the last pair.`, `هر ${num(TRIES)} درخواست سرور را مشغول می‌کند و یک شمارهٔ ظاهراً درست کافی است تا آخرین جفت گیر بیفتد.`),
        here: T("The last pair is still for sale. This guard is a web server rule and is only simulated here; it is not part of the Laravel code.", "آخرین جفت هنوز قابل خرید است. این نگهبان قانونِ وب‌سرور است و اینجا فقط شبیه‌سازی شده؛ جزو کد لاراول نیست."),
      };
    },
  },
];
