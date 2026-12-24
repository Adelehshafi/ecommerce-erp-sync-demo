import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Code2, Play, X } from "lucide-react";
import { clockWithSeconds, num } from "../lib/format";
import type { Mounted, TraceEntry } from "../lib/demo-kit.js";
import { inspectorTabs, kit, onOrder, type InspectorTab } from "../lib/kit";
import { T } from "../lib/lang";
import { wire } from "../lib/market";
import { samples } from "../lib/samples";
import { useKept } from "../lib/session";
import { shop, useNow, useShop } from "../shop";
import type { Exchange, Party } from "../sim/runtime";
import { scenarios, type Outcome, type Scenario } from "../sim/scenarios";
import { Code } from "./code";
import { Button, cn, inputStyle, statusTone, stockTone, tabPanel, Tabs, toneText } from "./ui";

const TITLE = T("System & Security Inspector", "بازرس سیستم و امنیت");

interface Run {
  id: string;
  lines: { text: string; status?: number; retryAt?: number }[];
  state: "running" | "done" | "failed";
  outcome?: Outcome;
}

const meaning: Record<number, string> = {
  200: T("Done", "انجام شد"), 201: T("Created", "ساخته شد"), 202: T("Accepted", "پذیرفته شد"), 400: T("Bad request", "درخواست ناقص"), 401: T("Invalid signature", "امضا نامعتبر"), 403: T("Blocked", "مسدود"), 409: T("Conflict", "تداخل"), 422: T("Not accepted", "نگه داشته شد"), 429: T("Too many requests", "درخواست بیش از حد"), 504: T("No answer from the store", "مغازه جواب نداد"),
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
  const [isOpen, setOpen] = useKept("console.open", false);
  const [tab, setTab] = useKept<InspectorTab>("console.tab", "scenarios");
  const [id, setId] = useKept("console.scenario", scenarios[0].id);
  const [, setBusy] = useKept("console.busy", false);
  const [sample, setSample] = useKept("console.sample", "race");
  const [run, setRun] = useState<Run | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(isOpen);

  // Whoever closes the Inspector gets back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !isOpen) opener.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen]);

  const start = async (scenario: Scenario): Promise<void> => {
    setRun({ id: scenario.id, lines: [], state: "running" });
    setBusy(true);
    onSelect(scenario.sku);
    document.getElementById("board")?.scrollIntoView();

    try {
      const outcome = await scenario.run(shop, (text, status, retryAt) => setRun((now) => now && { ...now, lines: [...now.lines, { text, status, retryAt }] }));
      setRun((now) => now && { ...now, state: "done", outcome });
    } catch {
      await shop.setLine(true);
      setRun((now) => now && { ...now, state: "failed" });
    }
    setBusy(false);
  };

  useEffect(() => onOrder("inspect", (wanted) => {
    setOpen(true);
    setTab(wanted.tab);
    if (!wanted.run) return;
    setId(wanted.run);
    if (run?.state !== "running") void start(scenarios.find((one) => one.id === wanted.run)!);
  }));

  if (!isOpen) {
    return (
      <div role="region" aria-label={T("Demo tools", "ابزارهای دمو")} className="no-print fixed inset-x-0 bottom-0 z-30 flex min-h-12 items-stretch border-t border-line bg-sheet px-1 pb-[env(safe-area-inset-bottom)] sm:px-3">
        <button ref={opener} id="inspector-button" type="button" onClick={() => setOpen(true)} className="flex min-h-12 items-center gap-2.5 px-3 text-start text-sm font-bold -outline-offset-4 hover:bg-raised max-sm:flex-1">
          <span aria-hidden dir="ltr" className="font-mono text-ok">&gt;_</span>{TITLE}
        </button>
        <button type="button" onClick={() => kit.openPalette()} className="flex min-h-12 items-center gap-2 px-3 text-[0.8125rem] font-semibold text-muted -outline-offset-4 hover:bg-raised hover:text-ink">
          {T("Commands", "فرمان‌ها")}<kbd dir="ltr" className="rounded-label border border-line px-1.5 font-mono text-xs max-md:hidden">Ctrl K</kbd>
        </button>
        <p className="ms-auto self-center px-3 text-[0.8125rem] text-muted max-lg:hidden">{T("Runs in your browser. No store or payment system is connected.", "همه‌چیز در مرورگر شما اجرا می‌شود و به مغازه یا درگاه واقعی وصل نیست.")}</p>
      </div>
    );
  }

  const onKeyDown = (event: KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };

  return (
    <section aria-label={TITLE} onKeyDown={onKeyDown} className="console no-print rise fixed inset-x-0 bottom-0 z-30 flex flex-col border-t-2 border-ink bg-sheet">
      <div className="flex flex-wrap items-center border-b border-line ps-1 pe-2 sm:px-4">
        <Tabs<InspectorTab>
          label={TITLE}
          value={tab}
          onChange={setTab}
          className="min-w-0 flex-1"
          tabs={inspectorTabs}
        />
        <Places sku={selected} />
        <Button look="quiet" small autoFocus onClick={() => setOpen(false)} aria-label={T("Close inspector", "بستن بازرس")} className="px-2 max-md:min-w-11"><X size={18} aria-hidden /></Button>
      </div>
      <div {...tabPanel(tab)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {tab === "scenarios" && <Scenarios id={id} onPick={setId} run={run} onStart={(scenario) => void start(scenario)} onShowCode={(sample) => { setOpen(false); onShowCode(sample); }} />}
        {tab === "log" && <Trace />}
        {tab === "diff" && <Code sample={sample} onSample={setSample} />}
        {tab === "audit" && <Audit />}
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
      <div className="flex gap-1.5"><dt className="text-muted">{T("Google Shopping", "ترب")}</dt><dd className={cn("font-extrabold", toneText(channels.torob.stock > 0 ? "ok" : "out"))}>{channels.torob.stock > 0 ? T("Available", "موجود") : T("Unavailable", "ناموجود")}</dd></div>
    </dl>
  );
}

function Scenarios({ id, onPick: setId, run, onStart, onShowCode }: { id: string; onPick: (id: string) => void; run: Run | null; onStart: (scenario: Scenario) => void; onShowCode: (sample: string) => void }) {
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
              {line.retryAt !== undefined && <RetryAfter at={line.retryAt} />}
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

const partyName: Record<Party, string> = { shop: T("Store", "مغازه"), site: T("Website", "سایت"), torob: T("Google Shopping", "ترب"), panel: T("Admin", "پنل مدیر") };

const toEntry = (one: Exchange): TraceEntry => {
  const { request, response, direction, party, at, id, ms } = wire(one);
  return {
    id, ms, at: clockWithSeconds(at), method: request.method, path: request.path.replace(/^https?:\/\/[^/]+/, ""), status: response.status,
    note: `${direction === "in" ? T("From", "از") : T("To", "به")} ${partyName[party]}`,
    requestHeaders: request.headers, requestBody: request.body, responseHeaders: response.headers, responseBody: response.body,
  };
};

/** The shared trace viewer of the portfolio demos, fed with the requests of this shop. */
function Trace() {
  const { exchanges } = useShop();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<Mounted>(null);

  useEffect(() => {
    view.current = kit.mountTrace(host.current!, { list: () => shop.getSnapshot().exchanges.map(toEntry), clear: shop.clearExchanges, file: "omnisync-api-trace.json", baseUrl: "https://api.example.com" });
  }, []);
  useEffect(() => { view.current?.refresh(); }, [exchanges]);

  return (
    <div className="p-3 sm:p-4">
      <p className="mb-2 text-[0.8125rem] text-muted">{T("Response times are simulated. Select a row to see its JSON.", "زمان پاسخ‌ها شبیه‌سازی است. روی هر ردیف بزنید تا JSON را ببینید.")}</p>
      <div ref={host} />
    </div>
  );
}

function Audit() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => { kit.mountAudit(host.current!); }, []);
  return <div ref={host} className="p-3 sm:p-4" />;
}

/** Counts down in the time of the shop, which may run faster than the clock on the wall. */
function RetryAfter({ at }: { at: number }) {
  const seconds = Math.max(0, Math.ceil((at - useNow()) / 1000));
  return <bdi className="font-mono text-[0.8125rem] font-semibold text-low">{seconds > 0 ? T(`Retry-After: ${num(seconds)} s`, `Retry-After: ${num(seconds)} ثانیه`) : T("Sent again", "دوباره فرستاده شد")}</bdi>;
}
