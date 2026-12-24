import type { Exchange } from "../sim/runtime";
import type { Feed, HttpRequest, HttpResponse } from "../sim/types";
import { getLang } from "./lang";

/**
 * The simulator speaks the same JSON as backend/: whole rials, Tehran time, Holoo, Sepidar, and
 * Torob. The Persian page shows that as it is. The English page shows the same requests the way
 * an international shop would see them: dollars, New York time, QuickBooks, NetSuite, and a
 * Google Shopping feed. Only the view changes, so both languages run on one set of rules.
 */

const isEnglish = getLang() === "en";
export const RIAL_PER_DOLLAR = 250_000;
export const HOME_ZONE = isEnglish ? "America/New_York" : "Asia/Tehran";

const NAMES: Record<string, string> = { rahsepar: "harbor", sahel: "coast", alborz: "ridge", negin: "regent" };

/** Product and shop names inside SKUs, addresses, and titles: RAHSEPAR-WHT-42 is HARBOR-WHT-42 in English. */
export const brand = (text: string): string => (!isEnglish ? text : text.replace(/rahsepar|sahel|alborz|negin/gi, (name) => {
  const english = NAMES[name.toLowerCase()];
  return name === name.toUpperCase() ? english.toUpperCase() : name[0] === name[0].toUpperCase() ? english[0].toUpperCase() + english.slice(1) : english;
}));

const dollars = (rial: number): number => Math.round((rial * 100) / RIAL_PER_DOLLAR) / 100;
const inDollars = (rial: number): string => `${dollars(rial).toFixed(2)} USD`;

const MONEY = new Set(["price", "unit_price", "total", "expected_total", "current_total", "gross", "discount", "net", "vat", "current_price", "proposed_price", "final_price", "floor_price"]);

