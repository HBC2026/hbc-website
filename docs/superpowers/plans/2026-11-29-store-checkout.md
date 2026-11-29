# Store Check Out and Return Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A storekeeper records who has taken what from the store, and what came back, in as few steps as possible.

**Architecture:** Migration `0047` adds `store_checkouts` and `store_returns`, written only through two database functions, plus triggers on `store_items` that protect items that are out. The Store page loads checkouts in their own query, so a check out or return never reloads (and never disturbs) the sheet.

**Tech Stack:** Next.js 16, React 19, TypeScript, Supabase (Postgres + RLS), PGlite for database tests.

**Spec:** `docs/superpowers/specs/2026-11-29-store-checkout-design.md`

## Global Constraints

- Quantity starts at 1 on check out; site is optional. On return, quantity starts at all that is still out; note is optional.
- No approvals, signatures, QR codes, barcodes, due dates or worker logins.
- Recording: `store:write` (administrator, payroll, attendance). Reading: `store_is_staff(false)`.
- The store belongs to no company (`0044`): no `company_id` on new tables.
- All writes go through `security definer` functions; `revoke all ... from public, anon`.
- `0047` is safe to run more than once, and the portal live before the deploy keeps working.
- An item's `qty` stays the total owned. The `status` column stays manual.
- Run commands from `portal/`. Work on a new branch `store-checkout`. Do not push, and do not run SQL against the live database.
- The local dev server may point at the live database: do not create test records through it.

## Review Focus

1. An older open sheet removes an item that has since been checked out: Save is refused naming the item, the row comes back, other unsaved edits stay (Tasks 1, 2).
2. Two people, or a double tap, take the last one: the second is refused (Tasks 1, 2).
3. The quantity was edited on screen but not saved: availability follows the saved quantity (Task 2).
4. Names with apostrophes, Arabic text or surrounding spaces are stored intact and trimmed (Task 1).
5. `0047` has not been run yet: the sheet still loads and works; only the checkout parts show an error (Task 2).

---

### Task 1: Database

**Files:**
- Create: `portal/supabase/migrations/0047_store_checkouts.sql`
- Create: `portal/supabase/tests/store_checkout.mjs`

**Interfaces:**
- Consumes: `store_items(id, item, qty)`, `store_is_staff(boolean)`, `require_company()`, `log_audit(text, text, text, text, jsonb, jsonb)`, `store_save_all(...)` (unchanged).
- Produces:
  - `store_checkouts(id uuid, item_id uuid null references store_items on delete set null, item_name text, taken_by text, site text, qty numeric(12,2) > 0, returned_qty numeric(12,2) between 0 and qty, date_out date, created_at timestamptz)`
  - `store_returns(id uuid, checkout_id uuid references store_checkouts on delete cascade, qty numeric(12,2) > 0, note text, returned_on date, created_at timestamptz)`
  - `store_checkout(p_item uuid, p_taken_by text, p_qty numeric, p_site text, p_date date) returns uuid`
  - `store_return(p_checkout uuid, p_qty numeric, p_note text, p_date date) returns void`

**Behaviour:**
- Both functions require `store_is_staff(true)` (`'Not permitted'`, errcode `42501`), call `require_company()`, trim text, round quantity to 2 places before checking it, and lock the row they check (`for update`: the item for check out, the checkout for return).
- Error messages: `Enter the name of the person taking it.` / `Quantity must be more than 0.` / `Enter the date.` / `That item no longer exists.` / `Only <n> available.` / `That checkout no longer exists.` / `Only <n> still out.`
- Every `<n>` in a message is printed with `trim_scale` (`3`, not `3.00`).
- Audit actions: `store.checked_out`, `store.returned`.
- Trigger before delete on `store_items`: if any is out, raise `"<item>" cannot be deleted: <n> still out.`; otherwise copy the item's latest name into `item_name` of its checkouts.
- Trigger before update on `store_items`, when `qty` changes: if new `qty` is below what is out, raise `"<item>": quantity cannot be less than the <n> still out.`
- RLS on both tables with a select policy only (`store_is_staff(false)`). Use `if not exists` / `drop ... if exists` / `create or replace` throughout.

