-- SAZY backend v1: helpers, immutable tables, row level security, grants.
-- Rule: the app can READ tables (filtered by RLS) but WRITES only through functions in 0003.

-- ---------- helpers (live in schema "app", not exposed as API) ----------
create or replace function app.my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profiles where user_id = auth.uid() and status = 'active' $$;

create or replace function app.my_branch() returns uuid
language sql stable security definer set search_path = public as
$$ select branch_id from profiles where user_id = auth.uid() and status = 'active' $$;

-- looks up a shift's branch without triggering row level security (avoids policy recursion)
create or replace function app.shift_branch(p_shift uuid) returns uuid
language sql stable security definer set search_path = public as
$$ select branch_id from shifts where id = p_shift $$;

grant usage on schema app to authenticated;
grant execute on function app.my_role(), app.my_branch(), app.shift_branch(uuid) to authenticated;

-- ---------- records that can never be edited or erased ----------
create or replace function app.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'Table % is append-only: % is not allowed', tg_table_name, tg_op using errcode = '42501';
end $$;

create trigger sales_append_only before update or delete on sales
  for each row execute function app.forbid_change();
create trigger audit_append_only before update or delete on audit_log
  for each row execute function app.forbid_change();
create trigger price_versions_append_only before update or delete on price_versions
  for each row execute function app.forbid_change();

-- payments: only the verification status may change
create or replace function app.payments_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payments cannot be deleted' using errcode = '42501';
  end if;
  if new.sale_id is distinct from old.sale_id or new.method is distinct from old.method
     or new.amount_kobo is distinct from old.amount_kobo or new.reference is distinct from old.reference
     or new.branch_id is distinct from old.branch_id or new.attendant_id is distinct from old.attendant_id then
    raise exception 'Only the payment status can change' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger payments_guard before update or delete on sale_payments
  for each row execute function app.payments_guard();

-- ---------- grants: read only for logged-in users ----------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;

-- ---------- row level security ----------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy read_branches on branches for select to authenticated
  using (app.my_role() in ('owner','it_admin') or id = app.my_branch());

create policy read_profiles on profiles for select to authenticated
  using (user_id = auth.uid()
      or app.my_role() = 'owner'
      or (app.my_role() = 'manager' and branch_id = app.my_branch()));

create policy read_access_requests on access_requests for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));

create policy read_products on products for select to authenticated
  using (app.my_role() is not null);

create policy read_tanks on tanks for select to authenticated
  using (app.my_role() in ('owner','it_admin') or branch_id = app.my_branch());

create policy read_outlet_requests on outlet_requests for select to authenticated
  using (app.my_role() = 'owner'
      or (app.my_role() = 'it_admin' and status in ('approved','registered'))
      or (app.my_role() = 'manager' and branch_id = app.my_branch()));

create policy read_outlets on outlets for select to authenticated
  using (app.my_role() in ('owner','it_admin') or branch_id = app.my_branch());

create policy read_outlet_faults on outlet_faults for select to authenticated
  using (reported_by = auth.uid()
      or (app.my_role() in ('owner','it_admin','manager') and outlet_id in (select id from outlets)));

create policy read_price_versions on price_versions for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() in ('manager','attendant') and branch_id = app.my_branch()));

create policy read_price_requests on price_requests for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));

create policy read_shifts on shifts for select to authenticated
  using (app.my_role() = 'owner'
      or (app.my_role() = 'manager' and branch_id = app.my_branch())
      or (app.my_role() = 'attendant' and id in (select shift_id from shift_assignments where attendant_id = auth.uid())));

create policy read_assignments on shift_assignments for select to authenticated
  using (attendant_id = auth.uid()
      or app.my_role() = 'owner'
      or (app.my_role() = 'manager' and app.shift_branch(shift_id) = app.my_branch()));

create policy read_sales on sales for select to authenticated
  using (app.my_role() = 'owner'
      or (app.my_role() = 'manager' and branch_id = app.my_branch())
      or (app.my_role() = 'attendant' and attendant_id = auth.uid()));

create policy read_payments on sale_payments for select to authenticated
  using (app.my_role() = 'owner'
      or (app.my_role() = 'manager' and branch_id = app.my_branch())
      or (app.my_role() = 'attendant' and attendant_id = auth.uid()));

create policy read_corrections on corrections for select to authenticated
  using (requested_by = auth.uid()
      or (app.my_role() in ('owner','manager') and original_sale_id in (select id from sales)));

create policy read_deliveries on deliveries for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));
create policy read_stock_checks on stock_checks for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));
create policy read_stock_adjustments on stock_adjustments for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));
create policy read_exceptions on exceptions for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));

create policy read_attachments on attachments for select to authenticated
  using (uploaded_by = auth.uid() or app.my_role() = 'owner');

create policy read_devices on devices for select to authenticated
  using (user_id = auth.uid() or app.my_role() in ('owner','it_admin'));

create policy read_notifications on notifications for select to authenticated
  using (user_id = auth.uid());

create policy read_audit on audit_log for select to authenticated
  using (app.my_role() = 'owner'
      or (app.my_role() = 'manager' and branch_id = app.my_branch())
      or (app.my_role() = 'it_admin' and action like 'outlet.%'));
