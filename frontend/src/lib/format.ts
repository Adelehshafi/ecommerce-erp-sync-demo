import { getLang, T } from "./lang";
import { brand, HOME_ZONE, RIAL_PER_DOLLAR } from "./market";

const isPersian = getLang() === "fa";
const number = new Intl.NumberFormat(isPersian ? "fa-IR" : "en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** The digits 0 to 9 as the page writes them. */
export const DIGITS = T("0123456789", "۰۱۲۳۴۵۶۷۸۹");
export const comma = T(", ", "، ");

export const num = (value: number): string => number.format(value);

/** "1 pair", "2 pairs". Persian nouns keep one form after a number. */
export const counted = (value: number, one: string, persian: string, many = `${one}s`): string => `${num(value)} ${T(value === 1 ? one : many, persian)}`;

/** Digits inside codes and phone numbers: "0912" becomes "۰۹۱۲" on the Persian page. */
export const localDigits = (text: string): string => text.replace(/\d/g, (digit) => DIGITS[Number(digit)]);

/** Persian and Arabic keyboards type their own digits. */
export const latinDigits = (text: string): string =>
  text.replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

export const normalizePhone = (text: string): string => latinDigits(text).replace(/[\s()-]/g, "");

/** An Iranian mobile number, or any number with its country code. */
export const isPhone = (text: string): boolean => /^(09\d{9}|\+[1-9]\d{7,14})$/.test(normalizePhone(text));

// Amounts are whole rials everywhere. The Persian page shows tomans, as people there say
// prices; the English page shows US dollars at a fixed sample rate.
const CENT = RIAL_PER_DOLLAR / 100;

export const money = (rial: number): string => T(dollars.format(rial / RIAL_PER_DOLLAR), `${num(Math.round(rial / 10))} تومان`);
/** An amount in a column of an invoice: dollars with cents, or whole rials on the Persian page. */
export const amount = (rial: number): string => T(dollars.format(rial / RIAL_PER_DOLLAR), num(rial));
export const totalAmount = (rial: number): string => T(dollars.format(rial / RIAL_PER_DOLLAR), `${num(rial)} ریال`);

export const skuText = brand;

/** What a price field shows for an amount, and the amount for what a person typed. */
export const priceInput = (amount: number): string => (amount === 0 ? "" : T((amount / RIAL_PER_DOLLAR).toFixed(2), num(Math.round(amount / 10))));

export function readPrice(text: string): number {
  if (isPersian) return Number(latinDigits(text).replace(/\D/g, "").slice(0, 9)) * 10;
  // Whole tomans, because that is the smallest step of a final price.
  return Math.round(((Number(text) || 0) * RIAL_PER_DOLLAR) / 10) * 10;
}

const atHome = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat(isPersian ? "fa-IR-u-ca-persian" : "en-US", { timeZone: HOME_ZONE, ...options });
const hours: Intl.DateTimeFormatOptions = isPersian ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { hour: "numeric", minute: "2-digit" };
const long = atHome({ day: "numeric", month: "long", year: "numeric" });
const short = atHome({ year: "numeric", month: "2-digit", day: "2-digit" });
const time = atHome(hours);
const seconds = atHome({ ...hours, second: "2-digit" });

export const longDate = (iso: string): string => long.format(new Date(iso));
export const shortDate = (iso: string): string => short.format(new Date(iso));
export const clock = (iso: string): string => time.format(new Date(iso));
export const clockWithSeconds = (iso: string): string => seconds.format(new Date(iso));

export function ago(iso: string | null, now: number): string {
  if (iso === null) return T("not yet", "هنوز نه");
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return T("just now", "همین حالا");
  const passed = minutes < 60 ? counted(minutes, "minute", "دقیقه") : minutes < 1440 ? counted(Math.floor(minutes / 60), "hour", "ساعت") : counted(Math.floor(minutes / 1440), "day", "روز");
  return `${passed} ${T("ago", "پیش")}`;
}

export function fromNow(iso: string, now: number): string {
  const minutes = Math.ceil((Date.parse(iso) - now) / 60_000);
  return minutes < 1 ? T("now", "همین حالا") : T(`in ${counted(minutes, "minute", "")}`, `${num(minutes)} دقیقهٔ دیگر`);
}

const WORDS = isPersian
  ? {
      zero: "صفر",
      ones: ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه", "ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"],
      tens: ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"],
      hundreds: ["", "صد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"],
      scales: ["", " هزار", " میلیون", " میلیارد", " تریلیون"],
      and: " و ",
      hyphen: " و ",
    }
  : {
      zero: "zero",
      ones: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"],
      tens: ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"],
      hundreds: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"].map((one) => one && `${one} hundred`),
      scales: ["", " thousand", " million", " billion", " trillion"],
      and: " ",
      hyphen: "-",
    };

function hundreds(value: number): string {
  const rest = value % 100;
  const small = rest < 20 ? WORDS.ones[rest] : [WORDS.tens[Math.floor(rest / 10)], WORDS.ones[rest % 10]].filter(Boolean).join(WORDS.hyphen);
  return [WORDS.hundreds[Math.floor(value / 100)], small].filter(Boolean).join(WORDS.and);
}

/** An invoice repeats its total in words, so nobody can add a digit later. */
export function inWords(value: number): string {
  if (value === 0) return WORDS.zero;
  const parts: string[] = [];
  for (let rest = value, scale = 0; rest > 0; rest = Math.floor(rest / 1000), scale++) {
    if (rest % 1000 > 0) parts.unshift(hundreds(rest % 1000) + WORDS.scales[scale]);
  }
  return parts.join(WORDS.and);
}

/** The total of an invoice in words, in the currency of the page. */
export function amountInWords(rial: number): string {
  if (isPersian) return `${inWords(rial)} ریال`;
  const cents = Math.round(rial / CENT);
  return `${inWords(Math.floor(cents / 100))} dollars and ${inWords(cents % 100)} cents`;
}
