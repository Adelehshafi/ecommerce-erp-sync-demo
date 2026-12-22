import { withVat } from "./money";

/**
 * The code this project replaces, with the same mistakes as backend/tests/Legacy. The console
 * runs it next to the new one, so "the usual way goes wrong" is a result and not a claim.
 */

const pause = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5); });

/** Reads the stock, does something slow, then writes the number it remembered. */
export async function sellLastPair(buyers: number): Promise<{ sold: number; stock: number }> {
  const row = { onHand: 1 };

  const buy = async (): Promise<boolean> => {
    const seen = row.onHand;
    if (seen <= 0) return false;
    await pause();
    row.onHand = seen - 1;
    return true;
  };

  const results = await Promise.all(Array.from({ length: buyers }, buy));
  return { sold: results.filter(Boolean).length, stock: row.onHand };
}

/** Calls the accounting software in the middle of the order and only writes a line in the log when it fails. */
export async function sendInvoiceOnce(callShop: () => Promise<number>): Promise<{ invoices: number }> {
  const status = await callShop();
  return { invoices: status < 300 ? 1 : 0 };
}

/** Lowers the stock every time a webhook knocks. */
export function receiveWebhook(onHand: number, deliveries: number): { stock: number } {
  let stock = onHand;
  for (let i = 0; i < deliveries; i++) stock -= 1;
  return { stock };
}

/** Publishes whatever price arrives. */
export const publishPrice = (price: number): { finalPrice: number } => ({ finalPrice: withVat(price) });

/** Writes an absolute number without asking how old it is. */
export const applyCount = (counted: number): { stock: number } => ({ stock: counted });
