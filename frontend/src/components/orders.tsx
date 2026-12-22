import { useState, type FormEvent } from "react";
import { FileText, Minus, Plus, Truck, X } from "lucide-react";
import { ago, fa, latinDigits, toman } from "../lib/format";
import { shop, useNow, useShop } from "../shop";
import { calculate } from "../sim/money";
import type { ApiFailure, OrderStatus, OrderSummary } from "../sim/types";
import { InvoiceDialog, LabelDialog } from "./invoice";
import { Button, Chip, cn, Dialog, Field, inputStyle, toneText, type Tone } from "./ui";

const statusChip: Record<OrderStatus, { tone: Tone; text: string }> = {
  reserved: { tone: "wait", text: "در صف انتظار فاکتور" },
  invoiced: { tone: "ok", text: "فاکتور شد" },
  shortage: { tone: "out", text: "کسری انبار" },
  cancelled: { tone: "idle", text: "لغو شد" },
};

export function Orders({ selected }: { selected: string }) {
  const { dashboard: { orders } } = useShop();
  const now = useNow();
  const [open, setOpen] = useState<{ view: "checkout" } | { view: "invoice" | "label"; number: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const close = (): void => setOpen(null);

  const cancel = (number: string): void => {
    const { status, body } = shop.cancel(number);
    setNotice(status === 200 ? { tone: "ok", text: `سفارش ${number} لغو شد و کفش به فروش برگشت.` } : { tone: "out", text: (body as ApiFailure).message });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <p className="min-w-0 flex-1 basis-60 text-muted">هر سفارش یک فاکتور چاپی با شمارهٔ مالیاتی و یک برچسب پستی دارد.</p>
        <Button look="solid" onClick={() => setOpen({ view: "checkout" })}><Plus size={17} aria-hidden />سفارش تازه</Button>
      </div>
      <p aria-live="polite" className={cn("px-4 pb-3 text-[0.8125rem]", notice ? toneText(notice.tone) : "hidden")}>{notice?.text}</p>

      <ul className="divide-y divide-line border-t border-line">
        {orders.map((order) => (
          <li key={order.number} className="grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto] lg:items-center">
            <div className="leading-7">
              <p className="font-bold">{order.customer_name}</p>
              <p className="text-[0.8125rem] text-muted"><bdi dir="ltr">{order.number}</bdi>، {ago(order.created_at, now)}</p>
            </div>
            <p className="font-extrabold sm:text-end lg:text-start">{toman(order.total)}</p>
            <div className="leading-7">
              <Chip tone={statusChip[order.status].tone}>{statusChip[order.status].text}</Chip>
              {order.status === "shortage" && <p className="mt-1 text-[0.8125rem] leading-6 text-muted">کفش هم‌زمان در مغازه فروخته شده است. با مشتری تماس بگیرید.</p>}
            </div>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Button small onClick={() => setOpen({ view: "invoice", number: order.number })}><FileText size={16} aria-hidden />فاکتور</Button>
              <Button small onClick={() => setOpen({ view: "label", number: order.number })}><Truck size={16} aria-hidden />برچسب پستی</Button>
              {(order.status === "reserved" || order.status === "shortage") && <Button small look="quiet" onClick={() => cancel(order.number)}>لغو سفارش</Button>}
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

function Checkout({ first, onClose, onDone }: { first: string; onClose: () => void; onDone: (number: string) => void }) {
  const { dashboard: { variants } } = useShop();
  const inStock = variants.filter((variant) => variant.channels.site.stock > 0);
  const [lines, setLines] = useState([{ sku: (inStock.find((variant) => variant.sku === first) ?? inStock[0])?.sku ?? first, quantity: 1 }]);
  const [customer, setCustomer] = useState({ name: "مریم محمدی", phone: "09500000005", address: "مشهد، بلوار سجاد، پلاک ۴۴" });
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
    const { status, body } = await shop.buy(lines, { ...customer, phone: latinDigits(customer.phone).trim() }, key);
    setBusy(false);
    if (status < 300) return onDone((body as OrderSummary).number);

    const { code, message, other_sizes: sizes = [] } = body as ApiFailure;
    setKey(crypto.randomUUID());
    setFailure(code ? { order: `${message}${sizes.length > 0 ? ` سایزهای موجود: ${sizes.map((size) => fa(Number(size))).join("، ")}` : ""}` } : { phone: message });
  };

  return (
    <Dialog title="سفارش تازه از سایت" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-4">
        <ul className="divide-y divide-line border-y border-line">
          {lines.map(({ sku, quantity }) => {
            const variant = find(sku);
            const set = (value: number): void => edit(lines.map((line) => (line.sku === sku ? { sku, quantity: value } : line)));
            return (
              <li key={sku} className="flex flex-wrap items-center gap-3 py-2">
                <p className="min-w-0 flex-1 basis-44 leading-7">{variant.title}، {variant.color}، سایز {fa(Number(variant.size))}<br /><span className="font-bold">{toman(variant.final_price)}</span></p>
                <span className="inline-flex items-center rounded-label border border-line">
                  <button type="button" aria-label="یکی کمتر" disabled={quantity === 1} onClick={() => set(quantity - 1)} className="grid size-10 place-items-center disabled:opacity-35"><Minus size={16} aria-hidden /></button>
                  <span className="min-w-7 text-center font-bold">{fa(quantity)}</span>
                  <button type="button" aria-label="یکی بیشتر" disabled={quantity >= variant.channels.site.stock} onClick={() => set(quantity + 1)} className="grid size-10 place-items-center disabled:opacity-35"><Plus size={16} aria-hidden /></button>
                </span>
                <Button look="quiet" small aria-label="حذف از سفارش" disabled={lines.length === 1} onClick={() => edit(lines.filter((line) => line.sku !== sku))} className="px-2"><X size={16} aria-hidden /></Button>
              </li>
            );
          })}
        </ul>
        {rest.length > 0 && (
          <Field label="افزودن کفش دیگر">
            <select value="" onChange={(event) => edit([...lines, { sku: event.target.value, quantity: 1 }])} className={inputStyle}>
              <option value="" disabled>یک کفش انتخاب کنید</option>
              {rest.map((variant) => <option key={variant.sku} value={variant.sku}>{variant.title}، {variant.color}، سایز {fa(Number(variant.size))}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="نام خریدار"><input required value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} className={inputStyle} /></Field>
          <Field label="موبایل" error={failure.phone}><input required inputMode="tel" dir="ltr" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} className={inputStyle} /></Field>
        </div>
        <Field label="نشانی"><input required value={customer.address} onChange={(event) => setCustomer({ ...customer, address: event.target.value })} className={inputStyle} /></Field>
        <dl className="space-y-1 rounded-label bg-floor p-3">
          <div className="flex justify-between"><dt className="text-muted">جمع کالاها</dt><dd>{toman(totals.net)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">مالیات بر ارزش افزوده، ۱۰٪</dt><dd>{toman(totals.vat)}</dd></div>
          <div className="flex justify-between text-base font-extrabold"><dt>مبلغ پرداختی</dt><dd>{toman(totals.total)}</dd></div>
        </dl>
        {failure.order && <p role="alert" className="text-[0.8125rem] leading-6 text-out">{failure.order}</p>}
        <Button type="submit" look="solid" disabled={busy} className="w-full">{busy ? "در حال ثبت" : "ثبت سفارش و دیدن فاکتور"}</Button>
      </form>
    </Dialog>
  );
}
