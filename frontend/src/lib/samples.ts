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
    title: "فروش آخرین جفت",
    scenario: "race",
    lesson: "کد معمول موجودی را می‌خواند، کمی صبر می‌کند و بعد عددِ به‌یادمانده را می‌نویسد. مشتری دوم در همان فاصله همان عدد را دیده است. در کد تازه، بررسی و کم کردن یک دستورِ پایگاه داده است، ردیف مثل lockForUpdate تا پایان تراکنش قفل می‌ماند و نفر دوم رد می‌شود.",
    before: { file: "tests/Legacy/LegacyCheckout.php", method: "buy" },
    after: { file: "app/Services/StockService.php", method: "reserve" },
    proof: "test_the_last_pair_is_sold_once",
  },
  {
    id: "queue",
    title: "قطعی مغازه",
    scenario: "outage",
    lesson: "کد معمول یک بار تلاش می‌کند و خطا را فقط در لاگ می‌نویسد. در کد تازه پیام می‌ماند: ۲، ۵ و بعد هر ۱۵ دقیقه دوباره می‌رود و فقط پس از ۴۸ ساعت ناکامی کنار گذاشته می‌شود تا یک نفر ببیندش.",
    before: { file: "tests/Legacy/LegacyInvoiceCall.php", method: "send" },
    after: { file: "app/Services/Outbox.php", method: "retryLater" },
    proof: "test_an_invoice_waits_2_5_and_15_minutes_and_leaves_when_the_line_is_back",
  },
  {
    id: "webhook",
    title: "رویداد تکراری",
    scenario: "duplicate",
    lesson: "کد معمول با هر تکرار یک بار دیگر از موجودی کم می‌کند. در کد تازه شناسهٔ رویداد پیش از هر کاری ثبت می‌شود و ستون یکتا جلوی بار دوم را می‌گیرد، حتی اگر دو درخواست هم‌زمان برسند.",
    before: { file: "tests/Legacy/LegacyWebhook.php", method: "receive" },
    after: { file: "app/Services/ErpInbox.php", method: "receive" },
    proof: "test_one_event_delivered_eight_times_counts_once",
  },
  {
    id: "tax",
    title: "گرد کردن مالیات",
    lesson: "عدد اعشاری در بعضی قیمت‌ها یکی دو ریال کم می‌آورد و جمع فاکتور با مبلغ پرداختی نمی‌خواند. در کد تازه همهٔ مبلغ‌ها ریالِ صحیح‌اند و جمع هر ردیف همیشه با جمع کل یکی است.",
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
