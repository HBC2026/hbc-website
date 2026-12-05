-- Adds "Office" to the store item statuses.
-- Run once in the SQL editor, BEFORE deploying the matching portal. Safe to run more than once.

alter table store_items drop constraint if exists store_items_status_check;
alter table store_items add constraint store_items_status_check
  check (status in ('In store', 'Office', 'Checked out', 'Under repair', 'Missing', 'Disposed'));
