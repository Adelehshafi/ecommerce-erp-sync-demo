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
          <div className="flex items-center gap-2">
            <p className="me-auto text-lg font-extrabold">OmniSync</p>
            <a href={REPOSITORY} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-2 rounded-label px-3 text-[0.8125rem] font-semibold text-muted hover:bg-sheet hover:text-ink"><Code2 size={17} aria-hidden />کد پروژه</a>
            <ThemeButton />
          </div>
          <div className="mt-5 grid items-end gap-x-12 gap-y-3 sm:mt-8 lg:grid-cols-[1.9fr_1fr]">
            <h1 className="text-[1.75rem] leading-[1.5] font-extrabold sm:text-[2.375rem] sm:leading-[1.4]">هر جفت کفشی که در مغازه بفروشید، همان لحظه از سایت و ترب هم کم می‌شود.</h1>
            <p className="max-w-[60ch] text-muted">
              یک فاکتور ثبت کنید، اینترنت مغازه را قطع کنید یا یک صفر از قیمت جا بیندازید و ببینید چه می‌شود. این صفحه شبیه‌سازی است و به هلو، سپیدار، ترب یا سایت واقعی وصل نیست.
            </p>
          </div>
        </header>

        <main>
          <Board sku={sku} onSelect={setSku} />

          <div className="mt-8 rounded-sheet bg-sheet">
            <Tabs<Tab>
              label="بخش‌های پنل"
              value={tab}
              onChange={setTab}
              className="border-b border-line px-1 sm:px-2"
              tabs={[
                { id: "stock", label: "موجودی" }, { id: "price", label: "قیمت و ترب" },
                { id: "orders", label: "سفارش و فاکتور" }, { id: "queue", label: "صف و خطاها", count: attention },
                { id: "code", label: "کد قبل و بعد" },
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
          <p>مغازه، مشتری‌ها و قیمت رقیب‌ها ساختگی‌اند. همین قانون‌ها در کد لاراول پروژه هم هست و با آزمون خودکار بررسی شده؛ برای وصل شدن به نرم‌افزار واقعی، دسترسی همان مغازه لازم است.</p>
          <p>
            عکس کفش‌ها از <a className="underline" href="https://pixabay.com/" target="_blank" rel="noreferrer">Pixabay</a>، کار WebTechExperts، WebDonut، rydv151 و Gifennse. قلم: وزیرمتن.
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
      {isLight ? <Moon size={17} aria-hidden /> : <Sun size={17} aria-hidden />}{isLight ? "حالت تیره" : "حالت روشن"}
    </Button>
  );
}
