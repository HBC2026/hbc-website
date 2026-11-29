# Store List With Details Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On screens wider than 800px, show the store as a list of items with a details panel, with today's table one button away.

**Architecture:** `store/page.tsx` keeps all state (rows, unsaved edits, save). It renders either the new list and panel or the existing table over that same state, so switching view or width loses nothing. Shared types and rules move to a pure file that Node can test.

**Tech Stack:** Next.js 16, React 19, TypeScript, plain CSS in `store.css`.

**Spec:** `docs/superpowers/specs/2026-11-29-store-list-panel-design.md` (also keeps the rules of `2026-11-29-store-checkout-design.md`)

## Global Constraints

- No database or permission changes, no new fields, no new dependencies.
- 800px and narrower: the photo cards stay exactly as they are.
- Changes are unsaved until the signed `Save checked sheet`; Add item, Check out and Return still save at once.
- Viewers (`canWrite` false) see list and panel read only.
- The page uses the full width and never scrolls sideways.
- Run commands from `portal/`. The local app uses the live database: never save, add, check out or delete while checking.

## Review Focus

1. Edits on several items, then switching item or view, are all kept and saved by one sign-off (Task 2).
2. Save fails a check on an item that is not selected, or hidden by search: that item is opened and named (Tasks 1, 2).
3. Many items share a name: selecting and editing affects only the chosen one (Task 1).
4. The window is narrowed below 800px with unsaved edits: the cards show them (Task 2).
5. The selected item is deleted: the panel closes; an item that is out cannot be deleted (Task 2).

---

### Task 0: Commit the tested condition changes

- [ ] Run `npm run typecheck; node supabase/tests/store_checkout.mjs` (expected: passes), then commit the changed files and `supabase/migrations/0048_store_return_condition.sql` as `Portal: condition and used up on return`. Leave the two new `2026-11-29-store-list-panel*` documents out of that commit.

---

### Task 1: Shared sheet rules

**Files:**
- Create: `portal/src/lib/storeSheet.ts`
- Create: `portal/tests/store-sheet.test.mjs`
- Modify: `portal/src/app/adminconsole/(app)/store/page.tsx`

**Interfaces:**
- Produces (no runtime imports in the file):
  - `interface Photo`, `interface Row` (moved unchanged from `page.tsx`), and `CONDITIONS`, `STATUSES`, `actualLife` (moved)
  - `isChanged(row: Row, saved: Row | undefined): boolean` — true when `saved` is undefined, when any text field differs, when `Number(row.qty) !== row.savedQty`, or when the photos differ (count, path, or a new `file`)
  - `matches(row: Row, query: string): boolean` — today's search: item, description, location, status; case-insensitive, trimmed
  - `firstProblem(rows: Row[], outs: Map<string, number>): { key: string; message: string } | null` — the checks now in `startSave`, in the same order

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { firstProblem, isChanged, matches } from '../src/lib/storeSheet.ts';

const row = (key, patch = {}) => ({ key, id: key, item: 'Conduit 3/4', description: '', purchase_date: '', useful_life: '', decommission_date: '', warranty: '', location: 'Store Room', qty: '1.00', condition: 'Good', status: 'In store', savedQty: 1, photos: [{ path: 'p1' }], ...patch });

assert.equal(isChanged(row('a'), row('a')), false);
assert.equal(isChanged(row('a'), undefined), true);
assert.equal(isChanged(row('a', { location: 'Vehicle' }), row('a')), true);
assert.equal(isChanged(row('a', { qty: '1' }), row('a')), false);                 // same number
assert.equal(isChanged(row('a', { qty: '3', savedQty: 3 }), row('a')), false);    // refreshed after "used up"
assert.equal(isChanged(row('a', { qty: '2' }), row('a')), true);
assert.equal(isChanged(row('a', { photos: [] }), row('a')), true);
assert.equal(isChanged(row('a', { photos: [{ path: null, file: {} }] }), row('a')), true);

assert.equal(matches(row('a'), '  conduit '), true);
assert.equal(matches(row('a'), 'vehicle'), false);

