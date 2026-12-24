import { useState, type FormEvent } from "react";
import { FileText, Minus, Plus, Truck, X } from "lucide-react";
import { ago, comma, money, normalizePhone, num } from "../lib/format";
import { T } from "../lib/lang";
import { useKept } from "../lib/session";
import { shop, useNow, useShop } from "../shop";
import { calculate } from "../sim/money";
import type { ApiFailure, OrderStatus, OrderSummary, VariantView } from "../sim/types";
import { InvoiceDialog, LabelDialog } from "./invoice";
import { Button, Chip, cn, Dialog, Field, inputStyle, toneText, type Tone } from "./ui";

const statusChip: Record<OrderStatus, { tone: Tone; text: string }> = {
  reserved: { tone: "wait", text: T("Waiting for invoice", "در صف انتظار فاکتور") },
  invoiced: { tone: "ok", text: T("Invoiced", "فاکتور شد") },
  shortage: { tone: "out", text: T("Short on stock", "کسری انبار") },
  cancelled: { tone: "idle", text: T("Canceled", "لغو شد") },
};

export function Orders({ selected }: { selected: string }) {
  const { dashboard: { orders } } = useShop();
  const now = useNow();
  const [open, setOpen] = useKept<{ view: "checkout" } | { view: "invoice" | "label"; number: string } | null>("orders.open", null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const close = (): void => setOpen(null);

  const cancel = (number: string): void => {
    const { status, body } = shop.cancel(number);
    setNotice(status === 200 ? { tone: "ok", text: T(`Order ${number} was canceled, and the shoes are back on sale.`, `سفارش ${number} لغو شد و کفش به فروش برگشت.`) } : { tone: "out", text: (body as ApiFailure).message });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <p className="min-w-0 flex-1 basis-60 text-muted">{T("Every order has a printable invoice with a check number, a QR code, and a shipping label.", "هر سفارش یک فاکتور چاپی با شمارهٔ مالیاتی و یک برچسب پستی دارد.")}</p>
        <Button look="solid" onClick={() => setOpen({ view: "checkout" })}><Plus size={17} aria-hidden />{T("New order", "سفارش تازه")}</Button>
      </div>
      <p aria-live="polite" className={cn("px-4 pb-3 text-[0.8125rem]", notice ? toneText(notice.tone) : "hidden")}>{notice?.text}</p>

      <ul className="divide-y divide-line border-t border-line">
        {orders.map((order) => (
          <li key={order.number} className="grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto] lg:items-center">
            <div className="leading-7">
              <p className="font-bold">{order.customer_name}</p>
              <p className="text-[0.8125rem] text-muted"><bdi dir="ltr">{order.number}</bdi>{comma}{ago(order.created_at, now)}</p>
            </div>
            <p className="font-extrabold sm:text-end lg:text-start">{money(order.total)}</p>
            <div className="leading-7">
              <Chip tone={statusChip[order.status].tone}>{statusChip[order.status].text}</Chip>
              {order.status === "shortage" && <p className="mt-1 text-[0.8125rem] leading-6 text-muted">{T("The shoes were sold in the store at the same time. Please contact the customer.", "کفش هم‌زمان در مغازه فروخته شده است. با مشتری تماس بگیرید.")}</p>}
            </div>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Button small onClick={() => setOpen({ view: "invoice", number: order.number })}><FileText size={16} aria-hidden />{T("Invoice", "فاکتور")}</Button>
              <Button small onClick={() => setOpen({ view: "label", number: order.number })}><Truck size={16} aria-hidden />{T("Shipping label", "برچسب پستی")}</Button>
              {(order.status === "reserved" || order.status === "shortage") && <Button small look="quiet" onClick={() => cancel(order.number)}>{T("Cancel order", "لغو سفارش")}</Button>}
            </div>
          </li>
        ))}
      </ul>

      {open?.view === "checkout" && <Checkout first={selected} onClose={close} onDone={(number) => setOpen({ view: "invoice", number })} />}
      {open?.view === "invoice" && <InvoiceDialog number={open.number} onClose={close} />}
      {open?.view === "label" && <LabelDialog number={open.number} onClose={close} />}
    </div>
  );
}

const NEW_CUSTOMER = { name: T("Olivia Brown", "مریم محمدی"), phone: T("+1 202 555 0145", "09500000005"), address: T("44 Pine Street, Seattle, WA 98101", "مشهد، بلوار سجاد، پلاک ۴۴") };

const nameOf = ({ title, color, size }: VariantView): string => [title, color, `${T("size", "سایز")} ${num(Number(size))}`].join(comma);

function Checkout({ first, onClose, onDone }: { first: string; onClose: () => void; onDone: (number: string) => void }) {
  const { dashboard: { variants } } = useShop();
  const inStock = variants.filter((variant) => variant.channels.site.stock > 0);
  const [lines, setLines] = useKept("checkout.lines", () => [{ sku: (inStock.find((variant) => variant.sku === first) ?? inStock[0])?.sku ?? first, quantity: 1 }]);
  const [customer, setCustomer] = useKept("checkout.customer", NEW_CUSTOMER);
  // One key per form: pressing the button twice cannot place two orders.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [failure, setFailure] = useState<{ phone?: string; order?: string }>({});
  const [busy, setBusy] = useState(false);
  const find = (sku: string) => variants.find((variant) => variant.sku === sku)!;
  const totals = calculate(lines.map((line) => ({ unit_price: find(line.sku).price, quantity: line.quantity, discount: 0 })));
  const rest = inStock.filter((variant) => !lines.some((line) => line.sku === variant.sku));

  const edit = (next: typeof lines): void => {
    setLines(next);
    setKey(crypto.randomUUID());
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const { status, body } = await shop.buy(lines, { ...customer, phone: normalizePhone(customer.phone) }, key);
    setBusy(false);
    if (status < 300) return onDone((body as OrderSummary).number);

    const { code, message, other_sizes: sizes = [] } = body as ApiFailure;
    setKey(crypto.randomUUID());
    setFailure(code ? { order: `${message}${sizes.length > 0 ? `${T(" Available sizes:", " سایزهای موجود:")} ${sizes.map((size) => num(Number(size))).join(comma)}` : ""}` } : { phone: message });
  };

  return (
    <Dialog title={T("New website order", "سفارش تازه از سایت")} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-4">
        <ul className="divide-y divide-line border-y border-line">
          {lines.map(({ sku, quantity }) => {
            const variant = find(sku);
            const set = (value: number): void => edit(lines.map((line) => (line.sku === sku ? { sku, quantity: value } : line)));
            return (
              <li key={sku} className="flex flex-wrap items-center gap-3 py-2">
                <p className="min-w-0 flex-1 basis-44 leading-7">{nameOf(variant)}<br /><span className="font-bold">{money(variant.final_price)}</span></p>
                <span className="inline-flex items-center rounded-label border border-line">
                  <button type="button" aria-label={T("One fewer", "یکی کمتر")} disabled={quantity === 1} onClick={() => set(quantity - 1)} className="grid size-10 max-md:size-11 place-items-center disabled:opacity-35"><Minus size={16} aria-hidden /></button>
                  <span className="min-w-7 text-center font-bold">{num(quantity)}</span>
                  <button type="button" aria-label={T("One more", "یکی بیشتر")} disabled={quantity >= variant.channels.site.stock} onClick={() => set(quantity + 1)} className="grid size-10 max-md:size-11 place-items-center disabled:opacity-35"><Plus size={16} aria-hidden /></button>
                </span>
                <Button look="quiet" small aria-label={T("Remove from order", "حذف از سفارش")} disabled={lines.length === 1} onClick={() => edit(lines.filter((line) => line.sku !== sku))} className="px-2"><X size={16} aria-hidden /></Button>
              </li>
            );
          })}
        </ul>
        {rest.length > 0 && (
          <Field label={T("Add another shoe", "افزودن کفش دیگر")}>
            <select value="" onChange={(event) => edit([...lines, { sku: event.target.value, quantity: 1 }])} className={inputStyle}>
              <option value="" disabled>{T("Choose a shoe", "یک کفش انتخاب کنید")}</option>
              {rest.map((variant) => <option key={variant.sku} value={variant.sku}>{nameOf(variant)}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T("Customer name", "نام خریدار")}><input required value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} className={inputStyle} /></Field>
          <Field label={T("Mobile number", "موبایل")} error={failure.phone}><input required inputMode="tel" dir="ltr" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} className={inputStyle} /></Field>
        </div>
        <Field label={T("Address", "نشانی")}><input required value={customer.address} onChange={(event) => setCustomer({ ...customer, address: event.target.value })} className={inputStyle} /></Field>
        <dl className="space-y-1 rounded-label bg-floor p-3">
          <div className="flex justify-between"><dt className="text-muted">{T("Subtotal", "جمع کالاها")}</dt><dd>{money(totals.net)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{T("Sales tax or VAT, 10% sample rate", "مالیات بر ارزش افزوده، ۱۰٪")}</dt><dd>{money(totals.vat)}</dd></div>
          <div className="flex justify-between text-base font-extrabold"><dt>{T("Total", "مبلغ پرداختی")}</dt><dd>{money(totals.total)}</dd></div>
        </dl>
        {failure.order && <p role="alert" className="text-[0.8125rem] leading-6 text-out">{failure.order}</p>}
        <Button type="submit" look="solid" disabled={busy} className="w-full">{busy ? T("Placing order…", "در حال ثبت") : T("Place order and view invoice", "ثبت سفارش و دیدن فاکتور")}</Button>
      </form>
    </Dialog>
  );
}
