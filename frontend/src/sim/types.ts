/** JSON shapes of the Laravel API in backend/. contracts/api.json keeps both sides equal. */

export type Channel = "erp" | "site" | "torob";
export type DriverName = "holoo" | "sepidar" | "rest";
export type OrderStatus = "reserved" | "invoiced" | "cancelled" | "shortage";
export type MessageStatus = "pending" | "sending" | "delivered" | "superseded" | "dead";
export type PriceRisk = "tenfold" | "below_floor" | "deviation";
export type ListingState = "synced" | "queued" | "mismatch";
export type EventType = "invoice.created" | "invoice.returned" | "stock.counted" | "price.changed" | "heartbeat";

export interface HttpRequest {
  method: "GET" | "POST" | "PUT";
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface HttpResponse<T = unknown> {
  status: number;
  /** Only the ones worth reading. */
  headers?: Record<string, string>;
  body: T;
}

export interface EventItem {
  code: string;
  quantity?: number;
  on_hand?: number;
  price?: number;
}

export interface AccountingEvent {
  type: EventType;
  event_id?: string;
  sequence?: number;
  reference?: string;
  external_ref?: string;
  items?: EventItem[];
}

export interface EventOutcome {
  outcome: "applied" | "duplicate" | "echo" | "stale" | "unmapped" | "alive";
  unmapped?: string[];
  held?: number[];
}

export interface Customer {
  name: string;
  phone: string;
  address?: string | null;
}

export interface OrderLine {
  sku: string;
  quantity: number;
  unit_price?: number;
  discount?: number;
}

export interface OrderData {
  items: OrderLine[];
  customer: Customer;
  expected_total?: number;
}

export interface OrderSummary {
  number: string;
  status: OrderStatus;
  total: number;
}

export interface ApiFailure {
  code: string;
  message: string;
  available?: number;
  other_sizes?: string[];
  hold_id?: number;
  current_total?: number;
}

export interface Amounts {
  gross: number;
  discount: number;
  net: number;
  vat: number;
  total: number;
}

export interface Invoice extends OrderSummary {
  tax_number: string;
  issued_at: string;
  erp_invoice: string | null;
  seller: string;
  customer: Customer;
  vat_percent: number;
  lines: (Amounts & { sku: string; title: string; quantity: number; unit_price: number })[];
  totals: Amounts;
}

export interface ListingView {
  stock: number;
  price: number;
  synced_at: string | null;
  state: ListingState;
}

export interface VariantView {
  sku: string;
  erp_code: string;
  title: string;
  color: string;
  size: string;
  image: string;
  on_hand: number;
  reserved: number;
  held_back: number;
  available: number;
  price: number;
  final_price: number;
  /** The lowest final price that still earns the agreed margin. */
  floor_price: number;
  channels: { site: ListingView; torob: ListingView };
}

export interface MessageView {
  id: number;
  channel: Channel;
  subject: string;
  status: MessageStatus;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
}

export interface Dashboard {
  accounting: { driver: DriverName; online: boolean; last_seen_at: string | null };
  variants: VariantView[];
  orders: (OrderSummary & { customer_name: string; erp_invoice: string | null; created_at: string })[];
  messages: MessageView[];
  price_holds: { id: number; sku: string; current_price: number; proposed_price: number; risk: PriceRisk }[];
  unmapped_codes: { code: string; seen: number }[];
}

export interface FeedProduct {
  page_unique: string;
  page_url: string;
  product_group_id: string;
  title: string;
  current_price: number;
  availability: boolean;
  category_name: string;
  image_links: string[];
  spec: Record<string, string>;
  date_added: string;
  date_updated: string;
}

export interface Feed {
  api_version: "torob_api_v3";
  current_page?: number;
  total: number | null;
  max_pages: number | null;
  next_cursor: string | null;
  products: FeedProduct[];
}
