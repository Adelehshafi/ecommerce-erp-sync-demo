import { useState, type FormEvent } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { fa, latinDigits, toman } from "../lib/format";
import { photo, shop, useShop } from "../shop";
import { riskMessage, withoutVat } from "../sim/money";
import type { VariantView } from "../sim/types";
import { Button, Chip, cn, Field, inputStyle, toneText, type Tone } from "./ui";

/** All sizes of one colour that have the same price. */
interface Shoe {
  image: string;
  name: string;
  skus: string[];
  price: number;
  floor: number;
  others: number;
}

function shoesOf(variants: VariantView[]): Shoe[] {
  const shoes = new Map<string, Shoe>();

  for (const { sku, image, title, color, final_price: price, floor_price: floor } of variants) {
    const shoe = shoes.get(`${image}:${price}`) ?? { image, name: `${title}، ${color}`, skus: [], price, floor, others: shop.competitor(image) };
    shoe.skus.push(sku);
    shoes.set(`${image}:${price}`, shoe);
  }

  return [...shoes.values()];
}

function verdict({ price, floor, others }: Shoe): { tone: Tone; text: string; target?: number; action?: string } {
  if (price <= others) return { tone: "ok", text: "ارزان‌ترین در ترب" };
  if (others >= floor) return { tone: "low", text: `${toman(price - others)} گران‌تر`, target: others, action: "هم‌قیمت شو" };
  if (price > floor) return { tone: "out", text: "رقیب زیر کف سود شماست", target: floor, action: "تا کف سود پایین بیا" };
  return { tone: "idle", text: "روی کف سود؛ پایین‌تر نروید" };
}

