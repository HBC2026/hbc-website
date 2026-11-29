// Sums for store check out and return. No imports, so `node --experimental-strip-types` can test it.
export interface StoreReturn { id: string; qty: number; note: string; returned_on: string; created_at: string; condition: string | null }
/** Consumed on site: it never comes back, and the item's total goes down. */
export const USED_UP = 'Used up';
export interface Checkout {
  id: string; item_id: string | null; item_name: string; taken_by: string; site: string;
  qty: number; returned_qty: number; date_out: string; store_returns: StoreReturn[];
}

/** Quantities have two decimal places; this keeps 0.1 + 0.2 equal to 0.3. */
const two = (n: number) => Math.round(n * 100) / 100;

export const stillOut = (c: Checkout): number => two(Number(c.qty) - Number(c.returned_qty));

export function outByItem(list: Checkout[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of list) {
    const n = stillOut(c);
    if (c.item_id && n > 0) out.set(c.item_id, two((out.get(c.item_id) ?? 0) + n));
  }
  return out;
}

export const available = (savedQty: number, out: number): number => Math.max(0, two(savedQty - out));

/** Names the item: the sheet shows no row numbers, and a search or a phone layout moves rows around. */
export const shortMessage = (item: string, out: number): string => `“${item}”: quantity cannot be less than the ${out} still out`;
