import { useEffect, useState } from "react";
import { Code2, Moon, Route, Sun } from "lucide-react";
import { Board } from "./components/board";
import { Code, REPOSITORY } from "./components/code";
import { Console } from "./components/console";
import { Inventory } from "./components/inventory";
import { TaxNumberDialog } from "./components/invoice";
import { Orders } from "./components/orders";
import { Pricing } from "./components/pricing";
import { Queue } from "./components/queue";
import { Button, tabPanel, Tabs } from "./components/ui";
import { kit, onOrder, pageTabs, type PageTab } from "./lib/kit";
import { getLang, T } from "./lib/lang";
import { switchLang, useKept } from "./lib/session";
import { shop, useShop } from "./shop";

export function App() {
  const [sku, setSku] = useKept("sku", "RAHSEPAR-WHT-42");
  const [tab, setTab] = useKept<PageTab>("tab", "stock");
  const [sample, setSample] = useKept("sample", "race");
  const [taxNumber, setTaxNumber] = useState(() => /^#invoice=([0-9A-Z]{22})$/.exec(location.hash)?.[1] ?? null);
  const { dashboard } = useShop();
  const attention = new Set(dashboard.price_holds.map((hold) => `${hold.current_price}:${hold.proposed_price}`)).size + dashboard.unmapped_codes.length
    + dashboard.messages.filter((message) => message.status === "dead").length;

  useEffect(() => shop.start(), []);
  useEffect(() => onOrder("tab", (next) => {
    setTab(next);
    requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.scrollIntoView());
  }), [setTab]);

  const showCode = (id: string): void => {
    setSample(id);
    setTab("code");
    // After the console is gone and the code is on the page.
    requestAnimationFrame(() => {
      const button = document.getElementById("tab-code");
      button?.focus({ preventScroll: true });
      button?.scrollIntoView();
    });
  };

  return (
    <>
      <a href="#main" className="skip-link">{T("Skip to content", "رفتن به محتوا")}</a>
      <div className="mx-auto max-w-7xl px-3 pb-20 sm:px-6">
        <header className="py-4 sm:py-6">
          <div className="flex items-center gap-1 sm:gap-2">
            <p className="me-auto text-lg font-extrabold">OmniSync</p>
            <a href={REPOSITORY} target="_blank" rel="noreferrer" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-label px-2 text-[0.8125rem] font-semibold text-muted hover:bg-sheet hover:text-ink sm:px-3"><Code2 size={17} aria-hidden /><span className="max-sm:sr-only">{T("Source code", "کد پروژه")}</span></a>
            <ThemeButton />
            <LanguageButtons />
          </div>
          <div className="mt-5 grid items-end gap-x-12 gap-y-3 sm:mt-8 lg:grid-cols-[1.9fr_1fr]">
            <h1 className="text-[1.75rem] leading-[1.5] font-extrabold sm:text-[2.375rem] sm:leading-[1.4]">{T("Sell a pair in the store, and your website and Google Shopping update right away.", "هر جفت کفشی که در مغازه بفروشید، همان لحظه از سایت و ترب هم کم می‌شود.")}</h1>
            <p className="max-w-[60ch] text-muted">
              {T("Record a sale, cut the store’s internet, or drop a zero from a price, and see what happens.", "یک فاکتور ثبت کنید، اینترنت مغازه را قطع کنید یا یک صفر از قیمت جا بیندازید و ببینید چه می‌شود.")}
              <span className="mt-1 block text-[0.8125rem] leading-6 text-low">{T("Client-side interactive architecture demo with simulated data. It is not connected to QuickBooks, NetSuite, Square, Google, or a real online store.", "نمونهٔ تعاملی معماری در مرورگر، با دادهٔ شبیه‌سازی‌شده. به هلو، سپیدار، ترب یا سایت واقعی وصل نیست.")}</span>
            </p>
          </div>
          <Button small className="mt-4" onClick={() => kit.startTour()}><Route size={16} aria-hidden />{T("One-minute tour", "تور یک‌دقیقه‌ای")}</Button>
        </header>

        <main id="main">
          <Board sku={sku} onSelect={setSku} />

          <div className="mt-8 rounded-sheet bg-sheet">
            <Tabs<PageTab>
              label={T("Panel sections", "بخش‌های پنل")}
              value={tab}
              onChange={setTab}
              className="border-b border-line px-1 sm:px-2"
              tabs={pageTabs.map((one) => ({ ...one, count: one.id === "queue" ? attention : undefined }))}
            />
            <div {...tabPanel(tab)}>
              {tab === "stock" && <Inventory selected={sku} onSelect={(next) => { setSku(next); document.getElementById("board")?.scrollIntoView(); }} />}
              {tab === "price" && <Pricing selected={sku} onSelect={setSku} />}
              {tab === "orders" && <Orders selected={sku} />}
              {tab === "queue" && <Queue />}
              {tab === "code" && <Code sample={sample} onSample={setSample} />}
            </div>
          </div>
        </main>

        <footer className="mt-8 max-w-[80ch] space-y-2 text-[0.8125rem] leading-6 text-muted">
          <p>{T("The store, customers, and competitor prices are made up. The same rules are in the project’s Laravel code and are covered by automated tests. Connecting to real accounting software requires access to that store’s system.", "مغازه، مشتری‌ها و قیمت رقیب‌ها ساختگی‌اند. همین قانون‌ها در کد لاراول پروژه هم هست و با آزمون خودکار بررسی شده؛ برای وصل شدن به نرم‌افزار واقعی، دسترسی همان مغازه لازم است.")}{T(" That code keeps every amount as a whole number and comes with drivers for two Iranian accounting systems and a REST service. QuickBooks, NetSuite, and Google Shopping are sample names here, and their request formats are simplified.", "")}</p>
          <p>
            {T("Shoe photos from ", "عکس کفش‌ها از ")}<a className="underline" href="https://pixabay.com/" target="_blank" rel="noreferrer">Pixabay</a>{T(" by WebTechExperts, WebDonut, rydv151, and Gifennse. Typefaces: Plus Jakarta Sans, JetBrains Mono, and Vazirmatn.", "، کار WebTechExperts، WebDonut، rydv151 و Gifennse. قلم: وزیرمتن و JetBrains Mono.")}
          </p>
        </footer>
      </div>

      <Console selected={sku} onSelect={setSku} onShowCode={showCode} />
      {taxNumber && <TaxNumberDialog value={taxNumber} onClose={() => { setTaxNumber(null); history.replaceState(null, "", location.pathname); }} />}
    </>
  );
}

