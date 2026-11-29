# Store check out and return

## Intent
A storekeeper records who has taken what from the store, with as few steps as possible.

## Goals
- Check out: tap on an item, enter the name of the person taking it, save. Quantity starts at 1; site is optional.
- Return: tap on an open checkout, confirm. Quantity starts at all that is still out; a note is optional.
- Part of a quantity can go to different people, and part of a checkout can be returned.
- History of who had what is kept.

## Non-goals and anti-goals
- No approvals, signatures, QR codes, barcodes, due dates or worker logins.
- A failure would be: extra steps, or an older open sheet overwriting checkouts.

## Approaches
1. **Checkout log with buttons** (chosen): split quantities and history; needs a new table.
2. "Taken by" column on the sheet: smallest, but one name per item, no history, needs a signed Save.
3. QR code on each item: quickest to find an item, but needs printed labels and all of 1. Can be added later.

## Design
- Same Store Inventory page. Each saved item shows how many are out and a **Check out** button. An **Out now** list shows item, person, quantity, site, date and **Return**. Returned entries are listed under recent history. Must be comfortable on a phone.
- Checkouts and returns save at once, without the signed Save, and do not disturb unsaved edits on the sheet.
- Recording: `store:write` roles (administrator, payroll, attendance). Reading: the same roles as the store today.
- An item's quantity stays the total owned. Available = quantity minus what is out. The Status column stays manual.

## Rules (my proposals)
- Cannot check out more than is available, or return more than is out.
- An item that is out cannot be deleted, and its quantity cannot be set below what is out. Save says which item and why.
- Deleting an item that is fully returned keeps its history, by item name.
- Dates are filled in automatically with today.
- Every check out and return goes in the audit log.

## Added after first use
- A return asks for the condition: the sheet's conditions, or **Used up, not coming back**. It is recorded on the return; the item's own condition is not changed.
- Used up closes that quantity and lowers the item's total. Saving an older open sheet does not put it back; a quantity typed on the sheet is still saved.
- Migration `0048`.

## Constraints
- New migration `0047`, run by hand in Supabase before deploying. The portal live before the deploy keeps working.
- The store belongs to no company (`0044`).
- All writes go through database functions, as for the rest of the store.

## Left to the builder
Table and function names, layout details, and tests (in the style of `portal/supabase/tests/store_shared.mjs`).
