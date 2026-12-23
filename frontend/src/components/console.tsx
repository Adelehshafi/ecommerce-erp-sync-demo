import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Code2, Play, SquareTerminal, X } from "lucide-react";
import { clockWithSeconds, num } from "../lib/format";
import { T } from "../lib/lang";
import { samples } from "../lib/samples";
import { shop, useShop } from "../shop";
import type { Exchange, Party } from "../sim/runtime";
import { scenarios, type Outcome, type Scenario } from "../sim/scenarios";
import { Block, Button, Choice, cn, inputStyle, statusTone, stockTone, tabPanel, Tabs, toneText } from "./ui";

const TITLE = T("Web service simulator, queue, and error log", "کنسول شبیه‌ساز وب‌سرویس، صف و لاگ خطاها");
type Tab = "scenarios" | "log";

interface Run {
  id: string;
  lines: { text: string; status?: number }[];
  state: "running" | "done" | "failed";
  outcome?: Outcome;
}

const meaning: Record<number, string> = {
  200: T("Done", "انجام شد"), 201: T("Created", "ساخته شد"), 202: T("Accepted", "پذیرفته شد"), 400: T("Bad request", "درخواست ناقص"), 401: T("Invalid signature", "امضا نامعتبر"), 409: T("Conflict", "تداخل"), 422: T("Not accepted", "نگه داشته شد"), 504: T("No answer from the store", "مغازه جواب نداد"),
};

function Status({ code }: { code: number }) {
  return (
    <span className={cn("inline-flex shrink-0 items-baseline gap-1.5 text-[0.8125rem] font-semibold", toneText(statusTone(code)))}>
      <bdi dir="ltr" className="font-mono">{code}</bdi>{meaning[code]}
    </span>
  );
}

interface ConsoleProps {
  selected: string;
  onSelect: (sku: string) => void;
  onShowCode: (sample: string) => void;
}

export function Console({ selected, onSelect, onShowCode }: ConsoleProps) {
  const [isOpen, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("scenarios");
  const [run, setRun] = useState<Run | null>(null);

  const start = async (scenario: Scenario): Promise<void> => {
    setRun({ id: scenario.id, lines: [], state: "running" });
    onSelect(scenario.sku);
    document.getElementById("board")?.scrollIntoView();

    try {
      const outcome = await scenario.run(shop, (text, status) => setRun((now) => now && { ...now, lines: [...now.lines, { text, status }] }));
      setRun((now) => now && { ...now, state: "done", outcome });
    } catch {
      await shop.setLine(true);
      setRun((now) => now && { ...now, state: "failed" });
    }
  };

  if (!isOpen) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="no-print fixed inset-x-0 bottom-2 z-30 mx-auto flex min-h-12 w-fit max-w-[calc(100%-1rem)] items-center gap-2.5 sm:bottom-4 rounded-label bg-ink px-4 text-start text-sm leading-6 font-bold text-floor shadow-lg transition-transform active:translate-y-px">
        <SquareTerminal size={20} aria-hidden className="shrink-0" />{TITLE}
      </button>
    );
  }

  const onKeyDown = (event: KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };

  return (
    <section aria-label={TITLE} onKeyDown={onKeyDown} className="console no-print rise fixed inset-x-0 bottom-0 z-30 flex flex-col border-t-2 border-ink bg-sheet">
      <div className="flex flex-wrap items-center border-b border-line ps-1 pe-2 sm:px-4">
        <Tabs<Tab>
          label={TITLE}
          value={tab}
          onChange={setTab}
          className="min-w-0 flex-1"
          tabs={[{ id: "scenarios", label: T("Failure scenarios", "سناریوهای خطا") }, { id: "log", label: T("Live log", "لاگ زنده") }]}
        />
        <Places sku={selected} />
        <Button look="quiet" small autoFocus onClick={() => setOpen(false)} aria-label={T("Close console", "بستن کنسول")} className="px-2"><X size={18} aria-hidden /></Button>
      </div>
      <div {...tabPanel(tab)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {tab === "scenarios" && <Scenarios run={run} onStart={(scenario) => void start(scenario)} onShowCode={(sample) => { setOpen(false); onShowCode(sample); }} />}
        {tab === "log" && <Log />}
      </div>
    </section>
  );
}

