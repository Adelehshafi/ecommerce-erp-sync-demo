export interface TraceEntry {
  id: number;
  at: string;
  method: string;
  path: string;
  status: number | null;
  ms: number;
  requestHeaders?: Record<string, string>;
  requestBody?: unknown;
  responseHeaders?: Record<string, string>;
  responseBody?: unknown;
  note?: string;
}

export interface Command {
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export interface TourStep {
  target: string | (() => Element | null);
  title: string;
  text: string;
  before?: () => void;
}

export interface Mounted { refresh: () => void }

export interface Kit {
  announce(text: string): void;
  copy(text: string): Promise<void>;
  mountTrace(host: HTMLElement, options: { list: () => TraceEntry[]; clear: () => void; file?: string; baseUrl?: string }): Mounted;
  mountAudit(host: HTMLElement): Mounted;
  openPalette(): void;
  startTour(step?: number): void;
}

export function createKit(options: {
  name: string;
  storagePrefix: string;
  T: (en: string, fa: string) => string;
  isFa: () => boolean;
  tour?: () => TourStep[];
  commands?: () => Command[];
  robotsNote?: () => string;
  layer?: number;
}): Kit;
export function csvCell(value: unknown): string;
