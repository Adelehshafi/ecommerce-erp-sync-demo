import { faDigits } from "../lib/format";
import { MINUTE } from "./clock";
import * as legacy from "./legacy";
import { withVat } from "./money";
import { RETRY_MINUTES } from "./shop";
import type { Runtime } from "./runtime";
import type { ApiFailure, Customer, OrderSummary } from "./types";

/** One line of the story, with the HTTP status when there is one. */
export type Say = (text: string, status?: number) => void;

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
  /** The shoe to watch while it runs. */
  sku: string;
  run(shop: Runtime, say: Say): Promise<Outcome>;
}

const fa = new Intl.NumberFormat("fa-IR");
const toman = (rial: number): string => `${fa.format(rial / 10)} تومان`;
const ali: Customer = { name: "علی رضایی", phone: "09500000002", address: "تهران، خیابان شریعتی، پلاک ۸۱۰" };
const sara: Customer = { name: "سارا کریمی", phone: "09500000003", address: "اصفهان، خیابان حکیم نظامی، پلاک ۲۱" };

/** Puts the shelf in the state a scenario starts from, whatever was sold before. */
async function prepare(shop: Runtime, sku: string, pairs: number, say: Say): Promise<void> {
  await shop.setLine(true);
  const { reserved } = shop.shop.variant(sku);

  if (shop.world.books.get(sku) !== pairs + reserved) {
    say(`انبار برای شروع روی ${fa.format(pairs)} جفت تنظیم شد.`);
    await shop.count(sku, pairs + reserved);
  }

  shop.repair();
  await shop.settled(sku);
}

const attempts = (shop: Runtime, orderNumber: string): number => shop.shop.messages.find((message) => message.subject === orderNumber)?.attempts ?? 0;
const orderOf = (shop: Runtime, orderNumber: string) => shop.shop.orders.find((order) => order.number === orderNumber)!;