/** The same moment as New York writes it, with its distance from UTC. */
function newYork(iso: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset",
  }).formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${parts.timeZoneName.slice(3)}`;
}

function translate(value: unknown, key = ""): unknown {
  if (typeof value === "number") return MONEY.has(key) ? dollars(value) : value;
  if (typeof value === "string") return /T\d\d:\d\d:\d\d\+03:30$/.test(value) ? newYork(value) : brand(value);
  if (Array.isArray(value)) return value.map((item) => translate(item, key));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, translate(item, name)]));
}

/** What the Google Shopping side reads, in the style of a Merchant Center product feed. */
export const googleFeed = (feed: Feed) => ({
  channel: "google_shopping",
  items: feed.products.map((product) => {
    const [color, size] = Object.values(product.spec);
    return {
      id: brand(product.page_unique), item_group_id: brand(product.product_group_id), title: product.title, link: brand(product.page_url), image_link: brand(product.image_links[0]),
      // The feed of the simulator has whole tomans, and 0 for a shoe that cannot be bought.
      ...(product.availability ? { price: inDollars(product.current_price * 10) } : {}),
      availability: product.availability ? "in_stock" : "out_of_stock", color, size,
      google_product_category: "Apparel & Accessories > Shoes", updated: newYork(product.date_updated),
    };
  }),
});

/** What the page shows and copies as the feed. */
export const feedView = (feed: Feed): unknown => (isEnglish ? googleFeed(feed) : feed);

const BRIDGE = "http://192.168.1.10:8080/bridge";
const HIDDEN = { Authorization: "Bearer ••••••" };

interface HolooInvoice { date: string; Bank: number; Discount: number; detailinfo: { ProductErpCode: string; few: number; price: number; Comment: string }[] }
interface SepidarInvoice { GUID: string; Date: string; Description: string; Discount: number; Tax: number; Price: number; Items: { ItemRef: number; Quantity: number; Fee: number; Price: number; Tax: number }[] }

function quickBooks(request: HttpRequest, response: HttpResponse): [HttpRequest, HttpResponse] {
  if (request.method === "GET") {
    const rows = (response.body as { invoice: { Code: string; SumPrice: string }[] } | null)?.invoice;
    return [
      { method: "GET", path: `${BRIDGE}/quickbooks/invoices?${request.path.split("&").at(-1)?.replace("date.to", "TxnDate")}`, headers: HIDDEN },
      { ...response, body: rows ? { QueryResponse: { Invoice: rows.map((row) => ({ DocNumber: row.Code, TotalAmt: dollars(Number(row.SumPrice)) })) } } : null },
    ];
  }

  const [invoice] = (request.body as { invoiceinfo: HolooInvoice[] }).invoiceinfo;
  const net = invoice.detailinfo.reduce((sum, line) => sum + line.few * line.price, 0) - invoice.Discount;
  const answer = response.body as { Success?: { ReturnParam1: string } } | null;

  return [
    {
      method: "POST", path: `${BRIDGE}/quickbooks/invoices`, headers: HIDDEN,
      body: {
        TxnDate: invoice.date, CustomerRef: { value: "1", name: "Online customer" }, PrivateNote: invoice.detailinfo[0].Comment, CurrencyRef: { value: "USD" },
        Line: invoice.detailinfo.map((line) => ({
          DetailType: "SalesItemLineDetail", Amount: dollars(line.few * line.price), SalesItemLineDetail: { ItemRef: { value: line.ProductErpCode }, Qty: line.few, UnitPrice: dollars(line.price) },
        })),
        TxnTaxDetail: { TotalTax: dollars(invoice.Bank - net) }, TotalAmt: dollars(invoice.Bank),
      },
    },
    { ...response, body: answer?.Success ? { Invoice: { Id: `${Number(answer.Success.ReturnParam1) + 9000}`, DocNumber: answer.Success.ReturnParam1 } } : answer },
  ];
}

function netSuite(request: HttpRequest, response: HttpResponse): [HttpRequest, HttpResponse] {
  if (request.method === "GET") {
    const rows = response.body as { Number: number; Description: string }[] | null;
    return [
      { method: "GET", path: `${BRIDGE}/netsuite/invoice?tranDate=${request.path.split("=").at(-1)}`, headers: HIDDEN },
      { ...response, body: rows ? { items: rows.map((row) => ({ tranId: String(row.Number), memo: row.Description })) } : null },
    ];
  }

  const invoice = request.body as SepidarInvoice;
  const answer = response.body as { InvoiceID: number; Number: number } | null;

  return [
    {
      method: "POST", path: `${BRIDGE}/netsuite/invoice`, headers: HIDDEN,
      body: {
        externalId: invoice.GUID, tranDate: invoice.Date, memo: invoice.Description, entity: { id: "1" }, currency: { refName: "USD" },
        item: { items: invoice.Items.map((line) => ({ item: { id: String(line.ItemRef) }, quantity: line.Quantity, rate: dollars(line.Fee), amount: dollars(line.Price), taxAmount: dollars(line.Tax) })) },
        discountTotal: dollars(invoice.Discount), taxTotal: dollars(invoice.Tax), total: dollars(invoice.Price - invoice.Discount + invoice.Tax),
      },
    },
    { ...response, body: answer ? { id: String(answer.InvoiceID), tranId: String(answer.Number) } : null },
  ];
}

function international(request: HttpRequest, response: HttpResponse): [HttpRequest, HttpResponse] {
  const { path, body } = request;
  if (path.includes("/TncHoloo/")) return quickBooks(request, response);
  if (path.includes(":7373/")) return netSuite(request, response);

  if (path.includes("api.torob.com")) {
    const { items } = body as { items: { page_url: string; page_unique: string }[] };
    return [
      { method: "POST", path: "https://google-shopping.example/products/refresh", headers: HIDDEN, body: { items: items.map((item) => ({ id: brand(item.page_unique), link: brand(item.page_url) })) } },
      { ...response, body: { status: "accepted" } },
    ];
  }

  if (path.startsWith("/torob_api/")) {
    return [
      { method: "POST", path: "/feeds/google-shopping", headers: HIDDEN, body: { ids: (body as { page_uniques: string[] }).page_uniques.map(brand) } },
      { ...response, body: response.status === 200 ? googleFeed(response.body as Feed) : response.body },
    ];
  }

  if (path.includes("/variations/batch")) {
    const { update } = body as { update: { regular_price: string }[] };
    // The website gets whole tomans.
    return [{ ...request, path: brand(path), body: { update: update.map((row) => ({ ...row, regular_price: dollars(Number(row.regular_price) * 10).toFixed(2) })) } }, response];
  }

  return [{ ...request, path: brand(path), body: translate(body) }, { ...response, body: translate(response.body) }];
}

/** One request with its answer, as the Inspector shows it. */
export function wire(exchange: Exchange): Exchange {
  if (!isEnglish) return exchange;
  const [request, response] = international(exchange.request, exchange.response);
  return { ...exchange, request, response };
}
