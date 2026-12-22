import { useState, type CSSProperties, type ReactNode } from "react";
import { Globe, ListOrdered, ShoppingBag, Store, Tags, WifiOff } from "lucide-react";
import { fa, faDigits, fromNow, toman } from "../lib/format";
import { photo, shop, swatches, useNow, useShop } from "../shop";
import { drivers } from "../sim/drivers";
import type { Flight, Leg } from "../sim/runtime";
import type { ApiFailure, DriverName, ListingState, MessageView, VariantView } from "../sim/types";
import { Button, Chip, Choice, cn, Digits, stockTone, Switch, toneText, type Tone } from "./ui";

const SLOTS = 10;
const VISITOR = { name: "مشتری سایت", phone: "09500000004", address: "تبریز، خیابان ارتش، پلاک ۷" };

export const listingChip: Record<ListingState, { tone: Tone; text: string }> = {
  synced: { tone: "ok", text: "همگام‌سازی شده" },
  queued: { tone: "wait", text: "در صف انتظار" },
  mismatch: { tone: "out", text: "ناهماهنگ" },
};

/** The same shoe in the three places a customer can meet it. */
export function Board({ sku, onSelect }: { sku: string; onSelect: (sku: string) => void }) {
  const { dashboard, flights, online } = useShop();
  const variant = dashboard.variants.find((one) => one.sku === sku)!;

  return (
    <section aria-label="یک کفش در سه جا" id="board" className="scroll-mt-4">
      <Picker variants={dashboard.variants} current={variant} onSelect={onSelect} />
      <div className="board mt-3">
        <ShopSide variant={variant} />
        <Pipe area="to-shop" legs={["shop-hub", "hub-shop"]} flights={flights} broken={!online} />
        <Hub messages={dashboard.messages} />
        <Pipe area="to-site" legs={["hub-site", "site-hub"]} flights={flights} />
        <Pipe area="to-torob" legs={["hub-torob", "torob-hub"]} flights={flights} />
        <SiteSide key={sku} variant={variant} />
        <TorobSide variant={variant} />
      </div>
    </section>
  );
}

