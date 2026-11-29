-- Delete a quotation with its revisions and line items (cascade). The audit log keeps a record of what was removed.
create or replace function delete_quotation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_co uuid := require_company(); q quotations;
begin
  if not has_role('administrator', 'quotations') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  select * into q from quotations where id = p_id and company_id = v_co for update;
  if not found then raise exception 'Quotation not found'; end if;
  delete from quotations where id = p_id;
  perform log_audit('quotation.deleted', 'quotation', p_id::text, q.number,
    jsonb_build_object('client', q.client, 'project', q.project, 'status', q.status,
      'revision', q.current_revision, 'grand_total', q.amount), null);
end $$;

revoke all on function delete_quotation(uuid) from public, anon;
grant execute on function delete_quotation(uuid) to authenticated;