const none = new Map();
assert.equal(firstProblem([row('a'), row('b')], none), null);
// same names: the problem points at the one row that has it
assert.deepEqual(firstProblem([row('a'), row('b', { qty: '' })], none), { key: 'b', message: '“Conduit 3/4”: quantity must be a number, 0 or more' });
assert.deepEqual(firstProblem([row('a', { item: ' ' })], none), { key: 'a', message: 'Row 1 has no item name' });
assert.equal(firstProblem([row('a', { useful_life: 'x' })], none).message, '“Conduit 3/4”: useful life must be a number of years, 0 or more');
assert.equal(firstProblem([row('a', { purchase_date: '2026-02-01', decommission_date: '2026-01-01' })], none).message, '“Conduit 3/4”: out-of-commission date is before the purchase date');
assert.equal(firstProblem([row('a')], new Map([['a', 2]])).message, '“Conduit 3/4”: quantity cannot be less than the 2 still out');
console.log('All passed');
```

- [ ] **Step 2: Run** `node --experimental-strip-types tests/store-sheet.test.mjs` — expected: FAIL, module not found.
- [ ] **Step 3: Write `storeSheet.ts`.** The quantity message must equal `shortMessage` in `storeCheckout.ts`; write it inline so the file has no runtime import.
- [ ] **Step 4: Use it in `page.tsx`:** import the moved names, filter with `matches`, and have `startSave` toast `firstProblem(...).message`.
- [ ] **Step 5: Run** the new test (`All passed`) and `npm run typecheck`.
- [ ] **Step 6: Commit** `Portal: shared store sheet rules`.

---

### Task 2: List and details panel

**Files:**
- Create: `portal/src/components/StoreList.tsx`, `portal/src/components/StoreDetail.tsx`
- Modify: `portal/src/app/adminconsole/(app)/store/page.tsx`, `portal/src/app/store.css`, `portal/README.md`

**Interfaces:**
- Consumes: Task 1's types and functions; `available` from `storeCheckout.ts`.
- Produces:
  - `StoreList({ rows, selectedKey, changed, outs, loansReady, canWrite, onSelect, onCheckout })` — `changed: Set<string>` of row keys; `onSelect(key)`, `onCheckout(key)`
  - `StoreDetail({ row, canWrite, locations, out, onEdit, onPickImages, onRemoveImage, onDelete, onClose })` — `onEdit(patch: Partial<Row>)`, the photo and delete handlers wrap the page's existing `pickImages`, `removeImage`, `removeRow`

**Behaviour:**
- Wide means `matchMedia('(min-width: 801px)')`, kept up to date with its change event. Not wide: render the existing table (the cards). Wide: `view` state `'list' | 'sheet'`, starting at `'list'`.
- Toolbar button `Edit as sheet` / `Back to list` (wide only; hidden for viewers). `Reset columns` shows only with the table.
- Row: 64px photo (`loading="lazy"`, placeholder `No photo`), name over description, location, a pill `<n> in` and, when any, `<n> out`, then `Check out` under today's conditions (same rule as the table's Out cell). The name is a real button for keyboard use; `Check out` does not select the row. Selected row highlighted; changed rows show `Unsaved`.
- Panel (about 360px, 300px below 1000px wide): up to 2 large photos with remove and `＋ Image`; item name, description, quantity, location, condition, status, date of purchase, warranty, useful life, date out of commission, total actual life; `Delete item`; a close button. With nothing selected the list takes the full width.
- The panel stays on screen while the list scrolls (`position: sticky`, its own vertical scroll). `.store-wide .main`, `.content` and `.panel` use `overflow-x: hidden`, which breaks sticky: in list view use `overflow-x: clip` instead.
- Baseline for `changed`: a ref `Map<string, Row>` filled from `data.rows` and by `added()`; compute `isChanged` for each row.
- `startSave`: on a problem, select that row (list view), then toast the message.
- Deleting the selected row clears the selection. Search keeps the current selection open.
- `Recent checks`, `Out now`, `Recent returns`, sign-off and modals are unchanged.

- [ ] **Step 1:** Write `StoreList.tsx` and `StoreDetail.tsx` to the interfaces above.
- [ ] **Step 2:** Wire them into `page.tsx` and style in `store.css` (new class names `store-list`, `store-detail`; do not change existing phone rules).
- [ ] **Step 3:** README, Store Inventory: two sentences on the list, the panel and `Edit as sheet`.
- [ ] **Step 4: Verify.** `npm run typecheck; npm run build; node --experimental-strip-types tests/store-sheet.test.mjs; node --experimental-strip-types tests/store-checkout.test.mjs` — all pass.
- [ ] **Step 5: Screen check** on the running app (`http://localhost:3100/adminconsole/store`, the user signs in): desktop, about 900px and 375px wide; Review Focus 1, 2, 4 and 5 without saving or confirming a delete of a saved item (use an unsaved edit, then reload to discard). Report anything not checked.
- [ ] **Step 6: Commit** `Portal: store list with details panel`.