- [ ] **Step 1: Create the branch**

Run: `git switch -c store-checkout`

- [ ] **Step 2: Write the failing test**

Copy the harness of `supabase/tests/store_shared.mjs` (PGlite, stubs, `ok`, `q`, `fails`, `as`, `save`, `add`, `SIG`, the `skip` list). Apply the migrations in order, inserting user `U1` before `0007` as that file does, and run `0047` twice. `U1` is administrator, `U3` viewer, `U4` member of nothing. Add:

```js
const msg = async (sql) => { try { await db.exec(sql); return ''; } catch (e) { return e.message; } };
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const out = (item, who, qty, site = '') => `select store_checkout('${item}', ${lit(who)}, ${qty}, ${lit(site)}, '2026-11-29') id`;
const back = (id, qty, note = '') => `select store_return('${id}', ${qty}, ${lit(note)}, '2026-11-30')`;
const sheet = () => q(`select id, item, qty from store_items order by sort_order`);

await as(U1, HBC);
const G = (await q(add({ item: 'Grinder', qty: 3 })))[0].id;
const C1 = (await q(out(G, "  Sean O'Neil  ", 2, ' Site A ')))[0].id;
const c = async (id) => (await q(`select * from store_checkouts where id = '${id}'`))[0];
ok((await c(C1)).taken_by === "Sean O'Neil" && (await c(C1)).site === 'Site A' && (await c(C1)).item_name === 'Grinder', 'a check out stores the trimmed name, site and item name');
ok((await msg(out(G, 'بلال', 2))).includes('Only 1 available.'), 'cannot take more than is available');
const C2 = (await q(out(G, 'بلال', 1)))[0].id;
ok((await c(C2)).taken_by === 'بلال', 'an Arabic name is stored intact');
ok((await msg(out(G, 'late', 1))).includes('Only 0 available.'), 'the last one cannot be taken twice');
ok((await msg(out(G, '   ', 1))).includes('Enter the name'), 'a name is required');
for (const bad of [0, -1, 0.001, 'null']) ok((await msg(out(G, 'x', bad))).includes('more than 0'), `quantity ${bad} is refused`);

ok((await msg(save((await sheet()).filter((r) => r.id !== G), [G]))).includes('"Grinder" cannot be deleted: 3 still out.'), 'an item that is out cannot be deleted');
ok((await msg(save((await sheet()).map((r) => (r.id === G ? { ...r, qty: 2 } : r))))).includes('quantity cannot be less than the 3 still out'), 'quantity cannot go below what is out');
ok(!(await fails(save(await sheet()))), 'saving the sheet unchanged still works while items are out');
ok(Number((await q(`select qty from store_items where id = '${G}'`))[0].qty) === 3, 'a refused save changes nothing');

await db.exec(back(C1, 1, ' handle cracked '));
ok(Number((await c(C1)).returned_qty) === 1, 'part of a checkout can be returned');
ok((await q(`select note from store_returns where checkout_id = '${C1}'`))[0].note === 'handle cracked', 'the return keeps its note');
ok((await msg(back(C1, 2))).includes('Only 1 still out.'), 'cannot return more than is out');
await db.exec(back(C1, 1));
ok((await msg(back(C1, 1))).includes('Only 0 still out.'), 'a returned checkout cannot be returned again');
await db.exec(back(C2, 1));

await as(U3, HBC);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 2, 'a viewer reads checkouts');
ok(await fails(out(G, 'v', 1)), 'a viewer cannot check out');
ok(await fails(back(C2, 1)), 'a viewer cannot return');
await as(U4, HBC);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 0, 'someone in no company reads no checkouts');
ok(await fails(out(G, 'n', 1)), 'someone in no company cannot check out');

await as(U1, HBC);
await db.exec(`delete from store_checkouts`);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 2, 'no direct deletes from the table');
await db.exec(save((await sheet()).map((r) => (r.id === G ? { ...r, item: 'Big grinder' } : r))));
await db.exec(save((await sheet()).filter((r) => r.id !== G), [G]));
const kept = await q(`select item_id, item_name from store_checkouts`);
ok(kept.length === 2 && kept.every((r) => r.item_id === null && r.item_name === 'Big grinder'), 'deleting a returned item keeps its history under its latest name');
```

