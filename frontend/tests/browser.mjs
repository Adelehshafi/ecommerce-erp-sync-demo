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

async function visit({ hash = "", search = "", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => !/^(file|data|blob):/.test(request.url()) && problems.push(`Unexpected request to ${request.url()}`));
  await page.goto(url + search + hash);
  await page.locator("#board").waitFor();
  return page;
}

const tab = (page, name) => page.getByRole("tab", { name }).click();
const openConsole = (page) => page.getByRole("button", { name: "System & Security Inspector" }).click();
const tabs = ["Stock", "Prices and Google Shopping", "Orders and invoices", "Queue and errors", "Code before and after"];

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
      for (const name of ["Live API trace", "Code diff", "Live self-audit", "Failure simulator"]) {
        await tab(page, name);
        const wide = await page.locator(".console [role=tabpanel]").evaluate((panel) => panel.scrollWidth - panel.clientWidth);
        assert.ok(wide <= 0, `${name} is ${wide}px too wide at ${width}px`);
      }
      await page.context().close();
    }
  },

  async "a sale in the shop reaches the site and Google Shopping"() {
    const page = await visit();
    await page.getByRole("button", { name: "Record an in-store sale in QuickBooks" }).click();
    await page.getByText(/All three places matched in .* seconds/).waitFor();
    assert.ok(await page.getByRole("button", { name: "Out of stock" }).isDisabled());
    await page.getByRole("button", { name: "Fix all with one click" }).click();
    await page.getByText(/listings? do(es)? not match the store/).waitFor({ state: "detached" });
    for (const [label, name] of [["NetSuite", "NetSuite"], ["Square or custom REST", "the accounting software"]]) {
      await page.getByRole("radio", { name: label }).check();
      await page.getByRole("button", { name: `Record an in-store sale in ${name}` }).waitFor();
    }
  },

  ...Object.fromEntries([["race", "outage"], ["duplicate", "price", "twice"], ["late", "forged", "unknown"], ["limit", "bot"]].map((ids) => [`scenarios ${ids.join(", ")}`, async () => {
    const titles = { race: "Two customers, one last pair", outage: "Store internet outage", duplicate: "Duplicate webhook", price: "A price that is far off", twice: "Last pair sold both in the store and online", late: "An old stock count that arrives late", forged: "Forged request", limit: "The website asks us to slow down", bot: "A bot hammers the order form", unknown: "An item the website does not know" };
    const page = await visit();
    await openConsole(page);
    for (const id of ids) {
      await page.getByRole("button", { name: titles[id] }).click();
      await page.getByRole("button", { name: "Run", exact: true }).click();
      await page.getByRole("button", { name: "Run again" }).waitFor({ timeout: 45_000 });
      assert.ok(await page.getByText("With this system").isVisible(), id);
    }
    if (ids.includes("outage")) {
      await page.getByRole("button", { name: "Laravel code for this failure, before and after" }).click();
      assert.equal(await page.getByRole("tab", { name: "Code before and after" }).getAttribute("aria-selected"), "true");
      assert.ok(await page.getByRole("radio", { name: "Store outage" }).isChecked());
      assert.match(await page.getByRole("tabpanel").innerText(), /Http::timeout\(5\)[\s\S]+retryLater/);
    }
    if (ids.includes("price")) {
      await page.keyboard.press("Escape");
      await tab(page, "Queue and errors");
      await page.getByRole("button", { name: "Reject and keep the old price" }).click();
      await page.getByText("Nothing is waiting").waitFor();
    }
  }])),

  async "a price with a missing zero is held and a fair one is published"() {
    const page = await visit();
    await tab(page, "Prices and Google Shopping");
    await page.getByRole("button", { name: "Drop a zero" }).click();
    await page.getByRole("button", { name: "Save new price" }).click();
    await page.getByText(/Held for review\. The new price is exactly ten times/).waitFor();
    await page.getByRole("button", { name: "Match the price" }).first().click();
    await page.getByText("The new price was accepted").waitFor();
    await page.getByRole("button", { name: "Sync prices with Google Shopping now" }).click();
    await page.getByText(/Google’s crawler read 20 items/).waitFor();
    const feed = JSON.parse(await page.getByLabel("JSON feed", { exact: true }).innerText());
    assert.equal(feed.items.length, 20);
    assert.equal(feed.items.find((item) => item.id === "HARBOR-WHT-42").price, "119.60 USD");
  },

  async "an order becomes an invoice and a label on paper"() {
    const page = await visit();
    await tab(page, "Orders and invoices");
    await page.getByRole("button", { name: "New order" }).click();
    await page.getByLabel("Mobile number").fill("123");
    await page.getByRole("button", { name: "Place order and view invoice" }).click();
    await page.getByText("Enter a mobile number with its country code").waitFor();
    await page.getByLabel("Mobile number").fill("+1 202 555 0145");
    await page.getByLabel("Add another shoe").selectOption("NEGIN-OLV-42");
    await page.getByRole("button", { name: "Place order and view invoice" }).click();
    await page.getByRole("heading", { name: "Sales Invoice" }).waitFor();
    assert.ok(await page.getByText(/three hundred twenty-one dollars and twenty cents/).isVisible());
    await page.getByText("waiting to be booked").waitFor({ state: "detached" });
    await fitsOnPaper(page, 210 - 24);
    await page.pdf({ path: `${output}/invoice.pdf`, preferCSSPageSize: true });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Shipping label" }).first().click();
    await page.getByRole("radio", { name: "FedEx Home Delivery" }).check();
    await fitsOnPaper(page, 100 - 10);
    await page.pdf({ path: `${output}/label.pdf`, preferCSSPageSize: true });
  },

  async "the QR code of an invoice opens its check"() {
    const good = await visit({ hash: "#invoice=DEF5GH0481F000000000C2" });
    await good.getByText("The check digit is correct").waitFor();
    const bad = await visit({ hash: "#invoice=DEF5GH0481F000000000C3" });
    await bad.getByText("The check digit does not match").waitFor();
  },

  async "Persian is one click away and stays chosen"() {
    const persianTabs = ["موجودی", "قیمت و ترب", "سفارش و فاکتور", "صف و خطاها", "کد قبل و بعد"];
    const page = await visit();
    assert.deepEqual(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]), ["en", "ltr"]);
    assert.equal((await page.locator("body").innerText()).match(/[آ-ی]+/g), null, "nothing on the English page is Persian");
    await page.getByRole("button", { name: "FA", exact: true }).click();
    await page.getByRole("button", { name: /ثبت فاکتور فروش حضوری در نرم‌افزار هلو/ }).click();
    await page.getByText(/هر سه جا در .* ثانیه یکی شد/).waitFor();
    assert.deepEqual(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]), ["fa", "rtl"]);
    await page.getByRole("tab", { name: "موجودی" }).focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.getByRole("tab", { name: "قیمت و ترب" }).getAttribute("aria-selected"), "true");
    await page.goto(url);
    await page.locator("html[lang=fa]").waitFor();
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      for (const name of persianTabs) {
        await tab(page, name);
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(extra <= 0, `${name} is ${extra}px too wide at ${width}px`);
      }
    }
  },

  async "changing the language keeps the work"() {
    const page = await visit();
    await page.getByRole("button", { name: "Record an in-store sale" }).click();
    await page.getByText(/All three places matched/).waitFor();
    await page.getByRole("radio", { name: /Low stock/ }).check();
    await page.getByLabel("Search shoes").fill("RIDGE");
    await openConsole(page);
    await tab(page, "Live API trace");
    const rows = () => page.locator(".dk-row").count();
    const before = await rows();
    await page.getByRole("button", { name: "FA", exact: true }).click();
    await page.locator("html[lang=fa] .console").waitFor();
    assert.equal(await page.locator("#board .shoebox[data-full=true]").count(), 0, "the sold pair stays sold");
    assert.ok(await page.getByRole("radio", { name: /رو به اتمام/ }).isChecked());
    assert.equal(await page.getByLabel("جست‌وجوی کفش").inputValue(), "RIDGE");
    assert.equal(await page.getByRole("tab", { name: "ردیابی زندهٔ API" }).getAttribute("aria-selected"), "true");
    assert.equal(await rows(), before);
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await page.locator("html[lang=en] .console").waitFor();
    assert.equal((await page.locator("body").innerText()).match(/[آ-ی]+/g), null, "no Persian comes back with the session");
  },

  async "the command palette and the tour work from the keyboard"() {
    const page = await visit({ reducedMotion: "reduce" });
    await page.keyboard.press("Control+k");
    await page.keyboard.type("409");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Run again" }).waitFor({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "One-minute tour" }).click();
    for (const step of ["Sell a pair", "English in dollars", "Print an invoice", "Break it on purpose"]) {
      await page.locator(".dk-card", { hasText: step }).waitFor();
      await page.locator(".dk-card .dk-main").click();
    }
    assert.equal(await page.locator(".dk-card").count(), 0);
    await openConsole(page);
    await tab(page, "Live self-audit");
    assert.equal(await page.locator(".dk-audit li .dk-warn").count(), 0, await page.locator(".dk-audit").innerText());
  },

  async "keyboard, themes, contrast and reduced motion"() {
    const page = await visit({ reducedMotion: "reduce" });
    await page.getByRole("tab", { name: "Stock", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.getByRole("tab", { name: "Prices and Google Shopping" }).getAttribute("aria-selected"), "true");
    await openConsole(page);
    await page.keyboard.press("Escape");
    for (const theme of ["dark", "light"]) {
      for (const name of tabs) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(lowContrast), [], `${theme}, ${name}`);
      }
      await openConsole(page);
      for (const name of ["Failure simulator", "Live API trace", "Code diff", "Live self-audit"]) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(lowContrast), [], `${theme}, ${name}`);
      }
      await page.getByRole("button", { name: "Close inspector" }).click();
      if (theme === "dark") await page.getByRole("button", { name: "Light mode" }).click();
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
