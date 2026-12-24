import { useState } from "react";
import { Printer } from "lucide-react";
import { encode } from "uqr";
import { code128 } from "../lib/barcode";
import { amount, amountInWords, clock, comma, counted, localDigits, longDate, money, num, shortDate, skuText, totalAmount } from "../lib/format";
import { T } from "../lib/lang";
import { shop, useShop } from "../shop";
import { readTaxNumber } from "../sim/money";
import { Button, Choice, Dialog } from "./ui";

const PAGE = "https://adelehshafi.github.io/ecommerce-erp-sync-demo/";
const PrintButton = () => <Button look="solid" small onClick={() => window.print()}><Printer size={16} aria-hidden />{T("Print", "چاپ")}</Button>;

function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");

  return <svg role="img" aria-label={T("Invoice QR code", "کد QR فاکتور")} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="size-28"><path d={path} fill="#000" /></svg>;
}

function Barcode({ text }: { text: string }) {
  const widths = code128(text);
  // Scanners need ten empty modules on both sides.
  const starts = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width, 10));
  const total = widths.reduce((sum, width) => sum + width, 20);

  return (
    <svg role="img" aria-label={T(`Barcode ${text}`, `بارکد ${text}`)} viewBox={`0 0 ${total} 40`} preserveAspectRatio="none" shapeRendering="crispEdges" className="h-20 w-full">
      {widths.map((width, index) => index % 2 === 0 && <rect key={starts[index]} x={starts[index]} width={width} height={40} fill="#000" />)}
    </svg>
  );
}

