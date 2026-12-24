import { RotateCw } from "lucide-react";
import { comma, counted, fromNow, money, num, skuText } from "../lib/format";
import { T } from "../lib/lang";
import { shop, useNow, useShop } from "../shop";
import { drivers } from "../sim/drivers";
import { riskMessage, withVat } from "../sim/money";
import type { Dashboard, MessageStatus } from "../sim/types";
import { Button, Chip, type Tone } from "./ui";

const messageChip: Record<MessageStatus, { tone: Tone; text: string }> = {
  pending: { tone: "wait", text: T("Waiting", "در صف انتظار") },
  sending: { tone: "wait", text: T("Sending", "در حال ارسال") },
  delivered: { tone: "ok", text: T("Delivered", "موفق") },
  superseded: { tone: "idle", text: T("Replaced by a newer one", "جایش پیام تازه‌تر رفت") },
  dead: { tone: "out", text: T("Failed", "خطا") },
};

/** One wrong price often hits every size, so the manager decides once for all of them. */
function groupHolds({ price_holds: holds, variants }: Dashboard) {
  const groups = new Map<string, { name: string; sizes: string[]; hold: Dashboard["price_holds"][number]; ids: number[] }>();

  for (const hold of holds) {
    const { title, color, size, image } = variants.find((variant) => variant.sku === hold.sku)!;
    const key = `${image}:${hold.current_price}:${hold.proposed_price}`;
    const group = groups.get(key) ?? { name: `${title}${comma}${color}`, sizes: [], hold, ids: [] };
    if (!group.sizes.includes(size)) group.sizes.push(size);
    group.ids.push(hold.id);
    groups.set(key, group);
  }

  return [...groups.values()];
}

export function Queue() {
  const { dashboard } = useShop();
  const now = useNow();
  const { messages, unmapped_codes: codes, accounting } = dashboard;
  const holds = groupHolds(dashboard);
  const place = { erp: drivers[accounting.driver].name, site: T("the website", "سایت"), torob: T("Google Shopping", "ترب") };

  return (
    <div className="divide-y divide-line">
      <section className="p-4">
        <h3 className="font-bold">{T("Waiting for your decision", "منتظر تصمیم شما")}</h3>
        {holds.length === 0 && codes.length === 0 && (
          <p className="mt-1 text-muted">{T("Nothing is waiting. Drop a zero from a price under “Prices and Google Shopping” to see what shows up here.", "چیزی منتظر نیست. در بخش «قیمت و ترب» یک صفر از قیمت جا بیندازید تا ببینید اینجا چه می‌آید.")}</p>
        )}
        <ul className="mt-2 space-y-4">
          {holds.map(({ name, sizes, hold, ids }) => (
            <li key={ids[0]} className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="min-w-0 flex-1 basis-72 leading-7">
                <p className="font-semibold">{name}{comma}{T(sizes.length === 1 ? "size" : "sizes", "سایز")} {sizes.map((size) => num(Number(size))).join(comma)}</p>
                <p>{T("From", "از")} <strong>{money(withVat(hold.current_price))}</strong> {T("to", "به")} <strong className="text-out">{money(withVat(hold.proposed_price))}</strong></p>
                <p className="text-[0.8125rem] leading-6 text-muted">{riskMessage[hold.risk]}</p>
              </div>
              <div className="flex gap-2">
                <Button small look="solid" onClick={() => ids.forEach((id) => shop.decide(id, false))}>{T("Reject and keep the old price", "رد کن، قیمت قبلی بماند")}</Button>
                <Button small onClick={() => ids.forEach((id) => shop.decide(id, true))}>{T("Approve and publish", "درست است، منتشر کن")}</Button>
              </div>
            </li>
          ))}
          {codes.map(({ code, seen }) => (
            <li key={code} className="leading-7">
              <p className="font-semibold">{T("Unmapped item:", "کالای بدون نگاشت:")} <bdi dir="ltr" className="font-mono text-sm">{code}</bdi></p>
              <p className="text-[0.8125rem] text-muted">{T(`Seen ${counted(seen, "time", "بار")} on store invoices but not set up on the website.`, `${num(seen)} بار در فاکتورهای مغازه آمده ولی در سایت تعریف نشده است.`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="p-4 pb-2">
          <h3 className="font-bold">{T("Messages in the queue", "پیام‌های صف")}</h3>
          <p className="text-[0.8125rem] leading-6 text-muted">{T("An undelivered message is sent again after 2 minutes, after 5 minutes, and then every 15 minutes. After 48 hours without success, it is marked “Failed” and waits for you.", "پیامی که نرسد، پس از ۲، ۵ و بعد هر ۱۵ دقیقه دوباره می‌رود. پس از ۴۸ ساعت ناکامی «خطا» می‌شود و منتظر شما می‌ماند.")}</p>
        </div>
        {messages.length === 0 && <p className="px-4 pb-6 text-muted">{T("No messages yet. Record a sale or change the stock.", "هنوز پیامی نیست. یک فاکتور ثبت کنید یا موجودی را کم و زیاد کنید.")}</p>}
        <ul className="divide-y divide-line/60">
          {messages.map((message) => {
            const { tone, text } = messageChip[message.status];
            const isOpen = message.status === "pending" || message.status === "dead";
            return (
              <li key={message.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2 md:grid-cols-[minmax(0,1fr)_11rem_minmax(0,1.2fr)_8rem]">
                <p className="leading-6"><span className="font-semibold">{T("To", "به")} {place[message.channel]}</span> <bdi dir="ltr" className="text-[0.8125rem] text-muted">{skuText(message.subject)}</bdi></p>
                <div><Chip tone={tone}>{text}</Chip></div>
                <p className="text-[0.8125rem] leading-6 text-muted">
                  {counted(message.attempts, "attempt", "تلاش")}{message.last_error && <>{comma}<bdi dir="ltr">{message.last_error}</bdi></>}{message.status === "pending" && `${comma}${T("next", "بعدی:")} ${fromNow(message.next_attempt_at, now)}`}
                </p>
                <div className="text-end">{isOpen && message.attempts > 0 && <Button small onClick={() => shop.retry(message.id)}><RotateCw size={15} aria-hidden />{T("Send again", "ارسال دوباره")}</Button>}</div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
