-- Store check out and return: who has taken what, and what came back.
-- Run once in the SQL editor, after 0046 and BEFORE deploying the matching portal. Safe to run more than once.
-- The portal that is live before the deploy keeps working.
--
-- Like the rest of the store these belong to no company. No direct writes: only through the two functions below.

create table if not exists store_checkouts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references store_items (id) on delete set null,   -- null once the item is deleted
  item_name text not null,                                      -- keeps the history readable after that
  taken_by text not null check (btrim(taken_by) <> ''),
  site text not null default '',
  qty numeric(12, 2) not null check (qty > 0),
  returned_qty numeric(12, 2) not null default 0 check (returned_qty >= 0 and returned_qty <= qty),
  date_out date not null,
  created_at timestamptz not null default now()
);
create index if not exists store_checkouts_item_idx on store_checkouts (item_id);
create index if not exists store_checkouts_created_idx on store_checkouts (created_at desc);

create table if not exists store_returns (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null references store_checkouts (id) on delete cascade,
  qty numeric(12, 2) not null check (qty > 0),
  note text not null default '',
  returned_on date not null,
  created_at timestamptz not null default now()
);
create index if not exists store_returns_checkout_idx on store_returns (checkout_id);

alter table store_checkouts enable row level security;
alter table store_returns enable row level security;
drop policy if exists store_checkouts_read on store_checkouts;
drop policy if exists store_returns_read on store_returns;
create policy store_checkouts_read on store_checkouts for select to authenticated using (store_is_staff(false));
create policy store_returns_read on store_returns for select to authenticated using (store_is_staff(false));

-- ---------------------------------------------------------------- check out
create or replace function store_checkout(p_item uuid, p_taken_by text, p_qty numeric, p_site text, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_item store_items;
  v_qty numeric := round(p_qty, 2);
  v_who text := btrim(coalesce(p_taken_by, ''));
  v_site text := btrim(coalesce(p_site, ''));
  v_free numeric;
  v_id uuid;
begin
  if not store_is_staff(true) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  perform require_company();   -- the audit entry is written to the selected company's log
  if v_who = '' then raise exception 'Enter the name of the person taking it.'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be more than 0.'; end if;
  if p_date is null then raise exception 'Enter the date.'; end if;

  -- the lock makes a second person taking from the same item wait, then see this one
  select * into v_item from store_items where id = p_item for update;
  if not found then raise exception 'That item no longer exists.'; end if;
  select v_item.qty - coalesce(sum(qty - returned_qty), 0) into v_free from store_checkouts where item_id = p_item;
  if v_qty > v_free then raise exception 'Only % available.', trim_scale(greatest(v_free, 0)); end if;

  insert into store_checkouts (item_id, item_name, taken_by, site, qty, date_out)
  values (p_item, v_item.item, v_who, v_site, v_qty, p_date)
  returning id into v_id;

  perform log_audit('store.checked_out', 'store', p_item::text, v_item.item, null,
    jsonb_build_object('taken_by', v_who, 'qty', v_qty, 'site', v_site, 'date', p_date));
  return v_id;
end $$;

-- ---------------------------------------------------------------- return, all or part
create or replace function store_return(p_checkout uuid, p_qty numeric, p_note text, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_out store_checkouts;
  v_qty numeric := round(p_qty, 2);
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not store_is_staff(true) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  perform require_company();
  if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be more than 0.'; end if;
  if p_date is null then raise exception 'Enter the date.'; end if;

  select * into v_out from store_checkouts where id = p_checkout for update;
  if not found then raise exception 'That checkout no longer exists.'; end if;
  if v_qty > v_out.qty - v_out.returned_qty then
    raise exception 'Only % still out.', trim_scale(v_out.qty - v_out.returned_qty);
  end if;

  update store_checkouts set returned_qty = returned_qty + v_qty where id = p_checkout;
  insert into store_returns (checkout_id, qty, note, returned_on) values (p_checkout, v_qty, v_note, p_date);

  perform log_audit('store.returned', 'store', v_out.item_id::text, v_out.item_name, null,
    jsonb_build_object('taken_by', v_out.taken_by, 'qty', v_qty, 'note', v_note, 'date', p_date));
end $$;

-- ---------------------------------------------------------------- an item that is out is protected
create or replace function store_item_out_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_out numeric;
begin
  select coalesce(sum(qty - returned_qty), 0) into v_out from store_checkouts where item_id = old.id;
  if tg_op = 'DELETE' then
    if v_out > 0 then raise exception '"%" cannot be deleted: % still out.', old.item, trim_scale(v_out); end if;
    update store_checkouts set item_name = old.item where item_id = old.id;
    return old;
  end if;
  if new.qty < v_out then
    raise exception '"%": quantity cannot be less than the % still out.', new.item, trim_scale(v_out);
  end if;
  return new;
end $$;

drop trigger if exists store_items_out_delete on store_items;
create trigger store_items_out_delete before delete on store_items
  for each row execute function store_item_out_guard();
drop trigger if exists store_items_out_qty on store_items;
create trigger store_items_out_qty before update of qty on store_items
  for each row when (new.qty is distinct from old.qty) execute function store_item_out_guard();

revoke all on function store_checkout(uuid, text, numeric, text, date) from public, anon;
revoke all on function store_return(uuid, numeric, text, date) from public, anon;
revoke all on function store_item_out_guard() from public, anon, authenticated;
grant execute on function store_checkout(uuid, text, numeric, text, date) to authenticated;
grant execute on function store_return(uuid, numeric, text, date) to authenticated;
