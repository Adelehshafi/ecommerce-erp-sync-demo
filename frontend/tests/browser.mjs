// Opens the built index.html in a real Chromium and uses it like a visitor.
// CHROME_PATH may point to a browser; otherwise the installed Chrome is used. OUTPUT gets the printed PDFs.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const url = new URL("../../index.html", import.meta.url).href;
const output = process.env.OUTPUT ?? fileURLToPath(new URL("../test-results", import.meta.url));
mkdirSync(output, { recursive: true });
const { CHROME_PATH: executablePath } = process.env;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
const problems = [];

async function visit({ hash = "", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => !/^(file|data|blob):/.test(request.url()) && problems.push(`Unexpected request to ${request.url()}`));
  await page.goto(url + hash);
  await page.locator("#board").waitFor();
  return page;
}

const tab = (page, name) => page.getByRole("tab", { name }).click();
const openConsole = (page) => page.getByRole("button", { name: "کنسول شبیه‌ساز وب‌سرویس، صف و لاگ خطاها" }).click();
const tabs = ["موجودی", "قیمت و ترب", "سفارش و فاکتور", "صف و خطاها", "کد قبل و بعد"];

/** Text whose contrast with what is really behind it is below WCAG AA. */
const lowContrast = () => {
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const luminance = () => {
    const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => value / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paint = (color) => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
  const found = new Set();

  for (const element of document.querySelectorAll("body *")) {
    const text = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join("");
    const style = getComputedStyle(element);
    if (!text || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || element.closest(":disabled, .sr-only, .shoebox, .flight, option")) continue;
    const parents = [];
    for (let node = element; node; node = node.parentElement) parents.unshift(node);
    paint("#fff");
    parents.forEach((node) => paint(getComputedStyle(node).backgroundColor));
    const back = luminance();
    paint(style.color);
    const front = luminance();
    const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) found.add(`${ratio.toFixed(2)} ${text.slice(0, 40)}`);
  }
  return [...found];
};

/** Lays the page out as wide as the printable part of the paper and looks for anything cut off. */
async function fitsOnPaper(page, millimetres) {
  const size = page.viewportSize();
  const width = Math.floor((millimetres / 25.4) * 96);
  await page.setViewportSize({ width, height: size.height });
  await page.emulateMedia({ media: "print" });
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, "the paper is too narrow");
  await page.emulateMedia({ media: null });
  await page.setViewportSize(size);
}

