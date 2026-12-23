import { useEffect, useState } from "react";
import { Code2, Moon, Sun } from "lucide-react";
import { Board } from "./components/board";
import { Code, REPOSITORY } from "./components/code";
import { Console } from "./components/console";
import { Inventory } from "./components/inventory";
import { TaxNumberDialog } from "./components/invoice";
import { Orders } from "./components/orders";
import { Pricing } from "./components/pricing";
import { Queue } from "./components/queue";
import { Button, tabPanel, Tabs } from "./components/ui";
import { switchLang, T } from "./lib/lang";
import { shop, useShop } from "./shop";

type Tab = "stock" | "price" | "orders" | "queue" | "code";

export function App() {
  const [sku, setSku] = useState("RAHSEPAR-WHT-42");
  const [tab, setTab] = useState<Tab>("stock");
  const [sample, setSample] = useState("race");
  const [taxNumber, setTaxNumber] = useState(() => /^#invoice=([0-9A-Z]{22})$/.exec(location.hash)?.[1] ?? null);
  const { dashboard } = useShop();
  const attention = new Set(dashboard.price_holds.map((hold) => `${hold.current_price}:${hold.proposed_price}`)).size + dashboard.unmapped_codes.length
    + dashboard.messages.filter((message) => message.status === "dead").length;

  useEffect(() => shop.start(), []);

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
      <div className="mx-auto max-w-7xl px-3 pb-24 sm:px-6">
        <header className="py-4 sm:py-6">
          <div className="flex items-center gap-1 sm:gap-2">
            <p className="me-auto text-lg font-extrabold">OmniSync</p>
            <a href={REPOSITORY} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-2 rounded-label px-2 text-[0.8125rem] font-semibold text-muted hover:bg-sheet hover:text-ink sm:px-3"><Code2 size={17} aria-hidden /><span className="max-[439px]:sr-only">{T("Source code", "کد پروژه")}</span></a>
            <ThemeButton />
            <Button look="quiet" small onClick={switchLang} lang={T("fa", "en")} className="hover:bg-sheet">{T("فارسی", "English")}</Button>
          </div>
          <div className="mt-5 grid items-end gap-x-12 gap-y-3 sm:mt-8 lg:grid-cols-[1.9fr_1fr]">
            <h1 className="text-[1.75rem] leading-[1.5] font-extrabold sm:text-[2.375rem] sm:leading-[1.4]">{T("Sell a pair in the store, and your website and Torob update right away.", "هر جفت کفشی که در مغازه بفروشید، همان لحظه از سایت و ترب هم کم می‌شود.")}</h1>
            <p className="max-w-[60ch] text-muted">
              {T("Record a sale, cut the store’s internet, or drop a zero from a price, and see what happens. This page is a simulation. It is not connected to Holoo or Sepidar (Iranian accounting software), Torob (a price comparison site), or a real online store.", "یک فاکتور ثبت کنید، اینترنت مغازه را قطع کنید یا یک صفر از قیمت جا بیندازید و ببینید چه می‌شود. این صفحه شبیه‌سازی است و به هلو، سپیدار، ترب یا سایت واقعی وصل نیست.")}
            </p>
          </div>
        </header>

        <main>
          <Board sku={sku} onSelect={setSku} />

          <div className="mt-8 rounded-sheet bg-sheet">
            <Tabs<Tab>
              label={T("Panel sections", "بخش‌های پنل")}
              value={tab}
              onChange={setTab}
              className="border-b border-line px-1 sm:px-2"
              tabs={[
                { id: "stock", label: T("Stock", "موجودی") }, { id: "price", label: T("Prices and Torob", "قیمت و ترب") },
                { id: "orders", label: T("Orders and invoices", "سفارش و فاکتور") }, { id: "queue", label: T("Queue and errors", "صف و خطاها"), count: attention },
                { id: "code", label: T("Code before and after", "کد قبل و بعد") },
              ]}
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
          <p>{T("The store, customers, and competitor prices are made up. The same rules are in the project’s Laravel code and are covered by automated tests. Connecting to real accounting software requires access to that store’s system.", "مغازه، مشتری‌ها و قیمت رقیب‌ها ساختگی‌اند. همین قانون‌ها در کد لاراول پروژه هم هست و با آزمون خودکار بررسی شده؛ برای وصل شدن به نرم‌افزار واقعی، دسترسی همان مغازه لازم است.")}{T(" Amounts are stored in Iranian rials and shown in US dollars at a fixed sample rate of 250,000 rials per dollar.", "")}</p>
          <p>
            {T("Shoe photos from ", "عکس کفش‌ها از ")}<a className="underline" href="https://pixabay.com/" target="_blank" rel="noreferrer">Pixabay</a>{T(" by WebTechExperts, WebDonut, rydv151, and Gifennse. Typeface: Vazirmatn.", "، کار WebTechExperts، WebDonut، rydv151 و Gifennse. قلم: وزیرمتن.")}
          </p>
        </footer>
      </div>

      <Console selected={sku} onSelect={setSku} onShowCode={showCode} />
      {taxNumber && <TaxNumberDialog value={taxNumber} onClose={() => { setTaxNumber(null); history.replaceState(null, "", location.pathname); }} />}
    </>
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

  return (
    <Button look="quiet" small onClick={toggle} className="hover:bg-sheet">
      {isLight ? <Moon size={17} aria-hidden /> : <Sun size={17} aria-hidden />}{isLight ? T("Dark mode", "حالت تیره") : T("Light mode", "حالت روشن")}
    </Button>
  );
}
