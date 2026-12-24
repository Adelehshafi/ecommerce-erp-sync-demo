import { useState, type CSSProperties, type ReactNode } from "react";
import { Globe, ListOrdered, ShoppingBag, Store, Tags, WifiOff } from "lucide-react";
import { comma, counted, fromNow, localDigits, money, num } from "../lib/format";
import { T } from "../lib/lang";
import { photo, shop, swatches, useNow, useShop } from "../shop";
import { drivers } from "../sim/drivers";
import type { Flight, Leg } from "../sim/runtime";
import type { ApiFailure, DriverName, ListingState, MessageView, VariantView } from "../sim/types";
import { Button, Chip, Choice, cn, Digits, stockTone, Switch, toneText, type Tone } from "./ui";

const SLOTS = 10;
const VISITOR = { name: T("Website Customer", "مشتری سایت"), phone: T("+1 202 555 0144", "09500000004"), address: T("7 Lake Street, Chicago, IL 60601", "تبریز، خیابان ارتش، پلاک ۷") };

export const listingChip: Record<ListingState, { tone: Tone; text: string }> = {
  synced: { tone: "ok", text: T("Synced", "همگام‌سازی شده") },
  queued: { tone: "wait", text: T("Waiting", "در صف انتظار") },
  mismatch: { tone: "out", text: T("Out of sync", "ناهماهنگ") },
};

/** The same shoe in the three places a customer can meet it. */
export function Board({ sku, onSelect }: { sku: string; onSelect: (sku: string) => void }) {
  const { dashboard, flights, online } = useShop();
  const variant = dashboard.variants.find((one) => one.sku === sku)!;

  return (
    <section aria-label={T("One shoe in three places", "یک کفش در سه جا")} id="board" className="scroll-mt-4">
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
      <div role="group" aria-label={T("Choose a shoe", "انتخاب کفش")} className="flex gap-2">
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
      <p className="min-w-0 text-base font-bold">{current.title}{comma}{current.color}</p>
      <div role="group" aria-label={T("Choose a size", "انتخاب سایز")} className="flex gap-1.5 sm:ms-auto">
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
              <span className="block font-bold">{num(Number(one.size))}</span>
              <span className={cn("block text-xs", one.sku !== current.sku && toneText(stockTone(pairs)))}>{pairs > 0 ? counted(pairs, "pair", "جفت") : T("None", "ندارد")}</span>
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
      title={T("Store", "مغازه")}
      extra={<Switch on={online} onChange={(on) => void shop.setLine(on)}>{online ? T("Internet is on", "اینترنت وصل است") : T("Internet is off", "اینترنت قطع است")}</Switch>}
    >
      {!online && <p className="mb-2 text-[0.8125rem] leading-6 text-low">{T("From now on, one second on this page is one minute in the store.", "از حالا هر ثانیهٔ این صفحه، یک دقیقهٔ مغازه است.")}</p>}
      <Shelf pairs={pairs} reserved={variant.reserved} size={variant.size} image={variant.image} />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="flex items-center gap-2">
          <Digits value={pairs} className={cn("text-5xl font-extrabold", toneText(stockTone(pairs)))} />
          {T(pairs === 1 ? "pair on the shelf" : "pairs on the shelf", "جفت در قفسه")}
        </p>
        {variant.reserved > 0 && <Chip tone="wait">{T(`${counted(variant.reserved, "pair", "جفت")} reserved online`, `${num(variant.reserved)} جفت رزرو آنلاین`)}</Chip>}
        {unreported > 0 && <Chip tone="low">{T(`${counted(unreported, "sale", "فروش")} not reported yet`, `${num(unreported)} فروش هنوز خبر داده نشده`)}</Chip>}
      </div>
      <Button id="record-sale" look="solid" disabled={pairs < 1} onClick={() => void shop.sell(variant.sku)} className="mt-3 flex-col gap-0 py-2 leading-6">
        <span className="text-[0.9375rem]">{T(`Record an in-store sale in ${drivers[driver].name}`, `ثبت فاکتور فروش حضوری در نرم‌افزار ${drivers[driver].name}`)}</span>
        <span className="text-xs font-normal">{T(`(Invoices one pair, size ${variant.size})`, `(صدور فاکتور کفش سایز ${num(Number(variant.size))})`)}</span>
      </Button>
      <p className="mt-4 mb-1.5 text-[0.8125rem] text-muted">{T("Which software does this store use?", "این مغازه با کدام نرم‌افزار کار می‌کند؟")}</p>
      <Choice<DriverName>
        label={T("Accounting software", "نرم‌افزار حسابداری")}
        value={driver}
        onChange={(name) => shop.setDriver(name)}
        options={(["holoo", "sepidar", "rest"] as const).map((name) => ({ value: name, label: drivers[name].label }))}
      />
    </Place>
  );
}