const checks = {
  async "nothing sticks out at any width"() {
    for (const width of [320, 360, 390, 768, 1024, 1366, 1920, 2560]) {
      const page = await visit({ viewport: { width, height: 800 } });
      for (const name of tabs) {
        await tab(page, name);
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(extra <= 0, `${name} is ${extra}px too wide at ${width}px`);
      }
      await openConsole(page);
      for (const name of ["لاگ زنده", "سناریوهای خطا"]) {
        await tab(page, name);
        const wide = await page.locator(".console [role=tabpanel]").evaluate((panel) => panel.scrollWidth - panel.clientWidth);
        assert.ok(wide <= 0, `${name} is ${wide}px too wide at ${width}px`);
      }
      await page.context().close();
    }
  },

  async "a sale in the shop reaches the site and Torob"() {
    const page = await visit();
    await page.getByRole("button", { name: /ثبت فاکتور فروش حضوری در نرم‌افزار هلو/ }).click();
    await page.getByText(/هر سه جا در .* ثانیه یکی شد/).waitFor();
    assert.ok(await page.getByRole("button", { name: "ناموجود در انبار" }).isDisabled());
    await page.getByRole("button", { name: "اصلاح همه با یک دکمه" }).click();
    await page.getByText(/عدد با مغازه نمی‌خواند/).waitFor({ state: "detached" });
    for (const [label, name] of [["سپیدار سیستم", "سپیدار"], ["وب‌سرویس اختصاصی REST", "نرم‌افزار حسابداری"]]) {
      await page.getByRole("radio", { name: label }).check();
      await page.getByRole("button", { name: `ثبت فاکتور فروش حضوری در نرم‌افزار ${name}` }).waitFor();
    }
  },

  ...Object.fromEntries([["race", "outage"], ["duplicate", "price", "twice"], ["late", "forged", "unknown"]].map((ids) => [`scenarios ${ids.join(", ")}`, async () => {
    const titles = { race: "تداخل خرید هم‌زمان آخرین موجودی", outage: "قطعی اینترنت سرور فروشگاه فیزیکی", duplicate: "درخواست تکراری وب‌هوک", price: "اختلاف شدید قیمت با ترب", twice: "فروش آخرین جفت، هم در مغازه و هم در سایت", late: "انبارگردانی قدیمی که دیر می‌رسد", forged: "درخواست جعلی", unknown: "کالایی که در سایت تعریف نشده" };
    const page = await visit();
    await openConsole(page);
    for (const id of ids) {
      await page.getByRole("button", { name: titles[id] }).click();
      await page.getByRole("button", { name: "اجرا کن" }).click();
      await page.getByRole("button", { name: "دوباره اجرا کن" }).waitFor({ timeout: 45_000 });
      assert.ok(await page.getByText("با این سامانه").isVisible(), id);
    }
    if (ids.includes("outage")) {
      await page.getByRole("button", { name: "کد لاراول این خطا، قبل و بعد" }).click();
      assert.equal(await page.getByRole("tab", { name: "کد قبل و بعد" }).getAttribute("aria-selected"), "true");
      assert.ok(await page.getByRole("radio", { name: "قطعی مغازه" }).isChecked());
      assert.match(await page.getByRole("tabpanel").innerText(), /Http::timeout\(5\)[\s\S]+retryLater/);
    }
    if (ids.includes("price")) {
      await page.keyboard.press("Escape");
      await tab(page, "صف و خطاها");
      await page.getByRole("button", { name: "رد کن، قیمت قبلی بماند" }).click();
      await page.getByText("چیزی منتظر نیست").waitFor();
    }
  }])),

  async "a price with a missing zero is held and a fair one is published"() {
    const page = await visit();
    await tab(page, "قیمت و ترب");
    await page.getByRole("button", { name: "یک صفر جا بینداز" }).click();
    await page.getByRole("button", { name: "ثبت قیمت تازه" }).click();
    await page.getByText(/نگه داشته شد\. قیمت جدید دقیقاً ده برابر/).waitFor();
    await page.getByRole("button", { name: "هم‌قیمت شو" }).first().click();
    await page.getByText("قیمت تازه پذیرفته شد").waitFor();
    await page.getByRole("button", { name: "همگام‌سازی فوری قیمت با ربات ترب" }).click();
    await page.getByText(/ربات ترب ۲۰ کالا را خواند/).waitFor();
    const feed = JSON.parse(await page.getByLabel("خروجی JSON").innerText());
    assert.equal(feed.products.length, 20);
    assert.equal(feed.products.find((product) => product.page_unique === "RAHSEPAR-WHT-42").current_price, 2_990_000);
  },

  async "an order becomes an invoice and a label on paper"() {
    const page = await visit();
    await tab(page, "سفارش و فاکتور");
    await page.getByRole("button", { name: "سفارش تازه" }).click();
    await page.getByLabel("موبایل").fill("۱۲۳");
    await page.getByRole("button", { name: "ثبت سفارش و دیدن فاکتور" }).click();
    await page.getByText("شمارهٔ موبایل باید ۱۱ رقم باشد").waitFor();
    await page.getByLabel("موبایل").fill("۰۹۵۰۰۰۰۰۰۰۵");
    await page.getByLabel("افزودن کفش دیگر").selectOption("NEGIN-OLV-42");
    await page.getByRole("button", { name: "ثبت سفارش و دیدن فاکتور" }).click();
    await page.getByRole("heading", { name: "فاکتور فروش" }).waitFor();
    assert.ok(await page.getByText("هشتاد میلیون و سیصد هزار ریال").isVisible());
    await page.getByText("در صف ثبت").waitFor({ state: "detached" });
    await fitsOnPaper(page, 210 - 24);
    await page.pdf({ path: `${output}/invoice.pdf`, preferCSSPageSize: true });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "برچسب پستی" }).first().click();
    await page.getByRole("radio", { name: "تیپاکس" }).check();
    await fitsOnPaper(page, 100 - 10);
    await page.pdf({ path: `${output}/label.pdf`, preferCSSPageSize: true });
  },

  async "the QR code of an invoice opens its check"() {
    const good = await visit({ hash: "#invoice=DEF5GH0481F000000000C2" });
    await good.getByText("رقم کنترلی درست است").waitFor();
    const bad = await visit({ hash: "#invoice=DEF5GH0481F000000000C3" });
    await bad.getByText("رقم کنترلی نمی‌خواند").waitFor();
  },

  async "keyboard, themes, contrast and reduced motion"() {
    const page = await visit({ reducedMotion: "reduce" });
    await page.getByRole("tab", { name: "موجودی" }).focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.getByRole("tab", { name: "قیمت و ترب" }).getAttribute("aria-selected"), "true");
    await openConsole(page);
    await page.keyboard.press("Escape");
    for (const theme of ["dark", "light"]) {
      for (const name of tabs) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(lowContrast), [], `${theme}, ${name}`);
      }
      await openConsole(page);
      for (const name of ["سناریوهای خطا", "لاگ زنده"]) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(lowContrast), [], `${theme}, ${name}`);
      }
      await page.getByRole("button", { name: "بستن کنسول" }).click();
      if (theme === "dark") await page.getByRole("button", { name: "حالت روشن" }).click();
    }
    await page.reload();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  },
};

const only = process.argv[2];
const chosen = Object.entries(checks).filter(([name]) => !only || name.includes(only));
const waiting = [...chosen];
let failed = 0;

// Four at a time: more pages than that only make each other slow.
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [name, check] = next;
    const problem = await check().then(() => null, (error) => error.message);
    if (problem !== null) failed += 1;
    console.log(problem === null ? "ok  " : "FAIL", name, problem ?? "");
  }
}));
if (problems.length > 0) console.log("FAIL console:", [...new Set(problems)].join("\n"));
await browser.close();
process.exitCode = problems.length + failed > 0 ? 1 : 0;