export function Pricing({ selected, onSelect }: { selected: string; onSelect: (sku: string) => void }) {
  const { dashboard } = useShop();
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const shoes = shoesOf(dashboard.variants);
  const current = shoes.find((shoe) => shoe.skus.includes(selected))!;

  const change = async (shoe: Shoe, finalPrice: number): Promise<void> => {
    onSelect(shoe.skus.includes(selected) ? selected : shoe.skus[0]);
    const answer = await shop.reprice(shoe.skus, withoutVat(finalPrice));
    const held = answer?.body.held?.length ? shop.getSnapshot().dashboard.price_holds.find((hold) => hold.id === answer.body.held![0]) : undefined;

    setNotice(!answer ? { tone: "low", text: "اینترنت مغازه قطع است. قیمت تازه بعد از وصل شدن می‌رسد." }
      : held ? { tone: "out", text: `نگه داشته شد. ${riskMessage[held.risk]} در بخش «صف و خطاها» تصمیم بگیرید.` }
      : { tone: "ok", text: `قیمت تازه پذیرفته شد و به سایت و ترب می‌رود.` });
  };

  return (
    <div className="grid gap-x-8 gap-y-6 p-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-label="مقایسهٔ قیمت">
        <h3 className="font-bold">قیمت شما کنار ارزان‌ترین فروشگاه دیگر</h3>
        <p className="mt-1 max-w-[70ch] text-[0.8125rem] leading-6 text-muted">
          قیمت رقیب‌ها ساختگی است؛ ترب آن را با وب‌سرویس نمی‌دهد و در کار واقعی باید دستی یا از منبع مجاز وارد شود.
        </p>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {shoes.map((shoe) => {
            const { tone, text, target, action } = verdict(shoe);
            return (
              <li key={`${shoe.image}:${shoe.price}`} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1.1fr)_12.5rem]">
                <img src={photo(shoe.image)} alt="" className="size-14 rounded-label" />
                <div className="min-w-0 leading-7">
                  <p className="font-semibold">{shoe.name}{shoe.skus.length < 4 && ` (${fa(shoe.skus.length)} سایز)`}</p>
                  <p className="font-extrabold">{toman(shoe.price)}</p>
                </div>
                <Ladder {...shoe} />
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 md:col-span-1 md:flex-col md:items-start md:gap-1.5">
                  <Chip tone={tone}>{text}</Chip>
                  {target !== undefined && <Button small onClick={() => void change(shoe, target)}>{action}</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <aside className="space-y-6">
        <PriceForm key={`${current.image}:${current.price}`} shoe={current} onChange={(price) => void change(current, price)} />
        <p aria-live="polite" className={cn("text-[0.8125rem] leading-6", notice ? toneText(notice.tone) : "hidden")}>{notice?.text}</p>
        <TorobSync />
      </aside>

      <FeedPreview />
    </div>
  );
}

/** Three prices on one line; the hatched part is where the margin is gone. */
function Ladder({ price, floor, others }: Shoe) {
  const from = Math.min(floor, others) * 0.94;
  const to = Math.max(price, others) * 1.03;
  const at = (value: number): string => `${((value - from) / (to - from)) * 100}%`;

  return (
    <div className="col-span-2 md:col-span-1">
      <div aria-hidden className="relative h-5">
        <span className="absolute inset-x-0 top-1/2 h-px bg-beam" />
        <span className="ladder-loss absolute inset-y-1 start-0 border-e-2 border-out" style={{ width: at(floor) }} />
        <span className="absolute top-1/2 size-3 translate-x-1/2 -translate-y-1/2 rotate-45 border-2 border-muted bg-sheet transition-[inset-inline-start] duration-500" style={{ insetInlineStart: at(others) }} />
        <span className="absolute top-1/2 size-3.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-ink transition-[inset-inline-start] duration-500" style={{ insetInlineStart: at(price) }} />
      </div>
      <dl className="mt-1 flex flex-wrap gap-x-3 text-xs leading-5 text-muted">
        <div aria-hidden className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink" />شما</div>
        <div className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-0.5 bg-out" /><dt>کف سود</dt><dd>{toman(floor)}</dd></div>
        <div className="flex items-center gap-1.5"><span aria-hidden className="size-2 rotate-45 border-[1.5px] border-muted" /><dt>رقیب</dt><dd>{toman(others)}</dd></div>
      </dl>
    </div>
  );
}

function PriceForm({ shoe, onChange }: { shoe: Shoe; onChange: (finalPrice: number) => void }) {
  const [amount, setAmount] = useState(shoe.price / 10);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (amount > 0) onChange(amount * 10);
  };

  return (
    <form onSubmit={submit}>
      <h3 className="font-bold">تغییر قیمت در نرم‌افزار حسابداری</h3>
      <p className="mb-3 text-[0.8125rem] text-muted">{shoe.name}</p>
      <Field label="قیمت تازه با مالیات (تومان)">
        <input
          inputMode="numeric"
          autoComplete="off"
          value={amount === 0 ? "" : fa(amount)}
          onChange={(event) => setAmount(Number(latinDigits(event.target.value).replace(/\D/g, "").slice(0, 9)))}
          className={cn(inputStyle, "font-bold")}
        />
      </Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="submit" look="solid" disabled={amount === 0 || amount * 10 === shoe.price}>ثبت قیمت تازه</Button>
        <Button look="quiet" onClick={() => setAmount(Math.round(shoe.price / 100))}>یک صفر جا بینداز</Button>
      </div>
    </form>
  );
}

function TorobSync() {
  const [state, setState] = useState<"idle" | "busy" | { products: number; ms: number }>("idle");

  const sync = async (): Promise<void> => {
    setState("busy");
    setState(await shop.syncTorob());
  };

  return (
    <div className="border-t border-line pt-4">
      <Button look="solid" disabled={state === "busy"} onClick={() => void sync()} className="w-full">
        <RefreshCw size={16} aria-hidden className={cn(state === "busy" && "animate-spin")} />همگام‌سازی فوری قیمت با ربات ترب
      </Button>
      <p aria-live="polite" className="mt-2 min-h-12 text-[0.8125rem] leading-6 text-muted">
        {state === "idle" ? "به ترب خبر می‌دهیم کدام صفحه‌ها عوض شده؛ ربات ترب برمی‌گردد و قیمت‌ها را می‌خواند."
          : state === "busy" ? "در صف ترب"
          : <span className="text-ok">ربات ترب {fa(state.products)} کالا را خواند؛ زمان پاسخ {fa(state.ms)} میلی‌ثانیه (شبیه‌سازی).</span>}
      </p>
    </div>
  );
}

function FeedPreview() {
  useShop();
  const [copied, setCopied] = useState<boolean | null>(null);
  const feed = shop.feed();
  const json = JSON.stringify(feed, null, 2);

  const copy = async (): Promise<void> => {
    setCopied(await navigator.clipboard.writeText(json).then(() => true, () => false));
    setTimeout(() => setCopied(null), 2500);
  };

  return (
    <section aria-label="خروجی ترب" className="min-w-0 lg:col-span-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-bold">خروجی JSON برای ترب</h3>
        <p className="min-w-0 flex-1 basis-60 text-[0.8125rem] text-muted">{fa(feed.products.length)} کالا، با ساختار Product API نسخهٔ ۳ ترب</p>
        <Button small onClick={() => void copy()}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied === null ? "کپی خروجی" : copied ? "کپی شد" : "مرورگر اجازه نداد"}
        </Button>
      </div>
      <pre dir="ltr" tabIndex={0} aria-label="خروجی JSON" className="mt-3 max-h-80 overflow-auto rounded-label bg-floor p-3 text-start font-mono text-xs leading-5">{json}</pre>
    </section>
  );
}
