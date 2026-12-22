const number = new Intl.NumberFormat("fa-IR");
const DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export const fa = (value: number): string => number.format(value);

/** Digits inside codes and phone numbers: "0912" becomes "۰۹۱۲". */
export const faDigits = (text: string): string => text.replace(/\d/g, (digit) => DIGITS[Number(digit)]);

/** Persian and Arabic keyboards type their own digits. */
export const latinDigits = (text: string): string =>
  text.replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

/** Amounts are Rial everywhere; people read Toman. */
export const toman = (rial: number): string => `${fa(Math.round(rial / 10))} تومان`;

const inTehran = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", ...options });
const longDate = inTehran({ day: "numeric", month: "long", year: "numeric" });
const shortDate = inTehran({ year: "numeric", month: "2-digit", day: "2-digit" });
const time = inTehran({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const seconds = inTehran({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

export const jalali = (iso: string): string => longDate.format(new Date(iso));
export const jalaliNumeric = (iso: string): string => shortDate.format(new Date(iso));
export const clock = (iso: string): string => time.format(new Date(iso));
export const clockWithSeconds = (iso: string): string => seconds.format(new Date(iso));

export function ago(iso: string | null, now: number): string {
  if (iso === null) return "هنوز نه";
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "همین حالا";
  if (minutes < 60) return `${fa(minutes)} دقیقه پیش`;
  if (minutes < 1440) return `${fa(Math.floor(minutes / 60))} ساعت پیش`;
  return `${fa(Math.floor(minutes / 1440))} روز پیش`;
}

export function fromNow(iso: string, now: number): string {
  const minutes = Math.ceil((Date.parse(iso) - now) / 60_000);
  return minutes < 1 ? "همین حالا" : `${fa(minutes)} دقیقهٔ دیگر`;
}

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه", "ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = ["", "صد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
const SCALES = ["", " هزار", " میلیون", " میلیارد", " تریلیون"];

function hundreds(value: number): string {
  const rest = value % 100;
  const small = rest < 20 ? [ONES[rest]] : [TENS[Math.floor(rest / 10)], ONES[rest % 10]];
  return [HUNDREDS[Math.floor(value / 100)], ...small].filter(Boolean).join(" و ");
}

/** An invoice repeats its total in words, so nobody can add a digit later. */
export function inWords(value: number): string {
  if (value === 0) return "صفر";
  const parts: string[] = [];
  for (let rest = value, scale = 0; rest > 0; rest = Math.floor(rest / 1000), scale++) {
    if (rest % 1000 > 0) parts.unshift(hundreds(rest % 1000) + SCALES[scale]);
  }
  return parts.join(" و ");
}
