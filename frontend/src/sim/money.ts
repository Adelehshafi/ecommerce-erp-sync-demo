import type { Amounts, PriceRisk } from "./types";
import { T } from "../lib/lang";

/** The same rules as backend/app/Support. Every amount is a whole Rial. */

export const VAT_PERCENT = 10;
export const MAX_CHANGE_PERCENT = 25;
export const MIN_MARGIN_PERCENT = 12;

export const percentOf = (amount: number, percent: number): number => Math.floor((amount * percent) / 100);

export const withVat = (price: number): number => price + percentOf(price, VAT_PERCENT);

/** The price before VAT for a final price in whole Toman. One amount in eleven cannot be reached and ends one Toman lower. */
export function withoutVat(finalPrice: number): number {
  const reachable = finalPrice % 11 === 10 ? finalPrice - 10 : finalPrice;
  return Math.ceil((reachable * 100) / (100 + VAT_PERCENT));
}

export function calculate(lines: { unit_price: number; quantity: number; discount: number }[]): Amounts & { lines: Amounts[] } {
  const rows = lines.map((line): Amounts => {
    const gross = line.unit_price * line.quantity;
    const net = gross - line.discount;
    const vat = percentOf(net, VAT_PERCENT);
    return { gross, discount: line.discount, net, vat, total: net + vat };
  });
  const sum = (key: keyof Amounts): number => rows.reduce((total, row) => total + row[key], 0);

  return { lines: rows, gross: sum("gross"), discount: sum("discount"), net: sum("net"), vat: sum("vat"), total: sum("total") };
}

/** The lowest price that still earns the agreed margin. */
export const floorPrice = (cost: number): number => Math.floor((cost * (100 + MIN_MARGIN_PERCENT) + 99) / 100);

export function inspectPrice(current: number, proposed: number, cost: number): PriceRisk | null {
  if (proposed === current) return null;
  if (proposed * 10 === current || proposed === current * 10) return "tenfold";
  if (proposed < floorPrice(cost)) return "below_floor";
  if (Math.abs(proposed - current) * 100 > current * MAX_CHANGE_PERCENT) return "deviation";
  return null;
}

export const riskMessage: Record<PriceRisk, string> = {
  tenfold: T("The new price is exactly ten times or one tenth of the current price. A zero was probably added or dropped, or the decimal point was in the wrong place.", "قیمت جدید دقیقاً ده برابر یا یک‌دهم قیمت فعلی است. احتمالاً ریال و تومان جابه‌جا شده یا یک صفر کم و زیاد است."),
  below_floor: T("The new price is below the minimum margin.", "قیمت جدید از کف سود تعیین‌شده پایین‌تر است."),
  deviation: T("The new price differs from the current price by more than the allowed limit.", "اختلاف قیمت جدید با قیمت فعلی از حد مجاز بیشتر است."),
};

const MULTIPLICATION = ["0123456789", "1234067895", "2340178956", "3401289567", "4012395678", "5987604321", "6598710432", "7659821043", "8765932104", "9876543210"];
const PERMUTATION = ["0123456789", "1576283094", "5803796142", "8916043527", "9453126870", "4286573901", "2793806415", "7046913258"];
const INVERSE = "0432156789";

function verhoeff(digits: string): string {
  let check = 0;
  [...digits].reverse().forEach((digit, position) => {
    check = Number(MULTIPLICATION[check][Number(PERMUTATION[(position + 1) % 8][Number(digit)])]);
  });
  return INVERSE[check];
}

/** The 22-character tax number of an electronic invoice: memory id, day, serial, check digit. */
export function taxNumber(memoryId: string, issuedAt: number, serial: number): string {
  const days = Math.floor(issuedAt / 86_400_000);
  const letters = memoryId.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0)));
  const hex = (value: number, length: number): string => value.toString(16).toUpperCase().padStart(length, "0");

  return memoryId + hex(days, 5) + hex(serial, 10) + verhoeff(letters + String(days).padStart(6, "0") + String(serial).padStart(12, "0"));
}

/** What a tax number says about itself, or null when its check digit is wrong. */
export function readTaxNumber(value: string): { issuedOn: number; serial: number } | null {
  const issuedOn = parseInt(value.slice(6, 11), 16) * 86_400_000;
  const serial = parseInt(value.slice(11, 21), 16);
  return value.length === 22 && taxNumber(value.slice(0, 6), issuedOn, serial) === value ? { issuedOn, serial } : null;
}
