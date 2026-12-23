import { excerpt, samples, type Source } from "../lib/samples";
import { Block, Choice } from "./ui";
import { T } from "../lib/lang";

export const REPOSITORY = "https://github.com/Adelehshafi/ecommerce-erp-sync-demo";

const php = import.meta.glob<string>(
  ["../../../backend/tests/Legacy/*.php", "../../../backend/app/Services/{StockService,Outbox,ErpInbox}.php", "../../../backend/app/Support/InvoiceMath.php"],
  { query: "?raw", import: "default", eager: true },
);

/** Comments step back and PHP's own words stand out. That is enough to read ten lines. */
function Php({ code }: { code: string }) {
  return code.split(/(\/\/.*|\b(?:public|private|static|function|return|if|foreach|try|catch|throw|new|as|use|fn)\b)/).map((part, index) => (
    index % 2 === 0 ? part : <span key={index} className={part.startsWith("//") ? "text-muted" : "font-bold"}>{part}</span>
  ));
}

function File({ look, title, file, method }: Source & { look: string; title: string }) {
  return (
    <Block
      title={(
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className={look}>{title}</span>
          <a href={`${REPOSITORY}/blob/main/backend/${file}`} target="_blank" rel="noreferrer" dir="ltr" className="font-mono text-xs font-normal text-muted underline underline-offset-4 hover:text-ink">{file.split("/").at(-1)}</a>
        </span>
      )}
    >
      <Php code={excerpt(php[`../../../backend/${file}`], method)} />
    </Block>
  );
}

export function Code({ sample: id, onSample }: { sample: string; onSample: (id: string) => void }) {
  const sample = samples.find((one) => one.id === id)!;

  return (
    <div className="space-y-4 p-4">
      <Choice label={T("Code sample", "نمونه کد")} value={id} onChange={onSample} options={samples.map((one) => ({ value: one.id, label: one.title }))} className="w-fit" />
      <p className="max-w-[80ch] leading-7">{sample.lesson}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <File look="text-out" title={T("The usual code", "کد معمول")} {...sample.before} />
        <File look="text-ok" title={T("This project’s code", "کد این پروژه")} {...sample.after} />
      </div>
      <p className="text-[0.8125rem] leading-6 text-muted">{T("The test that proves the difference:", "آزمونی که این تفاوت را ثابت می‌کند:")} <bdi dir="ltr" className="font-mono text-xs break-all">{sample.proof}</bdi></p>
    </div>
  );
}
