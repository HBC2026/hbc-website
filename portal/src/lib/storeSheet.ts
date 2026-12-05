// The store sheet's rows and rules, shared by the list, the panel and the table. No imports, so Node can test it.
export const CONDITIONS = ['New', 'Good', 'Fair', 'Needs repair', 'Broken', 'Scrap'];
export const STATUSES = ['In store', 'Office', 'Checked out', 'Under repair', 'Missing', 'Disposed'];

export interface Photo {
  path: string | null;         // saved storage path
  file?: File;                 // new image, uploaded on Save
  preview?: string;            // what the thumbnail shows (signed URL or local object URL)
}
export interface Row {
  key: string; id?: string; item: string; description: string; purchase_date: string; useful_life: string; decommission_date: string; warranty: string; location: string; qty: string; condition: string; status: string;
  photos: Photo[];             // up to MAX_PHOTOS, in order
  savedQty: number;            // quantity in the database: check out works from this, not from an unsaved edit
}

/** Purchase date -> out-of-commission date as "2 y 3 m 5 d". Blank until both dates are filled in. */
export function actualLife(from: string, to: string): string {
  if (!from || !to || to < from) return '—';
  const [y1, m1, d1] = from.split('-').map(Number), [y2, m2, d2] = to.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  let days = d2 - d1;
  if (days < 0) { months -= 1; days += new Date(Date.UTC(y2, m2 - 1, 0)).getUTCDate(); }
  const y = Math.floor(months / 12), m = months % 12;
  const out = [y && `${y} y`, m && `${m} m`, days && `${days} d`].filter(Boolean).join(' ');
  return out || '0 d';
}

const TEXT = ['item', 'description', 'purchase_date', 'useful_life', 'decommission_date', 'warranty', 'location', 'condition', 'status'] as const;

/** Does this row still have something the signed Save would write? `saved` is the row as it was loaded. */
export function isChanged(row: Row, saved: Row | undefined): boolean {
  if (!saved) return true;
  return TEXT.some((k) => row[k] !== saved[k])
    || Number(row.qty) !== row.savedQty        // not compared with `saved`: "used up" moves the database quantity
    || row.photos.length !== saved.photos.length
    || row.photos.some((p, n) => !!p.file || p.path !== saved.photos[n].path);
}

export function matches(row: Row, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || `${row.item} ${row.description} ${row.location} ${row.status}`.toLowerCase().includes(q);
}

/** The first thing that stops the sheet being saved, and which row it is on. */
export function firstProblem(rows: Row[], outs: Map<string, number>): { key: string; message: string } | null {
  const first = (bad: (r: Row) => boolean, message: (r: Row, n: number) => string) => {
    const n = rows.findIndex(bad);
    return n < 0 ? null : { key: rows[n].key, message: message(rows[n], n) };
  };
  const named = (r: Row, text: string) => `“${r.item}”: ${text}`;
  return first((r) => !r.item.trim(), (_, n) => `Row ${n + 1} has no item name`)
    ?? first((r) => r.useful_life.trim() !== '' && !(Number(r.useful_life) >= 0), (r) => named(r, 'useful life must be a number of years, 0 or more'))
    ?? first((r) => !!r.purchase_date && !!r.decommission_date && r.decommission_date < r.purchase_date, (r) => named(r, 'out-of-commission date is before the purchase date'))
    ?? first((r) => r.qty.trim() === '' || !(Number(r.qty) >= 0), (r) => named(r, 'quantity must be a number, 0 or more'))
    ?? first((r) => !!r.id && Number(r.qty) < (outs.get(r.id) ?? 0), (r) => named(r, `quantity cannot be less than the ${outs.get(r.id!)} still out`));
}

/** The rows a condition tab shows. A search looks through every condition, whichever tab is open. */
export const inTab = (rows: Row[], query: string, tab: string): Row[] =>
  query.trim() ? rows.filter((r) => matches(r, query)) : rows.filter((r) => tab === 'All' || r.condition === tab);
