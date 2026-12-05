-- A "Store Inventory" role: view and edit the store, nothing else in the portal.
--
-- Run once in the SQL editor, after 0049 and before assigning the role. Safe to run more than once.
-- Every other policy lists the roles it allows, so the new role is refused there without further changes.

alter type app_role add value if not exists 'store';

-- role is compared as text, so the new value can be used in the same run that adds it
create or replace function store_is_staff(p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from company_members
    where user_id = auth.uid()
      and role::text = any (case when p_write then array['administrator', 'payroll', 'attendance', 'store']
                                 else array['administrator', 'payroll', 'attendance', 'quotations', 'viewer', 'store'] end))
$$;