/** The three numbers of the board, for when the console covers it. */
function Places({ sku }: { sku: string }) {
  const { books, dashboard } = useShop();
  const { channels } = dashboard.variants.find((variant) => variant.sku === sku)!;
  const pairs = books.get(sku) ?? 0;

  return (
    <dl className="order-last flex basis-full items-center gap-5 px-2 pb-1.5 text-[0.8125rem] sm:order-none sm:basis-auto sm:px-3 sm:pb-0">
      {[[T("Shelf", "قفسه"), pairs], [T("Website", "سایت"), channels.site.stock]].map(([name, value]) => (
        <div key={name} className="flex gap-1.5"><dt className="text-muted">{name}</dt><dd className={cn("font-extrabold", toneText(stockTone(Number(value))))}>{num(Number(value))}</dd></div>
      ))}
      <div className="flex gap-1.5"><dt className="text-muted">{T("Torob", "ترب")}</dt><dd className={cn("font-extrabold", toneText(channels.torob.stock > 0 ? "ok" : "out"))}>{channels.torob.stock > 0 ? T("Available", "موجود") : T("Unavailable", "ناموجود")}</dd></div>
    </dl>
  );
}

function Scenarios({ run, onStart, onShowCode }: { run: Run | null; onStart: (scenario: Scenario) => void; onShowCode: (sample: string) => void }) {
  const [id, setId] = useState(run?.id ?? scenarios[0].id);
  const scenario = scenarios.find((one) => one.id === id)!;
  const sample = samples.find((one) => one.scenario === id);
  const mine = run?.id === id ? run : null;
  const isBusy = run?.state === "running";
  const end = useRef<HTMLDivElement>(null);
  const progress = `${mine?.lines.length}${mine?.state}`;

  // The story grows downwards, so its last line stays in view.
  // (Braces matter: new browsers return a promise here, and React would take it for a cleanup.)
  useEffect(() => { void end.current?.scrollIntoView({ block: "nearest" }); }, [progress]);

  return (
    <div className="grid lg:h-full lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="p-3 pb-0 lg:hidden">
        <select aria-label={T("Scenario", "سناریو")} value={id} onChange={(event) => setId(event.target.value)} className={inputStyle}>
          {scenarios.map((one) => <option key={one.id} value={one.id}>{one.title}</option>)}
        </select>
      </div>
      <ul className="hidden overflow-y-auto border-e border-line py-2 lg:block">
        {scenarios.map((one) => (
          <li key={one.id}>
            <button type="button" aria-current={one.id === id} onClick={() => setId(one.id)} className="block w-full px-4 py-2 text-start text-sm leading-6 font-semibold text-muted -outline-offset-2 hover:text-ink aria-[current=true]:bg-raised aria-[current=true]:text-ink">{one.title}</button>
          </li>
        ))}
      </ul>

      <div className="min-w-0 p-3 sm:p-4 lg:overflow-y-auto">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-60 font-semibold">{scenario.problem}</p>
          <Button look="solid" disabled={isBusy} onClick={() => onStart(scenario)}><Play size={16} aria-hidden />{mine?.state === "running" ? T("Running", "در حال اجرا") : mine ? T("Run again", "دوباره اجرا کن") : T("Run", "اجرا کن")}</Button>
        </div>

        <ol aria-live="polite" className="mt-3 space-y-1.5">
          {mine?.lines.map((line, index) => (
            <li key={index} className="rise flex flex-wrap items-baseline gap-x-3 leading-7">
              <span className="min-w-0 flex-1 basis-56">{line.text}</span>
              {line.status !== undefined && <Status code={line.status} />}
            </li>
          ))}
        </ol>

        {mine?.state === "failed" && <p className="mt-3 text-low">{T("This run stopped halfway because the stock changed in the middle of it. Please run it again.", "این بار نیمه‌کاره ماند، چون وسط کار موجودی عوض شد. دوباره اجرا کنید.")}</p>}
        {mine?.outcome && (
          <dl className="rise mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-label bg-out/10 p-3"><dt className="font-bold text-out">{T("With the usual code", "با کد معمول")}</dt><dd className="leading-7">{mine.outcome.usual}</dd></div>
            <div className="rounded-label bg-ok/10 p-3"><dt className="font-bold text-ok">{T("With this system", "با این سامانه")}</dt><dd className="leading-7">{mine.outcome.here}</dd></div>
          </dl>
        )}
        {mine?.outcome && sample && <Button small className="mt-3" onClick={() => onShowCode(sample.id)}><Code2 size={16} aria-hidden />{T("Laravel code for this failure, before and after", "کد لاراول این خطا، قبل و بعد")}</Button>}
        <div ref={end} />
      </div>
    </div>
  );
}

