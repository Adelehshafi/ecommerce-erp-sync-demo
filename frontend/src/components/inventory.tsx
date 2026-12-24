import { Eye, Minus, Plus, RefreshCw, Search } from "lucide-react";
import { ago, comma, latinDigits, money, num, skuText } from "../lib/format";
import { T } from "../lib/lang";
import { useKept } from "../lib/session";
import { photo, shop, useNow, useShop } from "../shop";
import type { VariantView } from "../sim/types";
import { listingChip } from "./board";
import { Button, Chip, Choice, cn, Digits, stockTone, toneText } from "./ui";

type Filter = "all" | "mismatch" | "low" | "none";

const matches: Record<Filter, (variant: VariantView) => boolean> = {
  all: () => true,
  mismatch: ({ channels }) => channels.site.state === "mismatch" || channels.torob.state === "mismatch",
  low: ({ on_hand: pairs }) => pairs === 1 || pairs === 2,
  none: ({ on_hand: pairs }) => pairs <= 0,
};

export function Inventory({ selected, onSelect }: { selected: string; onSelect: (sku: string) => void }) {
  const { dashboard: { variants } } = useShop();
  const [filter, setFilter] = useKept<Filter>("stock.filter", "all");
  const [query, setQuery] = useKept("stock.query", "");
  const words = latinDigits(query).toLowerCase().split(/\s+/).filter(Boolean);
  const visible = variants.filter((one) => matches[filter](one) && words.every((word) => `${skuText(one.sku)} ${one.erp_code} ${one.title} ${one.color} ${one.size}`.toLowerCase().includes(word)));
  const wrong = variants.reduce((sum, { channels }) => sum + Number(channels.site.state === "mismatch") + Number(channels.torob.state === "mismatch"), 0);
  const count = (name: Filter): string => num(variants.filter(matches[name]).length);

  return (
    <div>
      {wrong > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-out/10 px-4 py-3">
          <p className="min-w-0 flex-1 basis-64"><strong className="text-out">{T(wrong === 1 ? "1 listing does not match the store." : `${num(wrong)} listings do not match the store.`, `${num(wrong)} عدد با مغازه نمی‌خواند.`)}</strong> {T("For example, the website shows a shoe that is not on the shelf.", "مثلاً کفشی در سایت موجود است که در قفسه نیست.")}</p>
          <Button look="solid" small onClick={() => shop.repair()}><RefreshCw size={16} aria-hidden />{T("Fix all with one click", "اصلاح همه با یک دکمه")}</Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 p-4">
        <Choice<Filter>
          label={T("Show", "نمایش")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `${T("All", "همه")} ${count("all")}` },
            { value: "mismatch", label: `${T("Out of sync", "ناهماهنگ")} ${count("mismatch")}` },
            { value: "low", label: `${T("Low stock", "رو به اتمام")} ${count("low")}` },
            { value: "none", label: `${T("Out of stock", "ناموجود")} ${count("none")}` },
          ]}
        />
        <label className="flex min-h-11 flex-1 basis-56 items-center gap-2 rounded-label border border-line px-3 focus-within:outline-2 focus-within:outline-ink sm:max-w-xs lg:ms-auto">
          <Search size={17} aria-hidden className="text-muted" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={T("Search shoes", "جست‌وجوی کفش")} placeholder={T("Name, color, size, or SKU", "نام، رنگ، سایز یا کد کالا")} className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted sm:text-sm" />
        </label>
      </div>

      {visible.length === 0 && (
        <p className="border-t border-line px-4 py-10 text-center text-muted">
          {filter === "mismatch" && !query ? T("All listings match the store.", "همهٔ عددها با مغازه یکی است.") : T("No matching shoes. Change the filter or the search text.", "کفشی با این مشخصات نیست. فیلتر یا عبارت جست‌وجو را عوض کنید.")}
        </p>
      )}
      {visible.length > 0 && <Table variants={visible} selected={selected} onSelect={onSelect} />}
    </div>
  );
}