function LanguageButtons() {
  return (
    <div id="language" role="group" aria-label={T("Language", "زبان")} className="flex rounded-label border border-line">
      {(["en", "fa"] as const).map((lang) => (
        <button key={lang} type="button" aria-pressed={getLang() === lang} onClick={() => { if (getLang() !== lang) switchLang(shop); }} className="min-h-11 min-w-11 px-2.5 text-[0.8125rem] font-bold text-muted hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink">{lang.toUpperCase()}</button>
      ))}
    </div>
  );
}

function ThemeButton() {
  const [isLight, setLight] = useState(() => document.documentElement.dataset.theme === "light");

  const toggle = (): void => {
    const theme = isLight ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    setLight(!isLight);
    // Private windows may refuse storage; the choice then lasts until the page closes.
    try { localStorage.setItem("omnisync-theme", theme); } catch { /* nothing to do */ }
  };

  useEffect(() => onOrder("theme", toggle));

  return (
    <Button look="quiet" small onClick={toggle} className="min-h-11 min-w-11 hover:bg-sheet">
      {isLight ? <Moon size={17} aria-hidden /> : <Sun size={17} aria-hidden />}<span className="max-sm:sr-only">{isLight ? T("Dark mode", "حالت تیره") : T("Light mode", "حالت روشن")}</span>
    </Button>
  );
}
