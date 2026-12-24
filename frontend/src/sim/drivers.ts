import type { Order, Variant } from "./shop";
import type { Amounts, DriverName, HttpRequest, HttpResponse } from "./types";
import { T } from "../lib/lang";

/** What each accounting software receives and answers, as in backend/app/Accounting. */

export const SITE_URL = "https://rahsepar.example";

type Totals = Amounts & { lines: Amounts[] };
type Answer = string | { refused: string };

export interface Driver {
  /** Name in a sentence, as shop owners say it. */
  name: string;
  /** Label of the switch. */
  label: string;
  host: string;
  /** Example of how this software names a product. */
  code(id: number): string;
  createInvoice(order: Order, amounts: Totals): HttpRequest;
  invoiceNumber(response: HttpResponse): Answer;
  /** Missing when the software recognises a repeated invoice by itself. */
  findInvoice?(order: Order): HttpRequest;
  foundNumber(body: unknown, order: Order, amounts: Totals): string | null;
}

const day = (order: Order): string => new Date(order.createdAt + 3.5 * 3_600_000).toISOString().slice(0, 10);
export const timeOf = (order: Order): string => new Date(order.createdAt + 3.5 * 3_600_000).toISOString().slice(11, 19);
export const HOLOO_CUSTOMER = "bBAPNA12dg0=";

const codeOf = (variant: Variant, driver: DriverName): string => variant.codes[driver];

const holoo: Driver = {
  name: T("QuickBooks", "هلو"),
  label: T("QuickBooks", "هلو"),
  host: "http://192.168.1.10:8080/TncHoloo/api",
  // Holoo hands out opaque Base64 codes.
  code: (id) => T(`800000${(id + 16).toString(16).toUpperCase()}-17${id * 37 % 90 + 10}`, btoa(String.fromCharCode(108, 16, 7, 59, 14, 102, 113, id * 37 % 256, 123, 64, 30, id * 91 % 256))),
  createInvoice: (order, amounts) => ({
    method: "POST",
    path: `${holoo.host}/Invoice/Invoice`,
    headers: { Authorization: "Bearer ••••••" },
    body: {
      invoiceinfo: [{
        id: String(order.id), Type: "1", customererpcode: HOLOO_CUSTOMER, date: day(order), time: timeOf(order),
        Bank: amounts.total, BankSarfasl: "10200010001", Discount: amounts.discount,
        detailinfo: order.items.map((item) => ({
          id: String(item.id), ProductErpCode: codeOf(item.variant, "holoo"), few: item.quantity, price: item.unitPrice, levy: 10, scot: 0, Comment: order.number,
        })),
      }],
    },
  }),
  invoiceNumber: ({ body }) => {
    const answer = body as { Success?: { ReturnParam1?: string }; Failure?: { Error?: string } };
    return answer.Success?.ReturnParam1 ?? { refused: answer.Failure?.Error ?? T("QuickBooks did not book the invoice.", "هلو فاکتور را ثبت نکرد.") };
  },
  findInvoice: (order) => ({
    method: "GET", path: `${holoo.host}/Invoice?type=1&date.from=${day(order)}&date.to=${day(order)}`, headers: { Authorization: "Bearer ••••••" },
  }),
  foundNumber: (body, order, amounts) =>
    (body as { invoice: { Code: string; Time: string; CustomerErpCode: string; SumPrice: string }[] }).invoice.find((row) =>
      row.Time === timeOf(order) && row.CustomerErpCode === HOLOO_CUSTOMER && [amounts.gross, amounts.net, amounts.total].includes(Math.round(Number(row.SumPrice))))?.Code ?? null,
};

const NO_DISCOUNTS = Object.fromEntries(
  ["PriceInfoPercentDiscount", "PriceInfoPriceDiscount", "PriceInfoDiscountRate", "AggregateAmountPercentDiscount", "AggregateAmountPriceDiscount",
    "AggregateAmountDiscountRate", "CustomerDiscount", "CustomerDiscountRate", "Duty", "Addition"].map((key) => [key, 0]),
);
const SEPIDAR_HEADERS = { GenerationVersion: "109", IntegrationID: "1042", ArbitraryCode: "••••••", EncArbitraryCode: "••••••", Authorization: "Bearer ••••••" };

const sepidar: Driver = {
  name: T("NetSuite", "سپیدار"),
  label: T("NetSuite", "سپیدار سیستم"),
  host: "http://192.168.1.10:7373/api",
  code: (id) => String(300 + id),
  createInvoice: (order, amounts) => ({
    method: "POST",
    path: `${sepidar.host}/Invoices`,
    headers: SEPIDAR_HEADERS,
    body: {
      GUID: order.uuid, CustomerRef: 1, CurrencyRef: 1, SaleTypeRef: 1, Date: day(order), Price: amounts.gross, Discount: amounts.discount, Tax: amounts.vat,
      Duty: 0, Addition: 0, DiscountOnCustomer: 0, Description: order.number,
      Items: order.items.map((item, row) => ({
        ...NO_DISCOUNTS, RowID: row + 1, ItemRef: Number(codeOf(item.variant, "sepidar")), StockRef: 1, Quantity: item.quantity, Fee: item.unitPrice,
        Price: amounts.lines[row].gross, Discount: item.discount, Tax: amounts.lines[row].vat,
      })),
    },
  }),
  invoiceNumber: ({ status, body }) => (status < 300 ? String((body as { Number: number }).Number) : { refused: (body as { Message?: string }).Message ?? `HTTP ${status}` }),
  findInvoice: (order) => ({ method: "GET", path: `${sepidar.host}/Invoices/BasedOnDate?fromDate=${day(order)}&toDate=${day(order)}`, headers: SEPIDAR_HEADERS }),
  foundNumber: (body, order) => {
    const number = (body as { Number: number; Description: string }[]).find((row) => row.Description === order.number)?.Number;
    return number === undefined ? null : String(number);
  },
};

const rest: Driver = {
  name: T("the accounting software", "نرم‌افزار حسابداری"),
  label: T("Square or custom REST", "وب‌سرویس اختصاصی REST"),
  host: "https://erp.example",
  code: (id) => String(1000 + id),
  createInvoice: (order) => ({
    method: "POST",
    path: `${rest.host}/invoices`,
    headers: { Authorization: "Bearer ••••••", "Idempotency-Key": order.uuid },
    body: {
      external_ref: order.number,
      issued_at: `${day(order)}T${timeOf(order)}+03:30`,
      total: order.total,
      items: order.items.map((item) => ({ code: codeOf(item.variant, "rest"), quantity: item.quantity, unit_price: item.unitPrice, discount: item.discount })),
    },
  }),
  invoiceNumber: ({ status, body }) => (status < 300 ? (body as { number: string }).number : { refused: (body as { message?: string }).message ?? `HTTP ${status}` }),
  foundNumber: () => null,
};

export const drivers: Record<DriverName, Driver> = { holoo, sepidar, rest };
