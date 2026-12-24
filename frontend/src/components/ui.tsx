import { useEffect, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { DIGITS, num } from "../lib/format";
import { getLang, T } from "../lib/lang";

export const cn = (...names: (string | false | undefined)[]): string => names.filter(Boolean).join(" ");

export type Tone = "ok" | "low" | "out" | "wait" | "idle";

const text: Record<Tone, string> = { ok: "text-ok", low: "text-low", out: "text-out", wait: "text-wait", idle: "text-muted" };
const soft: Record<Tone, string> = {
  ok: "bg-ok/14 text-ok", low: "bg-low/14 text-low", out: "bg-out/14 text-out", wait: "bg-wait/14 text-wait", idle: "bg-muted/14 text-muted",
};
export const toneText = (tone: Tone): string => text[tone];

/** Green: enough. Yellow: the last two pairs. Red: none. */
export const stockTone = (pairs: number): Tone => (pairs <= 0 ? "out" : pairs <= 2 ? "low" : "ok");
export const statusTone = (status: number): Tone => (status < 300 ? "ok" : status >= 500 ? "out" : "low");

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: "solid" | "line" | "quiet";
  small?: boolean;
}

export function Button({ look = "line", small, className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-label font-semibold transition-[background-color,transform,opacity] duration-150 active:translate-y-px disabled:opacity-45",
        small ? "min-h-9 max-md:min-h-11 px-3 text-[0.8125rem]" : "min-h-11 px-4 text-sm",
        look === "solid" && "bg-ink text-floor hover:bg-ink/88",
        look === "line" && "border border-line bg-sheet hover:bg-raised",
        look === "quiet" && "text-muted hover:bg-raised hover:text-ink",
        className,
      )}
      {...rest}
    />
  );
}

export function Chip({ tone, icon, children, className }: { tone: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-label px-2 py-0.5 text-[0.8125rem] leading-6 font-semibold whitespace-nowrap", soft[tone], className)}>
      {icon ?? <i aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Numbers roll like the counter of a cash register, so a change is seen even from the corner of the eye. */
export function Digits({ value, className }: { value: number; className?: string }) {
  const digits = String(Math.abs(value));

  return (
    <span className={cn("inline-block", className)}>
      <span className="sr-only">{num(value)}</span>
      <span aria-hidden dir="ltr" className="inline-flex">
        {value < 0 && "−"}
        {[...digits].map((digit, index) => (
          <span key={digits.length - index} className="digit">
            {/* The digit itself gives the width, so a narrow "۱" leaves no gap. */}
            <b className="invisible font-[inherit]">{num(Number(digit))}</b>
            <span style={{ transform: `translateY(${Number(digit) * -10}%)` }}>
              {[...DIGITS].map((one) => <span key={one}>{one}</span>)}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}

/** A few options of which one is on. Real radio buttons, so arrow keys work. */
export function Choice<T extends string>({ label, value, options, onChange, className }: ChoiceProps<T>) {
  return (
    <fieldset className={cn("flex min-w-0 flex-wrap gap-1 rounded-label bg-floor p-1", className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="relative flex-auto">
          <input type="radio" name={label} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} className="peer absolute inset-0 cursor-pointer opacity-0" />
          <span className="flex min-h-9 max-md:min-h-11 items-center justify-center rounded-label px-3 text-center text-[0.8125rem] leading-5 font-semibold text-muted transition-colors peer-checked:bg-raised peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-ink peer-hover:text-ink">
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Switch({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="inline-flex min-h-9 max-md:min-h-11 items-center gap-2 rounded-label text-[0.8125rem] font-semibold">
      <span aria-hidden className={cn("relative h-5 w-9 rounded-full transition-colors duration-200", on ? "bg-ok" : "bg-out")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-floor transition-[inset-inline-start] duration-200", on ? "start-[1.125rem]" : "start-0.5")} />
      </span>
      {children}
    </button>
  );
}

/** The browser's own modal dialog: focus stays inside and Escape closes it. */
export function Dialog({ title, onClose, children, wide, actions }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  // Directly in the body, so that printing can hide everything else.
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className={cn("m-auto max-h-[94dvh] w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-sheet border border-line bg-sheet text-ink", wide ? "max-w-4xl" : "max-w-xl")}
    >
      <header className="no-print sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-sheet px-4 py-2.5">
        <h2 className="me-auto text-base font-bold">{title}</h2>
        {actions}
        <Button look="quiet" small onClick={onClose} aria-label={T("Close", "بستن")} className="px-2 max-md:min-w-11"><X size={18} aria-hidden /></Button>
      </header>
      {children}
    </dialog>,
    document.body,
  );
}

interface TabsProps<T extends string> {
  label: string;
  value: T;
  tabs: { id: T; label: string; count?: number }[];
  onChange: (id: T) => void;
  className?: string;
}

export function Tabs<T extends string>({ label, value, tabs, onChange, className }: TabsProps<T>) {
  const move = (event: KeyboardEvent): void => {
    // Persian runs from right to left, so there the left arrow means "next".
    const [next, previous] = getLang() === "fa" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    const step = event.key === next ? 1 : event.key === previous ? -1 : 0;
    if (step === 0) return;
    const target = tabs[(tabs.findIndex((tab) => tab.id === value) + step + tabs.length) % tabs.length].id;
    onChange(target);
    document.getElementById(`tab-${target}`)?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={move} className={cn("flex gap-1 overflow-x-auto", className)}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={tab.id === value}
          aria-controls={`panel-${tab.id}`}
          tabIndex={tab.id === value ? 0 : -1}
          onClick={() => onChange(tab.id)}
          className="flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-semibold whitespace-nowrap text-muted transition-colors -outline-offset-2 hover:text-ink aria-selected:border-ink aria-selected:text-ink"
        >
          {tab.label}
          {!!tab.count && <span className="rounded-label bg-out/14 px-1.5 text-xs leading-5 text-out">{num(tab.count)}</span>}
        </button>
      ))}
    </div>
  );
}

export const tabPanel = (id: string) => ({ role: "tabpanel", id: `panel-${id}`, "aria-labelledby": `tab-${id}` });

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[0.8125rem] text-muted">{label}</span>
      {children}
      {error && <span role="alert" className="mt-1 block text-[0.8125rem] text-out">{error}</span>}
    </label>
  );
}

export const inputStyle = "min-h-11 w-full rounded-label border border-line bg-floor px-3 text-base sm:text-sm";

/** Something written by or for a machine, so it runs from left to right. */
export function Block({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-[0.8125rem] font-semibold">{title}</figcaption>
      <pre dir="ltr" tabIndex={0} className="overflow-x-auto rounded-label bg-floor p-3 text-start font-mono text-xs leading-5">{children}</pre>
    </figure>
  );
}