function Picker({ variants, current, onSelect }: { variants: VariantView[]; current: VariantView; onSelect: (sku: string) => void }) {
  const { books } = useShop();
  const shoes = variants.filter((one, index) => variants.findIndex((other) => other.image === one.image) === index);
  const sizes = variants.filter((one) => one.image === current.image);
  const sameSize = (image: string): string => variants.find((one) => one.image === image && one.size === current.size)!.sku;

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div role="group" aria-label="انتخاب کفش" className="flex gap-2">
        {shoes.map((shoe) => (
          <button
            key={shoe.image}
            type="button"
            aria-pressed={shoe.image === current.image}
            aria-label={`${shoe.title} ${shoe.color}`}
            onClick={() => onSelect(sameSize(shoe.image))}
            className="overflow-hidden rounded-label opacity-65 transition-opacity hover:opacity-100 aria-pressed:opacity-100 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-ink"
          >
            <img src={photo(shoe.image)} alt="" className="size-12 sm:size-14" />
          </button>
        ))}
      </div>
      <p className="min-w-0 text-base font-bold">{current.title}، {current.color}</p>
      <div role="group" aria-label="انتخاب سایز" className="flex gap-1.5 sm:ms-auto">
        {sizes.map((one) => {
          const pairs = books.get(one.sku) ?? 0;
          return (
            <button
              key={one.sku}
              type="button"
              aria-pressed={one.sku === current.sku}
              onClick={() => onSelect(one.sku)}
              className="min-w-14 rounded-label border border-line bg-sheet px-2 py-1 text-center leading-5 transition-colors hover:bg-raised aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-floor"
            >
              <span className="block font-bold">{fa(Number(one.size))}</span>
              <span className={cn("block text-xs", one.sku !== current.sku && toneText(stockTone(pairs)))}>{pairs > 0 ? `${fa(pairs)} جفت` : "ندارد"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Place({ area, icon, title, extra, children }: { area: string; icon: ReactNode; title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section style={{ gridArea: area }} className={cn("flex min-w-0 flex-col rounded-sheet bg-sheet p-3 sm:p-4", area === "site" && "me-1.5 lg:me-0 lg:mb-3", area === "torob" && "ms-1.5 lg:ms-0")}>
      <header className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-muted">{icon}</span>
        <h2 className="me-auto font-bold">{title}</h2>
        {extra}
      </header>
      {children}
    </section>
  );
}

function ShopSide({ variant }: { variant: VariantView }) {
  const { books, dashboard, online, unreported } = useShop();
  const { driver } = dashboard.accounting;
  const pairs = books.get(variant.sku) ?? 0;

  return (
    <Place
      area="shop"
      icon={<Store size={20} aria-hidden />}
      title="مغازه"
      extra={<Switch on={online} onChange={(on) => void shop.setLine(on)}>{online ? "اینترنت وصل است" : "اینترنت قطع است"}</Switch>}
    >
      {!online && <p className="mb-2 text-[0.8125rem] leading-6 text-low">از حالا هر ثانیهٔ این صفحه، یک دقیقهٔ مغازه است.</p>}
      <Shelf pairs={pairs} reserved={variant.reserved} size={variant.size} color={variant.color} />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="flex items-center gap-2">
          <Digits value={pairs} className={cn("text-5xl font-extrabold", toneText(stockTone(pairs)))} />
          جفت در قفسه
        </p>
        {variant.reserved > 0 && <Chip tone="wait">{fa(variant.reserved)} جفت رزرو آنلاین</Chip>}
        {unreported > 0 && <Chip tone="low">{fa(unreported)} فروش هنوز خبر داده نشده</Chip>}
      </div>
      <Button look="solid" disabled={pairs < 1} onClick={() => void shop.sell(variant.sku)} className="mt-3 flex-col gap-0 py-2 leading-6">
        <span className="text-[0.9375rem]">ثبت فاکتور فروش حضوری در نرم‌افزار {drivers[driver].name}</span>
        <span className="text-xs font-normal">(صدور فاکتور کفش سایز {fa(Number(variant.size))})</span>
      </Button>
      <p className="mt-4 mb-1.5 text-[0.8125rem] text-muted">این مغازه با کدام نرم‌افزار کار می‌کند؟</p>
      <Choice<DriverName>
        label="نرم‌افزار حسابداری"
        value={driver}
        onChange={(name) => shop.setDriver(name)}
        options={(["holoo", "sepidar", "rest"] as const).map((name) => ({ value: name, label: drivers[name].label }))}
      />
    </Place>
  );
}

function Shelf({ pairs, reserved, size, color }: { pairs: number; reserved: number; size: string; color: string }) {
  const box = (index: number) => (
    <div key={index} className="shoebox" data-full={index < pairs} data-reserved={index < pairs && index >= pairs - reserved}>
      <div>
        <b>
          {index >= pairs - reserved && index < pairs ? "رزرو" : <><i style={{ background: swatches[color] }} />{fa(Number(size))}</>}
        </b>
      </div>
    </div>
  );

  return (
    <div className="@container relative" role="img" aria-label={pairs > 0 ? `${fa(pairs)} جعبه در قفسه` : "قفسه خالی است"}>
      {[0, SLOTS / 2].map((from) => <div key={from} className="rack" data-spare={from > 0 && from >= pairs}>{Array.from({ length: SLOTS / 2 }, (_, index) => box(from + index))}</div>)}
      {pairs > SLOTS && <p className="mt-1 text-[0.8125rem] text-muted">و {fa(pairs - SLOTS)} جفت دیگر</p>}
    </div>
  );
}

function Pipe({ area, legs, flights, broken = false }: { area: string; legs: [Leg, Leg]; flights: Flight[]; broken?: boolean }) {
  return (
    <div aria-hidden className="pipe" style={{ gridArea: area }} data-broken={broken}>
      {broken && (
        <span className="absolute inset-0 m-auto flex h-7 w-fit items-center gap-1 rounded-label bg-floor px-1.5 text-xs font-bold text-out"><WifiOff size={14} />قطع</span>
      )}
      {flights.filter((flight) => legs.includes(flight.leg)).map((flight) => (
        <span
          key={flight.id}
          data-back={flight.leg === legs[1]}
          style={{ "--lane": (flight.id % 3) - 1 } as CSSProperties}
          className="flight rounded-label bg-[#f8f3e9] px-2 text-xs leading-6 font-bold whitespace-nowrap text-[#2a1f13] shadow-md"
        >
          {flight.label}
        </span>
      ))}
    </div>
  );
}

function Hub({ messages }: { messages: MessageView[] }) {
  const { dashboard, journey, online } = useShop();
  const now = useNow();
  const waiting = messages.filter((message) => message.status === "pending" || message.status === "sending");
  const place = { erp: drivers[dashboard.accounting.driver].name, site: "سایت", torob: "ترب" };

  return (
    <Place area="hub" icon={<ListOrdered size={20} aria-hidden />} title="صف ارسال">
      <p className="flex items-center gap-2 lg:mt-auto">
        <Digits value={waiting.length} className={cn("text-5xl font-extrabold", waiting.length > 0 ? "text-wait" : "text-muted")} />
        {waiting.length > 0 ? "پیام در راه" : "همه‌چیز رسیده است"}
      </p>
      <ul className="mt-2 space-y-1 text-[0.8125rem] leading-6 text-muted">
        {waiting.slice(0, 4).map((message) => (
          <li key={message.id} className="flex flex-wrap gap-x-2">
            <span className="text-ink">{message.channel === "erp" ? "فاکتور برای" : "خبر به"} {place[message.channel]}</span>
            {message.status === "sending" ? "در حال ارسال" : `تلاش بعدی: ${fromNow(message.next_attempt_at, now)}`}
          </li>
        ))}
        {waiting.length > 4 && <li>و {fa(waiting.length - 4)} پیام دیگر</li>}
      </ul>
      <p aria-live="polite" className="mt-3 min-h-12 border-t border-line pt-2 text-[0.8125rem] leading-6 text-muted lg:mb-auto">
        {!online ? "مغازه جواب نمی‌دهد. پیامش در صف می‌ماند و گم نمی‌شود."
          : !journey ? "یک فاکتور ثبت کنید تا مسیرش را ببینید."
          : journey.tookMs === null || waiting.length > 0 ? "خبر تغییر در راه است."
          : <span className="text-ok">هر سه جا در {faDigits((journey.tookMs / 1000).toFixed(1).replace(".", "٫"))} ثانیه یکی شد.</span>}
      </p>
    </Place>
  );
}

function SiteSide({ variant }: { variant: VariantView }) {
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { stock, price, state } = variant.channels.site;

  const buy = async (): Promise<void> => {
    setBusy(true);
    const answer = await shop.buy([{ sku: variant.sku, quantity: 1 }], VISITOR);
    const failure = answer.body as ApiFailure;
    const sizes = (failure.other_sizes ?? []).map((size) => fa(Number(size))).join("، ");

    setBusy(false);
    setNotice(answer.status === 201
      ? { tone: "ok", text: "سفارش ثبت شد؛ فاکتورش در بخش «سفارش و فاکتور» است." }
      : { tone: "out", text: `${failure.message}${sizes && ` سایزهای موجود: ${sizes}`}` });
  };

  return (
    <Place area="site" icon={<Globe size={20} aria-hidden />} title="سایت" extra={<Chip tone={listingChip[state].tone}>{listingChip[state].text}</Chip>}>
      <div className="flex flex-col gap-3 sm:flex-row">
        <img src={photo(variant.image)} alt={`${variant.title} ${variant.color}`} className="aspect-4/3 w-full rounded-label object-cover sm:aspect-square sm:w-28" />
        <div className="min-w-0 leading-7">
          <p className="font-semibold">{variant.title}، سایز {fa(Number(variant.size))}</p>
          <p className="font-extrabold">{toman(price)}</p>
          <p className={cn("font-semibold", toneText(stockTone(stock)))}>
            {stock === 0 ? "ناموجود در انبار" : stock <= 2 ? `فقط ${fa(stock)} جفت مانده` : `${fa(stock)} جفت موجود است`}
          </p>
        </div>
      </div>
      {variant.held_back > 0 && <p className="mt-2 text-[0.8125rem] leading-6 text-low">مغازه جواب نمی‌دهد، پس یک جفت از هر سایز احتیاطی کنار مانده است.</p>}
      <Button className="mt-3" disabled={busy || stock === 0} onClick={() => void buy()}>
        <ShoppingBag size={17} aria-hidden />{stock === 0 ? "ناموجود در انبار" : "خرید همین سایز"}
      </Button>
      <p aria-live="polite" className={cn("text-[0.8125rem] leading-6", notice ? "mt-2" : false, notice ? toneText(notice.tone) : false)}>{notice?.text}</p>
    </Place>
  );
}

function TorobSide({ variant }: { variant: VariantView }) {
  const { stock, price, state } = variant.channels.torob;
  const chip = state === "queued" ? { tone: "wait" as const, text: "در صف ترب" } : listingChip[state];
  const rows = [
    { name: "کفش رهسپار", price, available: stock > 0, ours: true },
    { name: "فروشگاه دیگر", price: shop.competitor(variant.image), available: true, ours: false },
  ].sort((a, b) => Number(b.available) - Number(a.available) || a.price - b.price);

  return (
    <Place area="torob" icon={<Tags size={20} aria-hidden />} title="ترب" extra={<Chip tone={chip.tone}>{chip.text}</Chip>}>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.name} className={cn("flex flex-wrap items-baseline justify-between gap-x-3 py-2 leading-7", !row.ours && "text-muted")}>
            <span className={cn(row.ours && "font-bold")}>{row.name}</span>
            {row.available ? <span className="font-semibold">{toman(row.price)}</span> : <span className="font-semibold text-out">ناموجود</span>}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs leading-5 text-muted">قیمت فروشگاه دیگر ساختگی است.</p>
    </Place>
  );
}