End with the same `All passed` / exit code lines.

- [ ] **Step 3: Run it to make sure it fails**

Run: `npm i --no-save @electric-sql/pglite; node supabase/tests/store_checkout.mjs`
Expected: error that `store_checkout` does not exist.

- [ ] **Step 4: Write `0047_store_checkouts.sql`** to the Interfaces and Behaviour above, with a header comment saying: run once in the SQL editor, after 0046 and before deploying.

- [ ] **Step 5: Run the store tests**

Run: `node supabase/tests/store_checkout.mjs; node supabase/tests/store_shared.mjs`
Expected: both end with `All passed`.

- [ ] **Step 6: Commit**

```bash
git add ../docs/superpowers supabase/migrations/0047_store_checkouts.sql supabase/tests/store_checkout.mjs
git commit -m "Portal: database for store check out and return"
```

---

### Task 2: Store page

**Files:**
- Create: `portal/src/lib/storeCheckout.ts`
- Create: `portal/src/components/StoreCheckout.tsx`
- Create: `portal/tests/store-checkout.test.mjs`
- Modify: `portal/src/app/adminconsole/(app)/store/page.tsx`
- Modify: `portal/src/app/store.css`
- Modify: `portal/README.md` (Store Inventory section)

**Interfaces:**
- Consumes: the tables and functions from Task 1.
- Produces, in `storeCheckout.ts` (no imports, so Node can run it):
  - `interface StoreReturn { id: string; qty: number; note: string; returned_on: string; created_at: string }`
  - `interface Checkout { id: string; item_id: string | null; item_name: string; taken_by: string; site: string; qty: number; returned_qty: number; date_out: string; store_returns: StoreReturn[] }`
  - `stillOut(c: Checkout): number`
  - `outByItem(list: Checkout[]): Map<string, number>`
  - `available(savedQty: number, out: number): number` (never below 0)
- Produces, in `StoreCheckout.tsx`:
  - `CheckoutModal({ itemId, itemName, available, onDone, onClose })`
  - `ReturnModal({ checkout, onDone, onClose })`
  - `OutNow({ list, names, canWrite, onReturn })`, `ReturnHistory({ list, names })` where `names: Map<string, string>` is item id to current name

- [ ] **Step 1: Write the failing test** `portal/tests/store-checkout.test.mjs`

```js
import assert from 'node:assert/strict';
import { available, outByItem, stillOut } from '../src/lib/storeCheckout.ts';

const c = (item_id, qty, returned_qty) => ({ item_id, qty, returned_qty });
assert.equal(stillOut(c('a', '2.50', '1.00')), 1.5);                       // numerics may arrive as strings
assert.deepEqual([...outByItem([c('a', 2, 0), c('a', 1, 1), c('a', 0.1, 0), c('a', 0.2, 0), c(null, 1, 1)])], [['a', 2.3]]);
assert.equal(available(3, 2), 1);
assert.equal(available(0.3, 0.1), 0.2);
assert.equal(available(1, 2), 0);
console.log('All passed');
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `node --experimental-strip-types tests/store-checkout.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Write `storeCheckout.ts`**, rounding sums and differences to 2 places. Run the test again; expected `All passed`.

