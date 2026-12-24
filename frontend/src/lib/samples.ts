import { T } from "./lang";
/** The "before" and "after" code on the page. Both come from the real files of backend/. */

export interface Source {
  file: string;
  method: string;
}

export interface CodeSample {
  id: string;
  title: string;
  /** The scenario of the console that shows the same mistake. */
  scenario?: string;
  lesson: string;
  before: Source;
  after: Source;
  /** Test in backend/tests that shows the difference. */
  proof: string;
}

export const samples: CodeSample[] = [
  {
    id: "race",
    title: T("Selling the last pair", "فروش آخرین جفت"),
    scenario: "race",
    lesson: T("The usual code reads the stock, waits a moment, and then writes back the number it remembers. In that gap, the second customer has seen the same number. In the new code, checking and reducing the stock is a single database statement. The row stays locked until the transaction ends, as with lockForUpdate, and the second buyer is turned away.", "کد معمول موجودی را می‌خواند، کمی صبر می‌کند و بعد عددِ به‌یادمانده را می‌نویسد. مشتری دوم در همان فاصله همان عدد را دیده است. در کد تازه، بررسی و کم کردن یک دستورِ پایگاه داده است، ردیف مثل lockForUpdate تا پایان تراکنش قفل می‌ماند و نفر دوم رد می‌شود."),
    before: { file: "tests/Legacy/LegacyCheckout.php", method: "buy" },
    after: { file: "app/Services/StockService.php", method: "reserve" },
    proof: "test_the_last_pair_is_sold_once",
  },
  {
    id: "queue",
    title: T("Store outage", "قطعی مغازه"),
    scenario: "outage",
    lesson: T("The usual code tries once and only writes the error to a log. In the new code, the message stays in the queue. It is sent again after 2 minutes, after 5 minutes, and then every 15 minutes. Only after 48 hours without success is it set aside for a person to review.", "کد معمول یک بار تلاش می‌کند و خطا را فقط در لاگ می‌نویسد. در کد تازه پیام می‌ماند: ۲، ۵ و بعد هر ۱۵ دقیقه دوباره می‌رود و فقط پس از ۴۸ ساعت ناکامی کنار گذاشته می‌شود تا یک نفر ببیندش."),
    before: { file: "tests/Legacy/LegacyInvoiceCall.php", method: "send" },
    after: { file: "app/Services/Outbox.php", method: "retryLater" },
    proof: "test_an_invoice_waits_2_5_and_15_minutes_and_leaves_when_the_line_is_back",
  },
  {
    id: "webhook",
    title: T("Duplicate event", "رویداد تکراری"),
    scenario: "duplicate",
    lesson: T("The usual code reduces the stock again for every repeat. In the new code, the event ID is saved before anything else, and a unique column stops the second one, even if two requests arrive at the same moment.", "کد معمول با هر تکرار یک بار دیگر از موجودی کم می‌کند. در کد تازه شناسهٔ رویداد پیش از هر کاری ثبت می‌شود و ستون یکتا جلوی بار دوم را می‌گیرد، حتی اگر دو درخواست هم‌زمان برسند."),
    before: { file: "tests/Legacy/LegacyWebhook.php", method: "receive" },
    after: { file: "app/Services/ErpInbox.php", method: "receive" },
    proof: "test_one_event_delivered_eight_times_counts_once",
  },
  {
    id: "tax",
    title: T("VAT rounding", "گرد کردن مالیات"),
    lesson: T("With floating-point numbers, some prices come out one or two units short, and the invoice total does not match the amount paid. In the new code, every amount is a whole number of the smallest currency unit, and the lines always add up to the total.", "عدد اعشاری در بعضی قیمت‌ها یکی دو ریال کم می‌آورد و جمع فاکتور با مبلغ پرداختی نمی‌خواند. در کد تازه همهٔ مبلغ‌ها ریالِ صحیح‌اند و جمع هر ردیف همیشه با جمع کل یکی است."),
    before: { file: "tests/Legacy/LegacyInvoice.php", method: "split" },
    after: { file: "app/Support/InvoiceMath.php", method: "calculate" },
    proof: "test_the_float_version_loses_two_rials",
  },
];

/** Cuts one method out of a PHP file. */
export function excerpt(source: string, method: string): string {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes(`function ${method}(`));
  if (start < 0) throw new Error(`There is no ${method}() in this file.`);

  const indent = lines[start].search(/\S/);
  const end = lines.findIndex((line, index) => index > start && line === `${" ".repeat(indent)}}`);
  return lines.slice(start, end + 1).map((line) => line.slice(indent)).join("\n");
}
