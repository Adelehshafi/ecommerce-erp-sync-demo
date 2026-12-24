import { shop } from "../shop";
import { scenarios } from "../sim/scenarios";
import { createKit, type Command, type Kit } from "./demo-kit.js";
import { getLang, T } from "./lang";
import { switchLang } from "./session";

export type PageTab = "stock" | "price" | "orders" | "queue" | "code";
export type InspectorTab = "log" | "scenarios" | "diff" | "audit";

interface Orders {
  /** Opens a section of the page. */
  tab: PageTab;
  /** Opens the Inspector, and runs a scenario when one is named. */
  inspect: { tab: InspectorTab; run?: string };
  theme: null;
}

/** The command palette lives outside React, so it asks through events. */
const bus = new EventTarget();

export const order = <K extends keyof Orders>(name: K, detail: Orders[K]): void => { bus.dispatchEvent(new CustomEvent(name, { detail })); };

export function onOrder<K extends keyof Orders>(name: K, listener: (detail: Orders[K]) => void): () => void {
  const handle = (event: Event): void => listener((event as CustomEvent<Orders[K]>).detail);
  bus.addEventListener(name, handle);
  return () => bus.removeEventListener(name, handle);
}

export const pageTabs: { id: PageTab; label: string }[] = [
  { id: "stock", label: T("Stock", "موجودی") },
  { id: "price", label: T("Prices and Google Shopping", "قیمت و ترب") },
  { id: "orders", label: T("Orders and invoices", "سفارش و فاکتور") },
  { id: "queue", label: T("Queue and errors", "صف و خطاها") },
  { id: "code", label: T("Code before and after", "کد قبل و بعد") },
];

export const inspectorTabs: { id: InspectorTab; label: string }[] = [
  { id: "log", label: T("Live API trace", "ردیابی زندهٔ API") },
  { id: "scenarios", label: T("Failure simulator", "شبیه‌ساز خطا") },
  { id: "diff", label: T("Code diff", "مقایسهٔ کد") },
  { id: "audit", label: T("Live self-audit", "خودسنجی زنده") },
];

const isLight = (): boolean => document.documentElement.dataset.theme === "light";

const commands = (): Command[] => [
  { group: T("Go to", "رفتن به"), label: T("Store, website, and Google Shopping board", "تابلوی مغازه، سایت و ترب"), run: () => document.getElementById("board")?.scrollIntoView() },
  ...pageTabs.map(({ id, label }) => ({ group: T("Go to", "رفتن به"), label, run: () => order("tab", id) })),
  { group: T("Display", "نمایش"), label: T("Switch to Persian", "رفتن به انگلیسی"), keywords: "language english farsi fa en زبان", run: () => switchLang(shop) },
  { group: T("Display", "نمایش"), label: isLight() ? T("Dark mode", "حالت تیره") : T("Light mode", "حالت روشن"), keywords: "theme dark light", run: () => order("theme", null) },
  ...scenarios.map(({ id, title, code }) => ({ group: T("Run a failure", "اجرای خطا"), label: title, hint: code, keywords: `error ${code}`, run: () => order("inspect", { tab: "scenarios", run: id }) })),
  ...inspectorTabs.map(({ id, label }) => ({ group: T("Inspector", "بازرس"), label, keywords: "inspector", run: () => order("inspect", { tab: id }) })),
  { group: T("Tools", "ابزارها"), label: T("One-minute tour", "تور یک‌دقیقه‌ای"), run: () => kit.startTour() },
  { group: T("Tools", "ابزارها"), label: T("Reset demo data", "برگرداندن دادهٔ نمونه"), run: () => location.reload() },
];

export const kit: Kit = createKit({
  name: "OmniSync", storagePrefix: "omnisync-", T, isFa: () => getLang() === "fa", layer: 60,
  robotsNote: () => T("Search engines may list this page. That is on purpose, because it is a public portfolio demo.", "نمایش در نتیجهٔ جست‌وجو عمدی است، چون این صفحه نمونه‌کار عمومی است."),
  commands,
  tour: () => [
    { target: "#record-sale", title: T("Sell a pair in the store", "یک جفت در مغازه بفروشید"), text: T("Record a sale and watch the website and Google Shopping follow. Then turn off the store’s internet and try again.", "یک فاکتور ثبت کنید و ببینید سایت و ترب چطور عوض می‌شوند. بعد اینترنت مغازه را قطع کنید و دوباره امتحان کنید.") },
    { target: "#language", title: T("English in dollars, Persian in tomans", "انگلیسی با دلار، فارسی با تومان"), text: T("EN and FA change the language, direction, calendar, currency, and sample software. Your stock, orders, and filters stay as they are.", "دکمهٔ EN و FA زبان، جهت، تقویم، پول و نرم‌افزارهای نمونه را عوض می‌کند. موجودی، سفارش‌ها و فیلترها می‌مانند.") },
    { target: "#tab-orders", title: T("Print an invoice", "فاکتور چاپ کنید"), text: T("Every order has an invoice with a QR code and a shipping label, ready to print.", "هر سفارش یک فاکتور با کد QR و یک برچسب پستی آمادهٔ چاپ دارد."), before: () => order("tab", "orders") },
    { target: "#inspector-button", title: T("Break it on purpose", "عمداً خرابش کنید"), text: T("The Inspector lists each request, runs failures such as 401, 403, 409, 422, 429, and 504, compares code, and checks this page live.", "بازرس هر درخواست را نشان می‌دهد، خطاهایی مثل ۴۰۱، ۴۰۳، ۴۰۹، ۴۲۲، ۴۲۹ و ۵۰۴ را اجرا می‌کند، کدها را مقایسه و همین صفحه را زنده بررسی می‌کند.") },
  ],
});
