# Store page: list with details panel

## Intent
The Store page looks like an old spreadsheet: every cell is a box, photos are tiny and many columns are empty. Make it a modern list that is easy to scan.

## Goals
- Each row: a larger photo, item name and description, location, how many are in and out, and **Check out**.
- Choosing a row opens its details in a panel on the right: large photos and every field.
- Nothing the page can do today is lost.

## Non-goals and anti-goals
- No database or permission changes. No new fields.
- A failure would be: more steps to check out, or losing unsaved edits when moving between items.

## Approaches
1. Photo cards: easiest to find things by sight, but few items per screen for 223 items.
2. **List with details panel** (chosen): scannable, room for photos, one item edited at a time. The most work.
3. Cleaner table: quickest, but still feels like a spreadsheet.

## Design (my proposals)
- **Editing:** change fields, photos or delete in the panel. Changes are kept as unsaved while you move between items, and one signed **Save checked sheet** saves them all, as today. Edited rows are marked.
- **Edit as sheet:** a button switches to today's table for fast bulk entry. Both views share the same unsaved changes. The signed check covers all items in either view.
- **Search** stays and also matches in both views. **Add item**, **Out now**, **Recent returns** and **Recent checks** stay as they are.
- **Viewers** see the same list and panel, read only.
- **Phones:** the current photo cards stay unchanged. The new list is for screens wider than 800px.

## Constraints
- Keeps the rules of `2026-11-29-store-checkout-design.md`.
- The page uses the full width and never scrolls sideways.

## Left to the builder
Component split, spacing and exact styling, tests.