function Table({ variants, selected, onSelect }: { variants: VariantView[]; selected: string; onSelect: (sku: string) => void }) {
  const now = useNow();
  const groups = [...new Set(variants.map((variant) => variant.image))].map((image) => variants.filter((variant) => variant.image === image));

  return (
    <table className="stock-table text-start">
      <caption className="sr-only">{T("Stock of each size in the store, on the website, and on Google Shopping", "موجودی هر سایز در مغازه، سایت و ترب")}</caption>
      <thead>
        <tr className="border-t border-line text-[0.8125rem] text-muted *:px-3 *:py-2 *:text-start *:font-semibold">
          <th scope="col">{T("Product", "تصویر کالا")}</th>
          <th scope="col">{T("Size and SKU", "کد انبارداری (SKU)")}</th>
          <th scope="col">{T("Store stock", "موجودی فروشگاه فیزیکی")}</th>
          <th scope="col">{T("Website stock", "موجودی وب‌سایت")}</th>
          <th scope="col">{T("Price", "قیمت فروش")}</th>
          <th scope="col">{T("Last synced", "آخرین همگام‌سازی")}</th>
          <th scope="col">{T("Google Shopping status", "وضعیت ترب")}</th>
        </tr>
      </thead>
      {groups.map((rows) => (
        <tbody key={rows[0].image}>
          {rows.map((variant, index) => (
            <tr key={variant.sku} className={cn("lg:border-t lg:border-line/55 lg:first:border-t-0", variant.sku === selected && "bg-raised")}>
              {index === 0 && (
                <th scope="rowgroup" rowSpan={rows.length} className="bg-sheet text-start align-top font-normal lg:w-60 lg:p-3">
                  <span className="flex items-center gap-3 lg:flex-col lg:items-stretch">
                    <img src={photo(variant.image)} alt="" className={cn("size-16 rounded-label object-cover", rows.length > 2 ? "lg:aspect-4/3 lg:h-auto lg:w-full" : "lg:size-14")} />
                    <span className="font-bold">{variant.title}{comma}{variant.color}</span>
                  </span>
                </th>
              )}
              <Row variant={variant} now={now} onSelect={onSelect} />
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function Row({ variant, now, onSelect }: { variant: VariantView; now: number; onSelect: (sku: string) => void }) {
  const { books } = useShop();
  const { site, torob } = variant.channels;
  const pairs = books.get(variant.sku) ?? 0;
  const torobChip = torob.state === "queued" ? { tone: "wait" as const, text: T("Waiting for Google", "در صف ترب") }
    : torob.state === "mismatch" ? listingChip.mismatch
    : torob.stock > 0 ? { tone: "ok" as const, text: T("Active", "فعال") } : { tone: "out" as const, text: T("Inactive", "غیرفعال") };

  return (
    <>
      <td data-label="" className="lg:px-3 lg:py-2">
        <button type="button" onClick={() => onSelect(variant.sku)} title={T("Show on the board above", "نمایش روی تابلوی بالا")} className="group rounded-label text-start leading-6">
          <span className="flex items-center gap-1.5 font-bold">{T("Size", "سایز")} {num(Number(variant.size))}<Eye size={15} aria-hidden className="text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" /></span>
          <span dir="ltr" className="block text-[0.8125rem] text-muted">{skuText(variant.sku)}</span>
          <span className="sr-only">{T("Show on the board", "نمایش روی تابلو")}</span>
        </button>
      </td>
      <td data-label="" className="lg:px-3">
        <span className="inline-flex items-center rounded-label border border-line">
          <button type="button" aria-label={T(`One pair fewer, ${skuText(variant.sku)}`, `یک جفت کمتر، ${skuText(variant.sku)}`)} disabled={pairs < 1} onClick={() => void shop.count(variant.sku, pairs - 1)} className="grid size-10 max-md:size-11 place-items-center hover:bg-raised disabled:opacity-35"><Minus size={16} aria-hidden /></button>
          <Digits value={pairs} className={cn("min-w-8 text-center text-lg font-extrabold", toneText(stockTone(pairs)))} />
          <button type="button" aria-label={T(`One pair more, ${skuText(variant.sku)}`, `یک جفت بیشتر، ${skuText(variant.sku)}`)} onClick={() => void shop.count(variant.sku, pairs + 1)} className="grid size-10 max-md:size-11 place-items-center hover:bg-raised"><Plus size={16} aria-hidden /></button>
        </span>
        {variant.reserved > 0 && <span className="ms-2 text-[0.8125rem] text-wait">{T(`${num(variant.reserved)} reserved`, `${num(variant.reserved)} رزرو`)}</span>}
      </td>
      <td data-label={T("Website:", "سایت:")} className="lg:px-3">
        <span className="inline-flex items-center gap-2">
          <Digits value={site.stock} className={cn("min-w-5 text-lg font-extrabold", toneText(stockTone(site.stock)))} />
          <Chip tone={listingChip[site.state].tone}>{listingChip[site.state].text}</Chip>
        </span>
      </td>
      <td data-label="" className="font-semibold whitespace-nowrap max-lg:text-end lg:px-3">{money(variant.final_price)}</td>
      <td data-label={T("Last synced:", "آخرین همگام‌سازی:")} className="text-[0.8125rem] lg:px-3 lg:text-muted">{ago(site.synced_at, now)}</td>
      <td data-label={T("Google Shopping:", "ترب:")} className="max-lg:text-end lg:px-3"><Chip tone={torobChip.tone}>{torobChip.text}</Chip></td>
    </>
  );
}