export function InvoiceDialog({ number, onClose }: { number: string; onClose: () => void }) {
  useShop();
  const invoice = shop.invoice(number);
  const { customer, totals } = invoice;

  return (
    <Dialog title={T(`Invoice for order ${number}`, `فاکتور سفارش ${number}`)} onClose={onClose} wide actions={<PrintButton />}>
      <div className="overflow-x-auto bg-raised p-3 sm:p-6 print:overflow-visible print:bg-white print:p-0">
        <article className="paper mx-auto w-[46rem] p-7">
          <header className="flex items-start justify-between gap-6">
            <div>
              <h3 className="text-xl font-extrabold">{T("Sales Invoice", "فاکتور فروش")}</h3>
              <p className="mb-2 font-bold text-[#b02c18]">{T("Sample, not valid for tax purposes", "نمونه، فاقد اعتبار مالیاتی")}</p>
              <p>{T("Invoice check number:", "شمارهٔ مالیاتی:")} <bdi dir="ltr" className="font-mono font-bold">{invoice.tax_number}</bdi></p>
              <p>{T("Order number:", "شمارهٔ سفارش:")} <bdi dir="ltr">{invoice.number}</bdi></p>
              <p>{T("Accounting invoice number:", "شمارهٔ فاکتور حسابداری:")} {invoice.erp_invoice ? <bdi>{localDigits(invoice.erp_invoice)}</bdi> : T("waiting to be booked", "در صف ثبت")}</p>
              <p>{T("Issued:", "تاریخ و ساعت صدور:")} {longDate(invoice.issued_at)}{comma}{clock(invoice.issued_at)}</p>
            </div>
            <QrCode text={`${PAGE}#invoice=${invoice.tax_number}`} />
          </header>

          <div className="my-4 grid grid-cols-2 gap-4 border-y border-[#9aa4a8] py-3">
            <div><p className="font-bold">{T("Seller", "فروشنده")}</p><p>{invoice.seller}</p><p>{T("1 Sample Street, New York, NY 10001", "تهران، خیابان نمونه، پلاک ۱")}</p></div>
            <div><p className="font-bold">{T("Buyer", "خریدار")}</p><p>{customer.name}{comma}<bdi dir="ltr">{localDigits(customer.phone)}</bdi></p><p>{customer.address}</p></div>
          </div>

          <table>
            <thead>
              <tr>{[
                T("No.", "ردیف"), T("Item", "شرح کالا"), T("Qty.", "تعداد"), T("Unit price", "مبلغ واحد"), T("Amount", "مبلغ کل"), T("Discount", "تخفیف"),
                T(`Tax ${invoice.vat_percent}%`, `مالیات ${num(invoice.vat_percent)}٪`), T("Total", "جمع"),
              ].map((title) => <th key={title}>{title}</th>)}</tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, index) => (
                <tr key={line.sku} className="text-center">
                  <td>{num(index + 1)}</td>
                  <td className="text-start">{localDigits(line.title)}<br /><bdi dir="ltr" className="text-xs">{skuText(line.sku)}</bdi></td>
                  <td>{num(line.quantity)}</td>
                  {[line.unit_price, line.gross, line.discount, line.vat, line.total].map((value, column) => <td key={column}>{amount(value)}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="text-center font-bold">
                <td colSpan={4} className="text-start">{T("Total (USD)", "جمع (ریال)")}</td>
                {[totals.gross, totals.discount, totals.vat, totals.total].map((value, column) => <td key={column}>{amount(value)}</td>)}
              </tr>
            </tfoot>
          </table>

          <p className="mt-4 text-base font-extrabold">{T("Amount due:", "مبلغ قابل پرداخت:")} {totalAmount(totals.total)}</p>
          <p>{T(`In words: ${amountInWords(totals.total)}`, `به حروف: ${amountInWords(totals.total)} (برابر با ${money(totals.total)})`)}</p>
          <p className="text-xs">{T("“Tax” is a sample rate for sales tax or VAT. Each amount is rounded to the cent, so a sum can differ by one cent.", "")}</p>
          <div className="mt-8 grid grid-cols-2 pb-10 text-center"><p>{T("Seller’s stamp and signature", "مهر و امضای فروشنده")}</p><p>{T("Buyer’s signature", "امضای خریدار")}</p></div>
        </article>
      </div>
    </Dialog>
  );
}

const CARRIERS = [T("UPS Ground", "پست پیشتاز"), T("FedEx Home Delivery", "تیپاکس"), T("USPS Priority Mail", "اسنپ‌باکس")].map((name) => ({ value: name, label: name }));

export function LabelDialog({ number, onClose }: { number: string; onClose: () => void }) {
  const [carrier, setCarrier] = useState(CARRIERS[0].value);
  const invoice = shop.invoice(number);
  const pairs = invoice.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <Dialog title={T("Shipping label", "برچسب پستی")} onClose={onClose} actions={<PrintButton />}>
      {/* While this dialog is open, the printer gets label paper instead of A4. */}
      <style>{"@page { size: 100mm 150mm; margin: 5mm; }"}</style>
      <div className="no-print px-4 pt-3">
        <Choice label={T("Carrier", "شرکت حمل")} value={carrier} options={CARRIERS} onChange={setCarrier} />
        <p className="mt-2 text-[0.8125rem] leading-6 text-muted">{T("The barcode is the order number. The carrier provides its own tracking number after it receives the package.", "بارکد، شمارهٔ سفارش است. کد رهگیری را خود شرکت حمل بعد از تحویل بسته می‌دهد.")}</p>
      </div>
      <div className="p-4 print:p-0">
        <article className="paper mx-auto w-full max-w-[22rem] border border-[#14181a] text-sm">
          <header className="flex items-center justify-between border-b border-[#14181a] px-4 py-2">
            <p className="text-lg font-extrabold">{carrier}</p>
            <p className="text-xs">{T("Sample label", "برچسب نمونه")}</p>
          </header>
          <div className="border-b border-[#14181a] px-4 py-3">
            <p className="text-xs">{T("To", "گیرنده")}</p>
            <p className="text-lg font-extrabold">{invoice.customer.name}</p>
            <p className="leading-7">{invoice.customer.address}</p>
            <p className="text-base font-bold"><bdi dir="ltr">{localDigits(invoice.customer.phone)}</bdi></p>
          </div>
          <div className="border-b border-[#14181a] px-4 py-2">
            <p className="text-xs">{T("From", "فرستنده")}</p>
            <p>{invoice.seller}{comma}{T("1 Sample Street, New York, NY 10001", "تهران، خیابان نمونه، پلاک ۱")}</p>
          </div>
          <div className="px-2 pt-3 pb-2 text-center">
            <Barcode text={invoice.number} />
            <p dir="ltr" className="mt-1 font-mono text-base font-bold tracking-widest">{invoice.number}</p>
          </div>
          <p className="flex justify-between border-t border-[#14181a] px-4 py-2"><span>{T(`${counted(pairs, "pair", "جفت")} of shoes`, `${num(pairs)} جفت کفش`)}</span><span>{shortDate(invoice.issued_at)}</span></p>
        </article>
      </div>
    </Dialog>
  );
}

/** Opened by the QR code of a printed invoice. */
export function TaxNumberDialog({ value, onClose }: { value: string; onClose: () => void }) {
  const details = readTaxNumber(value);

  return (
    <Dialog title={T("Invoice number check", "بررسی شمارهٔ مالیاتی")} onClose={onClose}>
      <div className="space-y-3 p-4">
        <p dir="ltr" className="rounded-label bg-floor p-3 text-center font-mono text-sm font-bold break-all">{value}</p>
        {details ? (
          <>
            <p className="font-bold text-ok">{T("The check digit is correct.", "رقم کنترلی درست است.")}</p>
            <p>{T("Issued on:", "تاریخ صدور:")} {longDate(new Date(details.issuedOn).toISOString())}{T(". Serial number:", "، شمارهٔ سریال:")} {num(details.serial)}</p>
          </>
        ) : <p className="font-bold text-out">{T("The check digit does not match. One or more characters are wrong.", "رقم کنترلی نمی‌خواند. یک یا چند نویسه اشتباه است.")}</p>}
        <p className="text-[0.8125rem] leading-6 text-muted">{T("This is a sample invoice with no tax validity. A real invoice must be verified with the seller or the tax authority.", "این فاکتور نمونه است و اعتبار مالیاتی ندارد. فاکتور واقعی را باید در سامانهٔ مؤدیان استعلام کرد.")}</p>
      </div>
    </Dialog>
  );
}