const partyName: Record<Party, string> = { shop: T("Store", "مغازه"), site: T("Website", "سایت"), torob: T("Torob", "ترب"), panel: T("Admin", "پنل مدیر") };

function Log() {
  const { exchanges } = useShop();
  const [onlyErrors, setOnlyErrors] = useState<"all" | "errors">("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const visible = exchanges.filter((one) => onlyErrors === "all" || one.response.status >= 400);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 sm:px-4">
        <Choice label={T("Show in the log", "نمایش لاگ")} value={onlyErrors} onChange={setOnlyErrors} options={[{ value: "all", label: T("All", "همه") }, { value: "errors", label: T("Errors only", "فقط خطاها") }]} />
        <p className="text-[0.8125rem] text-muted">{T("Response times are simulated. Select a row to see its JSON.", "زمان پاسخ‌ها شبیه‌سازی است. روی هر ردیف بزنید تا JSON را ببینید.")}{T(" Amounts in the JSON are in Iranian rials, or in tomans (10 rials) for the website and Torob.", "")}</p>
      </div>
      {visible.length === 0 && <p className="px-4 py-6 text-muted">{onlyErrors === "all" ? T("No requests yet. Record a sale.", "هنوز درخواستی رد و بدل نشده است. یک فاکتور ثبت کنید.") : T("No errors yet. Run one of the scenarios.", "خطایی ثبت نشده است. یکی از سناریوها را اجرا کنید.")}</p>}
      <ul className="divide-y divide-line/60 border-t border-line">
        {visible.map((one) => (
          <li key={one.id}>
            <button type="button" aria-expanded={openId === one.id} onClick={() => setOpenId(openId === one.id ? null : one.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-0.5 px-3 py-2 text-start -outline-offset-2 hover:bg-raised sm:px-4">
              <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-muted transition-transform", openId === one.id && "rotate-180")} />
              <span className="text-[0.8125rem] text-muted">{clockWithSeconds(one.at)}</span>
              <span className="flex w-28 items-center gap-1 text-[0.8125rem] font-semibold">
                {one.direction === "in" ? <ArrowDownLeft size={14} aria-hidden className="text-muted" /> : <ArrowUpRight size={14} aria-hidden className="text-muted" />}
                {one.direction === "in" ? T("From", "از") : T("To", "به")} {partyName[one.party]}
              </span>
              <bdi dir="ltr" className="order-last min-w-0 basis-full truncate font-mono rtl:text-end text-xs sm:order-none sm:flex-1 sm:basis-40">{one.request.method} {one.request.path.replace(/^https?:\/\/[^/]+/, "")}</bdi>
              <Status code={one.response.status} />
              <span className="ms-auto text-[0.8125rem] text-muted sm:ms-0">{T(`${num(one.ms)} ms`, `${num(one.ms)} میلی‌ثانیه`)}</span>
            </button>
            {openId === one.id && <Details {...one} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Details({ request, response }: Exchange) {
  const headers = Object.entries(request.headers ?? {}).map(([name, value]) => `${name}: ${value}`).join("\n");
  const json = (value: unknown): string => (value === undefined || value === null ? "" : JSON.stringify(value, null, 2));

  return (
    <div className="grid gap-3 bg-raised px-3 py-3 sm:px-4 md:grid-cols-2">
      <Block title={T("Request", "درخواست")}>{[`${request.method} ${request.path}`, headers, json(request.body)].filter(Boolean).join("\n\n")}</Block>
      <Block title={T("Response", "پاسخ")}>{json(response.body) || T("No response.", "پاسخی نرسید.")}</Block>
    </div>
  );
}