export const scenarios: Scenario[] = [
  {
    id: "race",
    title: "تداخل خرید هم‌زمان آخرین موجودی",
    problem: "یک جفت مانده و دو مشتری در یک لحظه «پرداخت» را می‌زنند.",
    sku: "RAHSEPAR-WHT-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 1, say);
      say("یک جفت سایز ۴۲ مانده است. علی و سارا با هم پرداخت می‌کنند.");

      const line = [{ sku: this.sku, quantity: 1 }];
      const [first, second] = await Promise.all([shop.buy(line, ali), shop.buy(line, sara)]);
      say("سفارش علی ثبت شد و کفش برای او کنار رفت.", first.status);

      const { other_sizes: sizes = [] } = second.body as ApiFailure;
      say(`به سارا پیش از پرداخت گفته شد این سایز تمام شده و سایزهای ${sizes.map((size) => fa.format(Number(size))).join("، ")} موجود است.`, second.status);

      await shop.settled(this.sku);
      say("فاکتور علی در حسابداری ثبت شد و سایت و ترب «ناموجود» شدند.");

      const usual = await legacy.sellLastPair(2);
      return {
        usual: `${fa.format(usual.sold)} سفارش برای ۱ جفت ثبت شد و عدد انبار ${fa.format(usual.stock)} ماند؛ یعنی هیچ‌کس متوجه نمی‌شود.`,
        here: "۱ سفارش ثبت شد. موجودی ۰ است و به مشتری دوم سایز جایگزین پیشنهاد شد.",
      };
    },
  },
  {
    id: "outage",
    title: "قطعی اینترنت سرور فروشگاه فیزیکی",
    problem: "سفارش آنلاین می‌رسد ولی کامپیوتر مغازه جواب نمی‌دهد.",
    sku: "RAHSEPAR-TAN-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 5, say);
      await shop.setLine(false);
      say("اینترنت مغازه قطع شد. از اینجا هر ثانیه، یک دقیقه حساب می‌شود.");

      const order = (await shop.buy([{ sku: this.sku, quantity: 1 }], ali)).body as OrderSummary;
      say(`سفارش ${order.number} ثبت شد. مشتری چیزی از قطعی نمی‌فهمد.`, 201);

      for (const [tries, minutes] of RETRY_MINUTES.slice(0, 2).entries()) {
        await shop.until(() => attempts(shop, order.number) > tries && !shop.getSnapshot().flights.length);
        say(`فاکتور به مغازه نرسید. تلاش بعدی: ${fa.format(minutes)} دقیقهٔ دیگر.`, 504);
        if (tries === 0) {
          await shop.until(() => shop.shop.isDown());
          say("سایت فروش آخرین جفتِ هر سایز را موقتاً بست، چون شاید همان لحظه در مغازه فروخته شده باشد.");
        }
      }

      await shop.until(() => attempts(shop, order.number) > 2 && !shop.getSnapshot().flights.length);
      say(`تلاش سوم هم نرسید. پیام دور ریخته نمی‌شود و هر ${fa.format(RETRY_MINUTES[2])} دقیقه دوباره می‌رود.`, 504);

      const left = Date.now();
      const usual = await legacy.sendInvoiceOnce(() => Promise.resolve(shop.world.answer({ method: "POST", path: "/invoices" }).status));
      await shop.until(() => Date.now() - left > 1200);
      say("اینترنت وصل شد. فاکتور منتظر نوبت نماند و همان لحظه رفت.");
      await shop.setLine(true);
      await shop.until(() => orderOf(shop, order.number).status === "invoiced");
      await shop.settled(this.sku);
      say(`فاکتور ${faDigits(orderOf(shop, order.number).erpInvoice ?? "")} ثبت شد و هر سه عدد دوباره یکی است.`, 200);

      return {
        usual: `یک بار تلاش شد و ${fa.format(usual.invoices)} فاکتور ثبت شد. پول گرفته شده ولی در حسابداری اثری از فروش نیست.`,
        here: "هیچ فاکتوری گم نشد و دو بار هم ثبت نشد.",
      };
    },
  },
  {
    id: "duplicate",
    title: "درخواست تکراری وب‌هوک",
    problem: "نرم‌افزار مغازه یک فروش را به‌خاطر کندی شبکه سه بار می‌فرستد.",
    sku: "SAHEL-NVY-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 7, say);
      const before = shop.shop.variant(this.sku).onHand;
      const sale = shop.world.sell(this.sku);
      say(`یک جفت در مغازه فروخته شد (فاکتور ${faDigits(sale.reference ?? "")}).`);

      for (const text of ["بار اول: موجودی یک جفت کم شد.", "بار دوم: همان شناسه است؛ چیزی کم نشد.", "بار سوم: باز هم بی‌اثر."]) {
        say(text, (await shop.fromShop(sale, "فروش ۱ جفت")).status);
      }

      await shop.settled(this.sku);
      const usual = legacy.receiveWebhook(before, 3);
      return {
        usual: `موجودی از ${fa.format(before)} به ${fa.format(usual.stock)} رسید، با یک فروش!`,
        here: `موجودی از ${fa.format(before)} به ${fa.format(shop.shop.variant(this.sku).onHand)} رسید. پاسخ تکرارها ۲۰۰ است تا فرستنده دست بردارد.`,
      };
    },
  },
  {
    id: "price",
    title: "اختلاف شدید قیمت با ترب",
    problem: "یک صفر جا می‌افتد و قیمت یک‌دهم می‌شود.",
    sku: "ALBORZ-BRN-42",
    async run(shop, say) {
      await prepare(shop, this.sku, 2, say);
      shop.getSnapshot().dashboard.price_holds.filter((hold) => hold.sku === this.sku).forEach((hold) => shop.decide(hold.id, false));
      const { price } = shop.shop.variant(this.sku);
      const wrong = price / 10;
      say(`قیمت باید ${toman(withVat(price))} باشد، ولی ${toman(withVat(wrong))} وارد شد.`);

      const answer = shop.setPrice(this.sku, wrong);
      const failure = answer.body as ApiFailure;
      say(failure.message, answer.status);
      await shop.settled(this.sku);
      say("قیمت در سایت و ترب همان قبلی ماند. تصمیم با مدیر است؛ در بخش «صف و خطاها» تأیید یا رد کنید.");

      const usual = legacy.publishPrice(wrong);
      return {
        usual: `سایت و ترب ${toman(usual.finalPrice)} نشان دادند؛ زیان هر جفت ${toman(shop.shop.variant(this.sku).cost - wrong)}.`,
        here: "قیمت اشتباه از این سامانه بیرون نرفت.",
      };
    },
  },
  {
    id: "twice",
    title: "فروش آخرین جفت، هم در مغازه و هم در سایت",
    problem: "وسط قطعی، فروشنده و مشتری آنلاین هر دو آخرین جفت را می‌برند.",
    sku: "ALBORZ-BRN-43",
    async run(shop, say) {
      await prepare(shop, this.sku, 1, say);
      await shop.setLine(false);
      say("اینترنت مغازه قطع شد و آخرین جفت در قفسه است.");

      const order = (await shop.buy([{ sku: this.sku, quantity: 1 }], sara)).body as OrderSummary;
      say(`سارا همان لحظهٔ اول در سایت خرید (${order.number}).`, 201);
      await shop.sell(this.sku);
      say("فروشنده همان جفت را در مغازه فروخت؛ خبرش هنوز نرسیده است.");
      await shop.until(() => attempts(shop, order.number) > 1 && !shop.getSnapshot().flights.length);
      say("اینترنت وصل شد. اول فروش مغازه می‌رسد و بعد نوبت فاکتور سایت است.");
      await shop.setLine(true);
      await shop.until(() => orderOf(shop, order.number).status !== "reserved");
      await shop.settled(this.sku);
      say("برای این سفارش کفشی نمانده است. فاکتور اشتباه صادر نشد و سفارش علامت «کسری» گرفت تا با مشتری تماس بگیرید.");

      return {
        usual: `فاکتور دوم هم ثبت می‌شود و انبار به ${fa.format(-1)} می‌رسد؛ خبرش را مشتری ناراضی می‌دهد.`,
        here: "کسری همان لحظه دیده شد: سفارش قدیمی‌تر کفش را می‌گیرد و بقیه منتظر تصمیم شما می‌مانند.",
      };
    },
  },
  {
    id: "late",
    title: "انبارگردانی قدیمی که دیر می‌رسد",
    problem: "عددی که پیش از فروش شمرده شده، بعد از فروش می‌رسد.",
    sku: "NEGIN-OLV-41",
    async run(shop, say) {
      await prepare(shop, this.sku, 3, say);
      const old = shop.world.event("stock.counted", `count-old-${Date.now()}`, [{ code: shop.world.code(this.sku), on_hand: 3 }]);
      say("انباردار ۳ جفت می‌شمارد، ولی خبرش در راه می‌ماند.");
      await shop.sell(this.sku);
      say("در همین فاصله یک جفت فروخته می‌شود: موجودی ۲.", 202);
      const answer = await shop.fromShop(old, "شمارش قدیمی");
      say("شمارش قدیمی رسید. شمارهٔ ترتیبش از فروش عقب‌تر است و کنار گذاشته شد.", answer.status);
      await shop.settled(this.sku);

      return {
        usual: `موجودی دوباره ${fa.format(legacy.applyCount(3).stock)} شد و جفتِ فروخته‌شده به سایت برگشت.`,
        here: `موجودی ${fa.format(shop.shop.variant(this.sku).onHand)} ماند.`,
      };
    },
  },
  {
    id: "forged",
    title: "درخواست جعلی",
    problem: "کسی بیرون از مغازه خودش را نرم‌افزار حسابداری جا می‌زند.",
    sku: "SAHEL-NVY-44",
    async run(shop, say) {
      await prepare(shop, this.sku, 4, say);
      const event = shop.world.event("stock.counted", "count-0", [{ code: shop.world.code(this.sku), on_hand: 0 }]);
      say("درخواستی با امضای ساختگی می‌خواهد موجودی را صفر کند.", (await shop.fromShop(event, "؟", { secret: "guess" })).status);
      say("یک درخواستِ واقعی ولی قدیمی دوباره فرستاده می‌شود. زمان هم جزو امضاست.", (await shop.fromShop(event, "؟", { signedAt: shop.clock.now() - 10 * MINUTE })).status);

      return {
        usual: `هر کس نشانی وب‌هوک را بداند موجودی را ${fa.format(legacy.applyCount(0).stock)} می‌کند و فروش می‌خوابد.`,
        here: `هر دو رد شد و موجودی ${fa.format(shop.shop.variant(this.sku).onHand)} ماند.`,
      };
    },
  },
  {
    id: "unknown",
    title: "کالایی که در سایت تعریف نشده",
    problem: "در یک فاکتور، کنار کفشِ شناخته‌شده یک کد تازه هم هست.",
    sku: "RAHSEPAR-WHT-43",
    async run(shop, say) {
      await prepare(shop, this.sku, 6, say);
      const sale = shop.world.sell(this.sku);
      const answer = await shop.fromShop({ ...sale, items: [...sale.items!, { code: "bBAHOw5m0000", quantity: 2 }] }, "فروش ۲ قلم");
      say("فروش کفش ثبت شد و کد ناشناس در فهرست «کالاهای بدون نگاشت» آمد.", answer.status);
      await shop.settled(this.sku);

      return {
        usual: "کل فاکتور با خطا رد می‌شود و فروش کفش هم از موجودی کم نمی‌شود.",
        here: `کفش از موجودی کم شد (${fa.format(shop.shop.variant(this.sku).onHand)} جفت ماند) و کد تازه منتظر معرفی است.`,
      };
    },
  },
];