- [ ] **Step 4: Write `StoreCheckout.tsx`**

- `CheckoutModal`, title `Check out · <item>`: fields `Taken by` (autofocus), `Quantity` (starts `1`, `inputMode="decimal"`, shows `<n> available`), `Site (optional)`. Enter submits. Calls `store_checkout` with `today()`.
- `ReturnModal`, title `Return · <item>`: shows who has it; `Quantity` (starts at `stillOut`), `Note (optional)`. Calls `store_return` with `today()`.
- Both disable their buttons while saving (no double submit), toast the database error message and stay open, and on success toast, then call `onDone`. On an error also call `onDone` without closing, so stale counts refresh: give `onDone` the signature `(saved: boolean) => void`.
- `OutNow`: panel `Out now`, columns Item, Taken by, Qty, Site, Since, and a `Return` button when `canWrite`. Hidden when nothing is out.
- `ReturnHistory`: panel `Recent returns`, newest 20 by `created_at`: Item, Taken by, Qty, Taken, Returned, Note. Hidden when empty.
- Every `<td>` has a `data-label` (`""` for the button cell) for the phone card layout.

- [ ] **Step 5: Wire up `store/page.tsx`**

- A second `useQuery` for checkouts, separate from the sheet's: all open and returned rows via `fetchAll` on `store_checkouts` selecting `*, store_returns(*)`, ordered by `created_at` descending then `id`. Show its error in its own `ErrorBox`; the sheet must not depend on it.
- `Row` gains `savedQty: number`: set when loading, in `added()`, and unaffected by editing `qty`.
- New column `Out` after `Qty`: `HEADS` gets `['Out', false]`; `DEFAULT_WIDTHS = [9, 11, 8, 6, 5, 7.5, 6, 8, 4, 7, 6.5, 7, 11, 4]`; `WIDTH_KEY = 'hbc-store-col-widths-v5'`; empty-row `colSpan={14}`.
- The cell shows `<n> out` when any is out, and a `Check out` button when `canWrite`, the row has an `id`, checkouts loaded without error, and `available(savedQty, out) > 0`. `data-label="Out"`.
- `removeRow`: if the item has any out, toast `"<item>" cannot be deleted: <n> still out.` and keep the row.
- `startSave`: refuse a row whose `qty` is below what is out: `Row <n>: quantity cannot be less than the <m> still out`.
- If `save` fails: reload checkouts, and put back (at the end of the sheet, from a ref holding removed rows) any removed row that is now out, dropping its id from `removed`. Do not reload the sheet.
- After a successful save, a check out or a return: reload checkouts only (after save the existing sheet `reload()` stays).
- Render `OutNow` above the sheet panel and `ReturnHistory` below `Recent checks`.
- `PageHead` sub: `One store for all companies. Add item, check out and return save at once; table edits need a signed Save`.

- [ ] **Step 6: Style** in `store.css`: the `Out` cell lays its count and button on one line that wraps (`flex-wrap`), compact button like `.store-att .btn.sm` on desktop. Under 800px the button and modal inputs are at least 44px high with 16px input text.

- [ ] **Step 7: README**: under Store Inventory, say to run `0047_store_checkouts.sql` once **before** deploying, describe check out / return in two sentences, and list `node supabase/tests/store_checkout.mjs` and `node --experimental-strip-types tests/store-checkout.test.mjs`.

- [ ] **Step 8: Verify**

Run: `npm run typecheck; npm run build`
Expected: both succeed.
Then run the two store database tests and the unit test again; expected `All passed`.

Check on screen at desktop and 375px wide, with Supabase requests stubbed or against a non-live project only. Cover Review Focus 1, 2, 3 and 5. If no safe way to sign in exists, report these screen checks as not done; do not use the live data.

- [ ] **Step 9: Commit**

```bash
git add src tests/store-checkout.test.mjs README.md
git commit -m "Portal: check out and return on the Store page"
```