function Shelf({ pairs, reserved, size, image }: { pairs: number; reserved: number; size: string; image: string }) {
  const box = (index: number) => (
    <div key={index} className="shoebox" data-full={index < pairs} data-reserved={index < pairs && index >= pairs - reserved}>
      <div>
        <b>
          {index >= pairs - reserved && index < pairs ? T("Held", "رزرو") : <><i style={{ background: swatches[image] }} />{num(Number(size))}</>}
        </b>
      </div>
    </div>
  );

  return (
    <div className="@container relative" role="img" aria-label={pairs > 0 ? T(`${counted(pairs, "box", "جعبه", "boxes")} on the shelf`, `${num(pairs)} جعبه در قفسه`) : T("The shelf is empty", "قفسه خالی است")}>
      {[0, SLOTS / 2].map((from) => <div key={from} className="rack" data-spare={from > 0 && from >= pairs}>{Array.from({ length: SLOTS / 2 }, (_, index) => box(from + index))}</div>)}
      {pairs > SLOTS && <p className="mt-1 text-[0.8125rem] text-muted">{T(`and ${num(pairs - SLOTS)} more`, `و ${num(pairs - SLOTS)} جفت دیگر`)}</p>}
    </div>
  );
}

function Pipe({ area, legs, flights, broken = false }: { area: string; legs: [Leg, Leg]; flights: Flight[]; broken?: boolean }) {
  return (
    <div aria-hidden className="pipe" style={{ gridArea: area }} data-broken={broken}>
      {broken && (
        <span className="absolute inset-0 m-auto flex h-7 w-fit items-center gap-1 rounded-label bg-floor px-1.5 text-xs font-bold text-out"><WifiOff size={14} />{T("Offline", "قطع")}</span>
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
  const place = { erp: drivers[dashboard.accounting.driver].name, site: T("the website", "سایت"), torob: T("Google Shopping", "ترب") };

  return (
    <Place area="hub" icon={<ListOrdered size={20} aria-hidden />} title={T("Outgoing queue", "صف ارسال")}>
      <p className="flex items-center gap-2 lg:mt-auto">
        <Digits value={waiting.length} className={cn("text-5xl font-extrabold", waiting.length > 0 ? "text-wait" : "text-muted")} />
        {waiting.length > 0 ? T(waiting.length === 1 ? "message on the way" : "messages on the way", "پیام در راه") : T("waiting; all delivered", "همه‌چیز رسیده است")}
      </p>
      <ul className="mt-2 space-y-1 text-[0.8125rem] leading-6 text-muted">
        {waiting.slice(0, 4).map((message) => (
          <li key={message.id} className="flex flex-wrap gap-x-2">
            <span className="text-ink">{message.channel === "erp" ? T("Invoice for", "فاکتور برای") : T("Update for", "خبر به")} {place[message.channel]}</span>
            {message.status === "sending" ? T("Sending", "در حال ارسال") : T(`Next attempt ${fromNow(message.next_attempt_at, now)}`, `تلاش بعدی: ${fromNow(message.next_attempt_at, now)}`)}
          </li>
        ))}
        {waiting.length > 4 && <li>{T(`and ${num(waiting.length - 4)} more`, `و ${num(waiting.length - 4)} پیام دیگر`)}</li>}
      </ul>
      <p aria-live="polite" className="mt-3 min-h-12 border-t border-line pt-2 text-[0.8125rem] leading-6 text-muted lg:mb-auto">
        {!online ? T("The store is not responding. Its messages stay in the queue and are not lost.", "مغازه جواب نمی‌دهد. پیامش در صف می‌ماند و گم نمی‌شود.")
          : !journey ? T("Record a sale to follow its path.", "یک فاکتور ثبت کنید تا مسیرش را ببینید.")
          : journey.tookMs === null || waiting.length > 0 ? T("The update is on its way.", "خبر تغییر در راه است.")
          : <span className="text-ok">{T(`All three places matched in ${(journey.tookMs / 1000).toFixed(1)} seconds.`, `هر سه جا در ${localDigits((journey.tookMs / 1000).toFixed(1).replace(".", "٫"))} ثانیه یکی شد.`)}</span>}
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
    const sizes = (failure.other_sizes ?? []).map((size) => num(Number(size))).join(comma);

    setBusy(false);
    setNotice(answer.status === 201
      ? { tone: "ok", text: T("Order placed. Its invoice is under “Orders and invoices.”", "سفارش ثبت شد؛ فاکتورش در بخش «سفارش و فاکتور» است.") }
      : { tone: "out", text: `${failure.message}${sizes && T(` Available sizes: ${sizes}`, ` سایزهای موجود: ${sizes}`)}` });
  };

  return (
    <Place area="site" icon={<Globe size={20} aria-hidden />} title={T("Website", "سایت")} extra={<Chip tone={listingChip[state].tone}>{listingChip[state].text}</Chip>}>
      <div className="flex flex-col gap-3 sm:flex-row">
        <img src={photo(variant.image)} alt={`${variant.title} ${variant.color}`} className="aspect-4/3 w-full rounded-label object-cover sm:aspect-square sm:w-28" />
        <div className="min-w-0 leading-7">
          <p className="font-semibold">{T(`${variant.title}, size ${variant.size}`, `${variant.title}، سایز ${num(Number(variant.size))}`)}</p>
          <p className="font-extrabold">{money(price)}</p>
          <p className={cn("font-semibold", toneText(stockTone(stock)))}>
            {stock === 0 ? T("Out of stock", "ناموجود در انبار")
              : stock <= 2 ? T(`Only ${counted(stock, "pair", "جفت")} left`, `فقط ${num(stock)} جفت مانده`)
              : T(`${num(stock)} pairs in stock`, `${num(stock)} جفت موجود است`)}
          </p>
        </div>
      </div>
      {variant.held_back > 0 && <p className="mt-2 text-[0.8125rem] leading-6 text-low">{T("The store is not responding, so one pair of each size is held back as a precaution.", "مغازه جواب نمی‌دهد، پس یک جفت از هر سایز احتیاطی کنار مانده است.")}</p>}
      <Button className="mt-3" disabled={busy || stock === 0} onClick={() => void buy()}>
        <ShoppingBag size={17} aria-hidden />{stock === 0 ? T("Out of stock", "ناموجود در انبار") : T("Buy this size", "خرید همین سایز")}
      </Button>
      <p aria-live="polite" className={cn("text-[0.8125rem] leading-6", notice ? "mt-2" : false, notice ? toneText(notice.tone) : false)}>{notice?.text}</p>
    </Place>
  );
}

function TorobSide({ variant }: { variant: VariantView }) {
  const { stock, price, state } = variant.channels.torob;
  const chip = state === "queued" ? { tone: "wait" as const, text: T("Waiting for Google", "در صف ترب") } : listingChip[state];
  const rows = [
    { name: T("Harbor Shoes", "کفش رهسپار"), price, available: stock > 0, ours: true },
    { name: T("Another store", "فروشگاه دیگر"), price: shop.competitor(variant.image), available: true, ours: false },
  ].sort((a, b) => Number(b.available) - Number(a.available) || a.price - b.price);

  return (
    <Place area="torob" icon={<Tags size={20} aria-hidden />} title={T("Google Shopping", "ترب")} extra={<Chip tone={chip.tone}>{chip.text}</Chip>}>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.name} className={cn("flex flex-wrap items-baseline justify-between gap-x-3 py-2 leading-7", !row.ours && "text-muted")}>
            <span className={cn(row.ours && "font-bold")}>{row.name}</span>
            {row.available ? <span className="font-semibold">{money(row.price)}</span> : <span className="font-semibold text-out">{T("Unavailable", "ناموجود")}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs leading-5 text-muted">{T("The other store’s price is made up.", "قیمت فروشگاه دیگر ساختگی است.")}</p>
    </Place>
  );
}
