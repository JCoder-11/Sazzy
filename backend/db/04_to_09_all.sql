-- SAZY database, steps 04 to 09 in order. Already run on Supabase: keep this in GitHub as a record.


-- ==================== 04_signup ====================
-- SAZY: staff sign-up with manager approval, for Supabase.
-- Paste into Supabase > SQL Editor and run. Needs 01, 02 and 03 first. Safe to run again.
begin;

-- 1. Our own login tables. Supabase owns the "auth" schema, so ours live in "login"
create schema if not exists login;
revoke all on schema login from public, anon, authenticated;

create table if not exists login.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text,
  failed_logins int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists login.refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references login.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists refresh_tokens_user on login.refresh_tokens (user_id);
create table if not exists login.tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references login.users(id) on delete cascade,
  purpose text not null check (purpose = 'reset'),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- 2. Profiles now belong to login.users ("not valid" leaves any old rows alone)
alter table public.profiles drop constraint if exists profiles_user_id_fkey;
alter table public.profiles add constraint profiles_user_id_fkey
  foreign key (user_id) references login.users(id) not valid;

alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check
  check (status in ('pending_approval','active','rejected','disabled','invited'));
alter table public.profiles alter column status set default 'pending_approval';

-- 3. Remove the old invitation functions
drop function if exists public.request_access(text, text, text, uuid);
drop function if exists public.review_access_request(uuid, text);
drop function if exists public.activate_my_profile();
drop function if exists public.register_attendant(text, text, uuid);

-- 4. Sign-up: always an attendant, always pending
create or replace function public.register_attendant(p_full_name text, p_phone text, p_branch_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  select email into v_email from login.users where id = auth.uid();
  if not found then raise exception 'Create a login first'; end if;
  if exists (select 1 from profiles where user_id = auth.uid()) then raise exception 'This account is already registered'; end if;
  if length(trim(coalesce(p_full_name,''))) < 3 then raise exception 'Enter your full name'; end if;
  if not exists (select 1 from branches where id = p_branch_id and status = 'active') then raise exception 'Unknown branch'; end if;
  insert into profiles(user_id, full_name, email, phone, role, branch_id, status)
  values (auth.uid(), trim(p_full_name), v_email, nullif(trim(p_phone),''), 'attendant', p_branch_id, 'pending_approval');
  perform app.audit('user.register', 'profiles', auth.uid()::text, p_branch_id);
  return jsonb_build_object('user_id', auth.uid(), 'status', 'pending_approval');
end $$;

-- 5. Branch manager (own branch) or owner approves or rejects
create or replace function public.review_attendant(p_user_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype; v_new text;
begin
  if coalesce(app.my_role(),'') not in ('owner','manager') then raise exception 'Not allowed'; end if;
  if coalesce(p_decision,'') not in ('approve','reject') then raise exception 'Decision must be approve or reject'; end if;
  select * into t from profiles where user_id = p_user_id for update;
  if not found or t.role <> 'attendant' then raise exception 'Registration not found'; end if;
  if app.my_role() = 'manager' and t.branch_id <> app.my_branch() then raise exception 'Not your branch'; end if;
  if not (t.status = 'pending_approval' or (t.status = 'rejected' and p_decision = 'approve')) then
    raise exception 'This registration has already been reviewed';
  end if;
  v_new := case p_decision when 'approve' then 'active' else 'rejected' end;
  update profiles set status = v_new, activated_at = case when v_new = 'active' then now() end where user_id = t.user_id;
  perform app.audit('user.' || p_decision, 'profiles', t.user_id::text, t.branch_id,
                    jsonb_build_object('status', t.status), jsonb_build_object('status', v_new), p_note);
  return jsonb_build_object('user_id', t.user_id, 'status', v_new);
end $$;

-- 6. Owner turns a signed-up person into a manager or IT admin
create or replace function public.appoint_staff(p_user_id uuid, p_role text, p_branch_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype; v_branch uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can appoint managers and IT admins'; end if;
  if coalesce(p_role,'') not in ('manager','it_admin') then raise exception 'Role must be manager or it_admin'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'A reason is required'; end if;
  select * into t from profiles where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if t.role = 'owner' or t.status not in ('pending_approval','active') then raise exception 'This account cannot be appointed'; end if;
  if exists (select 1 from shift_assignments where attendant_id = t.user_id
             and status in ('assigned','opening_submitted','opening_verified')) then
    raise exception 'Close this person''s open outlet assignment first';
  end if;
  if p_role = 'manager' then
    v_branch := p_branch_id;
    if not exists (select 1 from branches where id = v_branch and status = 'active') then raise exception 'Unknown branch'; end if;
  end if;
  update profiles set role = p_role, branch_id = v_branch, status = 'active', activated_at = coalesce(activated_at, now())
   where user_id = t.user_id;
  perform app.audit('user.appoint', 'profiles', t.user_id::text, v_branch,
                    jsonb_build_object('role', t.role, 'branch_id', t.branch_id, 'status', t.status),
                    jsonb_build_object('role', p_role, 'branch_id', v_branch, 'status', 'active'), p_reason);
  return jsonb_build_object('user_id', t.user_id, 'role', p_role, 'branch_id', v_branch, 'status', 'active');
end $$;

-- 7. Security fix: a disabled account could still pass these three role checks
create or replace function public.disable_user(p_user_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype;
begin
  if coalesce(app.my_role(),'') not in ('owner','manager') then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'A reason is required'; end if;
  select * into t from profiles where user_id = p_user_id;
  if not found then raise exception 'User not found'; end if;
  if t.user_id = auth.uid() then raise exception 'You cannot disable your own account'; end if;
  if app.my_role() = 'manager' and not (t.role = 'attendant' and t.branch_id = app.my_branch()) then
    raise exception 'Managers can only disable attendants in their own branch';
  end if;
  update profiles set status = 'disabled' where user_id = t.user_id;
  perform app.audit('user.disable', 'profiles', t.user_id::text, t.branch_id, jsonb_build_object('status', t.status), jsonb_build_object('status','disabled'), p_reason);
  return jsonb_build_object('user_id', t.user_id, 'status', 'disabled');
end $$;

create or replace function public.clear_outlet_fault(p_outlet_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o outlets%rowtype;
begin
  if coalesce(app.my_role(),'') not in ('manager','it_admin') then raise exception 'Not allowed'; end if;
  select * into o from outlets where id = p_outlet_id;
  if not found then raise exception 'Outlet not found'; end if;
  if app.my_role() = 'manager' and o.branch_id <> app.my_branch() then raise exception 'Not your branch'; end if;
  if o.status not in ('faulty','out_of_service') then raise exception 'This outlet is not out of service'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Add a note about the repair'; end if;
  update outlets set status = 'active' where id = o.id;
  update outlet_faults set status = 'cleared', cleared_by = auth.uid(), cleared_at = now() where outlet_id = o.id and status <> 'cleared';
  perform app.audit('outlet.clear_fault', 'outlets', o.id::text, o.branch_id, null, null, p_note);
  return jsonb_build_object('id', o.id, 'status', 'active');
end $$;

create or replace function public.shift_reconciliation(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh shifts%rowtype;
begin
  select * into sh from shifts where id = p_shift_id;
  if not found then raise exception 'Shift not found'; end if;
  if (app.my_role() = 'owner' or (app.my_role() = 'manager' and sh.branch_id = app.my_branch())) is not true then raise exception 'Not allowed'; end if;
  return app.reconcile(p_shift_id) || jsonb_build_object('status', sh.status);
end $$;

-- 8. Who may call them (Supabase gives new functions to "anon" by default, so take that away)
revoke all on function
  public.register_attendant(text, text, uuid),
  public.review_attendant(uuid, text, text),
  public.appoint_staff(uuid, text, uuid, text)
from public, anon, authenticated;
grant execute on function
  public.register_attendant(text, text, uuid),
  public.review_attendant(uuid, text, text),
  public.appoint_staff(uuid, text, uuid, text)
to authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.my_role(), app.my_branch(), app.shift_branch(uuid) to authenticated;

commit;


-- ==================== 05_setup ====================
-- SAZY: branches, products and tanks. Owner only. Needs 01 to 04 first. Safe to run again.
begin;

create or replace function public.add_branch(p_name text, p_address text default null, p_city text default 'Benin City')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can add a branch'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Enter the branch name'; end if;
  if exists (select 1 from branches where lower(name) = lower(trim(p_name))) then raise exception 'A branch with this name already exists'; end if;
  insert into branches(name, address, city)
  values (trim(p_name), nullif(trim(p_address),''), coalesce(nullif(trim(p_city),''), 'Benin City')) returning id into v;
  perform app.audit('branch.add', 'branches', v::text, v, null, jsonb_build_object('name', trim(p_name)));
  return jsonb_build_object('id', v, 'name', trim(p_name), 'status', 'active');
end $$;

-- Leave a value out to keep it as it is. Status is 'active' or 'closed'.
create or replace function public.update_branch(p_branch_id uuid, p_name text default null, p_address text default null,
  p_city text default null, p_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o branches%rowtype; n branches%rowtype;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can change a branch'; end if;
  select * into o from branches where id = p_branch_id for update;
  if not found then raise exception 'Branch not found'; end if;
  if p_status is not null and p_status not in ('active','closed') then raise exception 'Status must be active or closed'; end if;
  if p_name is not null and length(trim(p_name)) < 2 then raise exception 'Enter the branch name'; end if;
  if exists (select 1 from branches where lower(name) = lower(trim(p_name)) and id <> o.id) then raise exception 'A branch with this name already exists'; end if;
  if p_status = 'closed' and exists (select 1 from shifts where branch_id = o.id and status <> 'approved') then
    raise exception 'Finish and approve all shifts in this branch before closing it';
  end if;
  update branches set name = coalesce(trim(p_name), name), address = coalesce(trim(p_address), address),
         city = coalesce(nullif(trim(p_city),''), city), status = coalesce(p_status, status)
   where id = o.id returning * into n;
  perform app.audit('branch.update', 'branches', o.id::text, o.id, to_jsonb(o), to_jsonb(n));
  return jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status);
end $$;

-- Unit is 'litre' or 'kg'
create or replace function public.add_product(p_name text, p_unit text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can add a product'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Enter the product name'; end if;
  if coalesce(p_unit,'') not in ('litre','kg') then raise exception 'Unit must be litre or kg'; end if;
  if exists (select 1 from products where lower(name) = lower(trim(p_name))) then raise exception 'This product already exists'; end if;
  insert into products(name, unit) values (trim(p_name), p_unit) returning id into v;
  perform app.audit('product.add', 'products', v::text, null, null, jsonb_build_object('name', trim(p_name), 'unit', p_unit));
  return jsonb_build_object('id', v, 'name', trim(p_name), 'unit', p_unit);
end $$;

create or replace function public.add_tank(p_branch_id uuid, p_product_id uuid, p_label text,
  p_capacity numeric default null, p_low_stock_limit numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can add a tank'; end if;
  if not exists (select 1 from branches where id = p_branch_id and status = 'active') then raise exception 'Unknown branch'; end if;
  if not exists (select 1 from products where id = p_product_id) then raise exception 'Unknown product'; end if;
  if length(trim(coalesce(p_label,''))) < 2 then raise exception 'Give the tank a label'; end if;
  if p_capacity <= 0 then raise exception 'Capacity must be more than zero'; end if;
  if p_low_stock_limit < 0 or p_low_stock_limit > p_capacity then raise exception 'The low stock limit must be between zero and the capacity'; end if;
  if exists (select 1 from tanks where branch_id = p_branch_id and lower(label) = lower(trim(p_label))) then
    raise exception 'This branch already has a tank with this label';
  end if;
  insert into tanks(branch_id, product_id, label, capacity, low_stock_limit)
  values (p_branch_id, p_product_id, trim(p_label), p_capacity, p_low_stock_limit) returning id into v;
  perform app.audit('tank.add', 'tanks', v::text, p_branch_id, null, jsonb_build_object('label', trim(p_label), 'product_id', p_product_id));
  return jsonb_build_object('id', v, 'label', trim(p_label));
end $$;

revoke all on function
  public.add_branch(text, text, text),
  public.update_branch(uuid, text, text, text, text),
  public.add_product(text, text),
  public.add_tank(uuid, uuid, text, numeric, numeric)
from public, anon, authenticated;
grant execute on function
  public.add_branch(text, text, text),
  public.update_branch(uuid, text, text, text, text),
  public.add_product(text, text),
  public.add_tank(uuid, uuid, text, numeric, numeric)
to authenticated;

commit;


-- ==================== 06_fixes ====================
-- SAZY: fixes for the functions already in Supabase. Needs 01 to 05 first. Safe to run again.
begin;

-- 1. Old way of making managers. Its role check could be skipped, and appoint_staff replaces it
drop function if exists public.provision_manager_profile(uuid, text, uuid);

-- 2. This role check could be skipped too. IT Admin now sees sync status but not sales, as in the proposal
create or replace function public.get_branch_summary(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_date, (now() at time zone 'Africa/Lagos')::date);
begin
  if coalesce(app.my_role(), '') not in ('owner', 'it_admin') then raise exception 'Not allowed'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.name), '[]') from (
      select b.id as branch_id, b.name, b.city,
        (select full_name from profiles m where m.branch_id = b.id and m.role = 'manager' and m.status = 'active' limit 1) as manager,
        case when app.my_role() = 'owner' then
          (select coalesce(sum(s.total_kobo), 0) from sales s join shifts sh on sh.id = s.shift_id
            where s.branch_id = b.id and sh.business_date = d)::bigint end as sales_kobo,
        (select count(*) from shift_assignments a join shifts sh on sh.id = a.shift_id
          where sh.branch_id = b.id and a.status in ('opening_submitted', 'opening_verified')) as active_shifts,
        (select count(*) from sales s join shifts sh on sh.id = s.shift_id
          where s.branch_id = b.id and sh.business_date = d and s.status = 'needs_review') as sales_needing_review,
        (select max(dv.last_seen_at) from devices dv join profiles p on p.user_id = dv.user_id where p.branch_id = b.id) as last_device_contact,
        (select coalesce(sum(dv.reported_queue_count), 0) from devices dv join profiles p on p.user_id = dv.user_id where p.branch_id = b.id) as reported_queue,
        case when exists (select 1 from devices dv join profiles p on p.user_id = dv.user_id
                           where p.branch_id = b.id and dv.reported_queue_count > 0 and dv.last_seen_at < now() - interval '1 hour')
          then 'Sync delayed' else 'Up to date' end as sync_status
      from branches b where b.status = 'active') x);
end $$;

-- 3. A tank always has an opening figure, so its stock can always be calculated
update tanks set opening_stock = 0 where opening_stock is null;
alter table tanks alter column opening_stock set default 0;
alter table tanks alter column opening_stock set not null;

-- 4. The same delivery can no longer be saved twice, for example when the network is slow and the manager taps again
create or replace function public.post_delivery(p_tank_id uuid, p_supplier text, p_delivery_ref text, p_tanker_reg text,
  p_declared_qty numeric, p_measured_qty numeric default null, p_method text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := gen_random_uuid(); v_branch uuid := app.my_branch(); v_capacity numeric; v_before numeric; v_received numeric; v_ver text;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can record a delivery'; end if;
  perform 1 from tanks where id = p_tank_id and branch_id = v_branch for update;
  if not found then raise exception 'Tank not found in your branch'; end if;
  v_capacity := (select capacity from tanks where id = p_tank_id);
  if length(trim(coalesce(p_delivery_ref,''))) < 2 then raise exception 'Enter the delivery reference'; end if;
  if exists (select 1 from deliveries where tank_id = p_tank_id and lower(trim(delivery_ref)) = lower(trim(p_delivery_ref))) then
    raise exception 'This delivery reference is already recorded for this tank';
  end if;
  if p_declared_qty is null or p_declared_qty <= 0 or p_measured_qty < 0 then
    raise exception 'Enter the declared quantity and, if measured, a valid measured quantity';
  end if;
  v_before := app.expected_stock(p_tank_id);
  v_received := coalesce(p_measured_qty, p_declared_qty);
  v_ver := case when p_measured_qty is null then 'document_based' else 'measured' end;
  insert into deliveries(id, branch_id, tank_id, supplier, delivery_ref, tanker_reg, declared_qty, measured_qty, measure_method, verification, posted_by)
  values (v, v_branch, p_tank_id, p_supplier, trim(p_delivery_ref), p_tanker_reg, p_declared_qty, p_measured_qty, p_method, v_ver, auth.uid());
  perform app.audit('delivery.post', 'deliveries', v::text, v_branch, null,
    jsonb_build_object('declared', p_declared_qty, 'measured', p_measured_qty), p_delivery_ref);
  return jsonb_build_object('id', v, 'received', v_received, 'difference', p_declared_qty - v_received, 'verification', v_ver,
    'over_capacity', v_capacity is not null and v_before + v_received > v_capacity);
end $$;

-- 5. Tell the branch manager, inside the app, when someone signs up
create or replace function app.trg_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.notify(array['manager'], new.branch_id, 'staff_signup', jsonb_build_object('id', new.user_id, 'name', new.full_name));
  return new;
end $$;
drop trigger if exists notify_signup on profiles;
create trigger notify_signup after insert on profiles
  for each row when (new.status = 'pending_approval') execute function app.trg_signup();

-- 6. Nobody can call the business functions without logging in
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.my_role(), app.my_branch(), app.shift_branch(uuid) to authenticated;

commit;

-- check: the first should be 0. Look at the second yourself: do you know every email?
select (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as tables_not_protected,
       (select string_agg(role || ': ' || coalesce(email, full_name), ', ') from profiles
         where status = 'active' and role in ('owner','manager','it_admin')) as people_with_power;


-- ==================== 07_refunds ====================
-- SAZY: refunds and wrong-sale corrections. Needs 01 to 06 first. Safe to run again.
-- The original sale is never edited. An approved change adds a new linked row with the difference,
-- so stock, cash and sales totals all pick it up by themselves.
begin;

alter table sales add column if not exists kind text not null default 'sale';
alter table sales add column if not exists corrects_sale_id uuid references sales(id);
create index if not exists sales_corrects on sales (corrects_sale_id);
alter table sales drop constraint if exists sales_quantity_check;
alter table sales drop constraint if exists sales_total_kobo_check;
alter table sales drop constraint if exists sales_kind_check;
alter table sales add constraint sales_kind_check check (
  (kind = 'sale' and quantity > 0 and total_kobo > 0 and corrects_sale_id is null)
  or (kind in ('correction','refund') and corrects_sale_id is not null));

-- office_cash = a refund paid with office money, after the attendant's own cash was already counted
alter table sale_payments drop constraint if exists sale_payments_amount_kobo_check;
alter table sale_payments add constraint sale_payments_amount_kobo_check check (amount_kobo <> 0);
alter table sale_payments drop constraint if exists sale_payments_method_check;
alter table sale_payments add constraint sale_payments_method_check check (method in ('cash','transfer','pos','office_cash'));

alter table corrections add column if not exists new_quantity numeric(14,3);
alter table corrections add column if not exists new_payments jsonb;
alter table corrections add column if not exists refund_kobo bigint;

-- the old versions had fewer inputs
drop function if exists public.request_sale_correction(uuid, text);
drop function if exists public.decide_sale_correction(uuid, text, text, text);

-- The sale, if this person may ask for a change to it: the attendant who sold it, or that branch's manager
create or replace function app.sale_for_request(p_sale uuid) returns sales
language plpgsql security definer set search_path = public as $$
declare s sales%rowtype;
begin
  if coalesce(app.my_role(),'') not in ('attendant','manager') then raise exception 'Only attendants and managers can request this'; end if;
  perform 1 from sales where id = p_sale for update;
  s := (select x from sales x where x.id = p_sale and x.kind = 'sale');
  if s.id is null
     or (app.my_role() = 'attendant' and s.attendant_id <> auth.uid())
     or (app.my_role() = 'manager' and s.branch_id <> app.my_branch()) then
    raise exception 'Sale not found';
  end if;
  if exists (select 1 from corrections c where c.original_sale_id = s.id
              and (c.status = 'requested' or (c.status = 'approved' and c.type = 'refund' and c.reversal_sale_id is null))) then
    raise exception 'This sale already has an open request';
  end if;
  return s;
end $$;

-- 1. Ask for a correction. Give the CORRECT figures, not the difference. Quantity 0 cancels the sale.
--    p_payments is needed only for a split payment or a wrong payment method, for example
--    {"list": [{"method": "transfer", "amount_kobo": 370200, "reference": "T123"}]}
--    Leave both out when only the payment reference is wrong.
create or replace function public.request_sale_correction(p_sale_id uuid, p_reason text,
  p_quantity numeric default null, p_payments jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; v uuid := gen_random_uuid(); v_qty numeric; v_total bigint; v_refunded bigint;
  v_new_qty numeric; v_new_total bigint; v_pay jsonb := p_payments->'list'; v_methods text[];
begin
  s := app.sale_for_request(p_sale_id);
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;

  if p_quantity is not null or p_payments is not null then
    v_qty   := (select sum(quantity)   from sales where (id = s.id or corrects_sale_id = s.id) and kind <> 'refund');
    v_total := (select sum(total_kobo) from sales where (id = s.id or corrects_sale_id = s.id) and kind <> 'refund');
    v_refunded := (select coalesce(-sum(total_kobo), 0) from sales where corrects_sale_id = s.id and kind = 'refund');
    v_new_qty := round(coalesce(p_quantity, v_qty), 3);
    if v_new_qty = 'NaN' or v_new_qty < 0 then raise exception 'Enter the correct quantity'; end if;

    if p_payments is null then
      v_methods := array(select sp.method from sale_payments sp join sales x on x.id = sp.sale_id
                          where (x.id = s.id or x.corrects_sale_id = s.id) and x.kind <> 'refund'
                          group by sp.method having sum(sp.amount_kobo) <> 0);
      v_new_total := round(v_new_qty * s.unit_price_kobo);
      if v_new_total = 0 then v_pay := '[]';
      elsif cardinality(v_methods) = 1 then
        v_pay := jsonb_build_array(jsonb_build_object('method', v_methods[1], 'amount_kobo', v_new_total));
      else raise exception 'Enter the correct payments for this sale'; end if;
    end if;
    if jsonb_typeof(v_pay) is distinct from 'array' then raise exception 'The payments are not valid'; end if;
    if exists (select 1 from jsonb_array_elements(v_pay) x
                where coalesce(x->>'method','') not in ('cash','transfer','pos') or coalesce(x->>'amount_kobo','') !~ '^[1-9][0-9]{0,14}$') then
      raise exception 'The payments are not valid';
    end if;
    v_new_total := (select coalesce(sum((x->>'amount_kobo')::bigint), 0) from jsonb_array_elements(v_pay) x);
    if abs(round(v_new_qty * s.unit_price_kobo) - v_new_total) > 100 and not (v_new_qty = v_qty and v_new_total = v_total) then
      raise exception 'The payments do not match the quantity and price';
    end if;
    if v_new_total < v_refunded then raise exception 'This is less than what was already refunded'; end if;
    if v_new_qty = v_qty and not exists (
         select 1 from (
           select x->>'method' as method, (x->>'amount_kobo')::bigint as amount from jsonb_array_elements(v_pay) x
           union all
           select sp.method, -sp.amount_kobo from sale_payments sp join sales y on y.id = sp.sale_id
            where (y.id = s.id or y.corrects_sale_id = s.id) and y.kind <> 'refund') z
         group by z.method having sum(z.amount) <> 0) then
      raise exception 'This is the same as the recorded sale';
    end if;
  end if;

  insert into corrections(id, original_sale_id, type, reason, requested_by, new_quantity, new_payments)
  values (v, s.id, 'correction', trim(p_reason), auth.uid(), v_new_qty, v_pay);
  if app.my_role() = 'manager' then perform app.notify(array['owner'], s.branch_id, 'sale_correction', jsonb_build_object('id', v)); end if;
  perform app.audit('correction.request', 'corrections', v::text, s.branch_id, null,
                    jsonb_build_object('new_quantity', v_new_qty, 'new_payments', v_pay), p_reason);
  return v;
end $$;

-- 2. Ask for a refund. This is about money only: it never puts product back in the tank
create or replace function public.request_refund(p_sale_id uuid, p_amount_kobo bigint, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; v uuid := gen_random_uuid();
begin
  s := app.sale_for_request(p_sale_id);
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 then raise exception 'Enter the amount to refund'; end if;
  if p_amount_kobo > (select sum(total_kobo) from sales where id = s.id or corrects_sale_id = s.id) then
    raise exception 'The refund is more than what is left on this sale';
  end if;
  insert into corrections(id, original_sale_id, type, reason, requested_by, refund_kobo)
  values (v, s.id, 'refund', trim(p_reason), auth.uid(), p_amount_kobo);
  if app.my_role() = 'manager' then perform app.notify(array['owner'], s.branch_id, 'refund_request', jsonb_build_object('id', v)); end if;
  perform app.audit('refund.request', 'corrections', v::text, s.branch_id, null, jsonb_build_object('amount_kobo', p_amount_kobo), p_reason);
  return v;
end $$;

-- A changed shift must be reviewed again. An approved report never changes quietly
create or replace function app.reopen_shift(p_shift uuid, p_why text) returns void
language plpgsql security definer set search_path = public as $$
declare v_branch uuid := (select branch_id from shifts where id = p_shift);
begin
  update exceptions set status = 'resolved', accepted_at = now(), acceptance_note = p_why where shift_id = p_shift and status = 'open';
  update shifts set status = 'reopened', approved_by = null, approved_at = null where id = p_shift;
  perform app.audit('shift.reopened', 'shifts', p_shift::text, v_branch, null, null, p_why);
end $$;

-- 3. The branch manager or the owner decides. Nobody can decide their own request or their own sale
create or replace function public.decide_sale_correction(p_id uuid, p_decision text, p_note text, p_new_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c corrections%rowtype; s sales%rowtype; v_status text; v_row uuid; v_qty numeric; v_total bigint;
  v_ref text := nullif(trim(coalesce(p_new_reference,'')), '');
begin
  if coalesce(app.my_role(),'') not in ('manager','owner') then raise exception 'Only a branch manager or the owner can decide this'; end if;
  if coalesce(p_decision,'') not in ('approve','decline') then raise exception 'Decision must be approve or decline'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Enter a decision note'; end if;
  perform 1 from corrections where id = p_id for update;
  c := (select x from corrections x where x.id = p_id);
  s := (select x from sales x where x.id = c.original_sale_id);
  if s.id is null or (app.my_role() = 'manager' and s.branch_id <> app.my_branch()) then raise exception 'Request not found in your branch'; end if;
  if c.status <> 'requested' then raise exception 'This request is no longer pending'; end if;
  if auth.uid() in (c.requested_by, s.attendant_id) then raise exception 'You cannot decide your own request. The owner must do it'; end if;
  if v_ref is not null and (c.type = 'refund' or not exists (select 1 from sale_payments where sale_id = s.id and method <> 'cash')) then
    raise exception 'A payment reference can only be corrected on a non-cash sale';
  end if;
  v_status := case p_decision when 'approve' then 'approved' else 'rejected' end;

  if p_decision = 'approve' and c.new_quantity is not null then
    v_row := gen_random_uuid();
    v_qty   := c.new_quantity - (select sum(quantity) from sales where (id = s.id or corrects_sale_id = s.id) and kind <> 'refund');
    v_total := (select coalesce(sum((x->>'amount_kobo')::bigint), 0) from jsonb_array_elements(c.new_payments) x)
             - (select sum(total_kobo) from sales where (id = s.id or corrects_sale_id = s.id) and kind <> 'refund');
    insert into sales(id, shift_id, assignment_id, branch_id, outlet_id, product_id, attendant_id, quantity, unit,
                      unit_price_kobo, price_version_id, total_kobo, captured_at, status, kind, corrects_sale_id)
    values (v_row, s.shift_id, s.assignment_id, s.branch_id, s.outlet_id, s.product_id, s.attendant_id, v_qty, s.unit,
            s.unit_price_kobo, s.price_version_id, v_total, now(), 'synced', 'correction', s.id);
    -- extra transfer or POS money still has to be verified by the manager
    insert into sale_payments(sale_id, branch_id, attendant_id, method, amount_kobo, reference, status)
    select v_row, s.branch_id, s.attendant_id, z.method, sum(z.amount), max(z.ref),
           case when z.method <> 'cash' and sum(z.amount) < 0 then 'verified' else 'recorded' end
      from (select x->>'method' as method, (x->>'amount_kobo')::bigint as amount, x->>'reference' as ref from jsonb_array_elements(c.new_payments) x
            union all
            select sp.method, -sp.amount_kobo, null from sale_payments sp join sales y on y.id = sp.sale_id
             where (y.id = s.id or y.corrects_sale_id = s.id) and y.kind <> 'refund') z
     group by z.method having sum(z.amount) <> 0;
    if (select status from shifts where id = s.shift_id) in ('approved','provisional') then
      perform app.reopen_shift(s.shift_id, 'A sale in this shift was corrected');
    end if;
  end if;
  if p_decision = 'approve' and v_ref is not null then
    update sale_payments set status = 'pending' where sale_id = s.id and method <> 'cash';
  end if;

  update corrections set status = v_status, decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note),
         new_reference = case when p_decision = 'approve' then v_ref end, reversal_sale_id = v_row where id = c.id;
  perform app.audit(c.type || '.decide', 'corrections', c.id::text, s.branch_id, null,
                    jsonb_build_object('decision', v_status, 'quantity_change', v_qty, 'amount_change_kobo', v_total, 'new_reference', v_ref), p_note);
  return jsonb_build_object('id', c.id, 'type', c.type, 'status', v_status, 'quantity_change', v_qty, 'amount_change_kobo', v_total);
end $$;

-- 4. After a refund is approved, record that the customer was really paid. Totals change only now
create or replace function public.record_refund_paid(p_id uuid, p_method text, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c corrections%rowtype; s sales%rowtype; v_row uuid := gen_random_uuid(); v_method text := p_method;
begin
  if coalesce(app.my_role(),'') not in ('manager','owner') then raise exception 'Only a branch manager or the owner can record a refund payment'; end if;
  if coalesce(p_method,'') not in ('cash','transfer','pos') then raise exception 'Method must be cash, transfer or pos'; end if;
  if p_method <> 'cash' and length(trim(coalesce(p_reference,''))) < 3 then raise exception 'Enter the payment reference'; end if;
  perform 1 from corrections where id = p_id for update;
  c := (select x from corrections x where x.id = p_id and x.type = 'refund');
  s := (select x from sales x where x.id = c.original_sale_id);
  if s.id is null or (app.my_role() = 'manager' and s.branch_id <> app.my_branch()) then raise exception 'Refund not found in your branch'; end if;
  if c.status <> 'approved' then raise exception 'This refund has not been approved'; end if;
  if c.reversal_sale_id is not null then raise exception 'This refund has already been paid'; end if;
  if p_method = 'cash' and (select status from shift_assignments where id = s.assignment_id) not in ('assigned','opening_submitted','opening_verified') then
    v_method := 'office_cash';
  end if;
  insert into sales(id, shift_id, assignment_id, branch_id, outlet_id, product_id, attendant_id, quantity, unit,
                    unit_price_kobo, price_version_id, total_kobo, captured_at, status, kind, corrects_sale_id)
  values (v_row, s.shift_id, s.assignment_id, s.branch_id, s.outlet_id, s.product_id, s.attendant_id, 0, s.unit,
          s.unit_price_kobo, s.price_version_id, -c.refund_kobo, now(), 'synced', 'refund', s.id);
  insert into sale_payments(sale_id, branch_id, attendant_id, method, amount_kobo, reference, status, verified_by, verified_at)
  values (v_row, s.branch_id, s.attendant_id, v_method, -c.refund_kobo, nullif(trim(p_reference),''), 'verified', auth.uid(), now());
  update corrections set reversal_sale_id = v_row where id = c.id;
  if (select status from shifts where id = s.shift_id) = 'approved' then
    perform app.reopen_shift(s.shift_id, 'A sale in this shift was refunded');
  end if;
  perform app.audit('refund.paid', 'corrections', c.id::text, s.branch_id, null,
                    jsonb_build_object('amount_kobo', c.refund_kobo, 'method', v_method), p_reference);
  return jsonb_build_object('id', c.id, 'status', 'paid', 'amount_kobo', c.refund_kobo, 'method', v_method);
end $$;

revoke all on function
  public.request_sale_correction(uuid, text, numeric, jsonb),
  public.request_refund(uuid, bigint, text),
  public.decide_sale_correction(uuid, text, text, text),
  public.record_refund_paid(uuid, text, text),
  app.sale_for_request(uuid), app.reopen_shift(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.request_sale_correction(uuid, text, numeric, jsonb),
  public.request_refund(uuid, bigint, text),
  public.decide_sale_correction(uuid, text, text, text),
  public.record_refund_paid(uuid, text, text)
to authenticated;

commit;

-- check: "changed" should be empty
with tested(name, code) as (values
  ('accept_exception','8b1e2dfe05ec2207e88f81ab3ff4df5b'), ('assignment_recon','0fef7b498349f60301351d975c38802d'),
  ('attendant_cash','8b756711654ccdb09947c73c4039b5a4'), ('get_dashboard','d14953f1a2469cc9b106529d35e225cf'),
  ('reconcile','0534a0215053d5bd2cf4bc4632330577'), ('review_close','3307b4e71d113a8876670abac606ba43'),
  ('submit_close','b396bfd7f1c906b0ebf7566f2b5a8307'), ('submit_sale','1746264533272f53091152d574a5b340'),
  ('verify_payment','6b678a3742623510f4f378463c7a36bf'))
select 'refunds ready' as result, coalesce(string_agg(t.name, ', '), '') as changed
  from tested t
 where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('public','app') and p.proname = t.name
                      and md5(regexp_replace(p.prosrc, '\s', '', 'g')) = t.code);


-- ==================== 08_passwords ====================
-- SAZY: password reset without email. Needs 01 to 07 first. Safe to run again.
begin;

create extension if not exists pgcrypto with schema extensions;
alter table profiles add column if not exists must_change_password boolean not null default false;

-- Someone using a temporary password can do nothing until they choose their own
create or replace function app.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where user_id = auth.uid() and status = 'active' and not must_change_password
$$;

-- 1. Manager resets an attendant in their branch. Owner resets anyone except an owner
create or replace function public.reset_staff_password(p_user_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t profiles%rowtype; b bytea := gen_random_bytes(12); v_pass text := '';
begin
  if coalesce(app.my_role(),'') not in ('manager','owner') then raise exception 'Only a branch manager or the owner can reset a password'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  t := (select x from profiles x where x.user_id = p_user_id);
  if t.user_id is null or t.role = 'owner'
     or (app.my_role() = 'manager' and (t.role <> 'attendant' or t.branch_id is distinct from app.my_branch())) then
    raise exception 'Staff member not found';
  end if;
  if t.status <> 'active' then raise exception 'This account is not active'; end if;
  if not exists (select 1 from login.users where id = t.user_id) then raise exception 'This person has no login'; end if;
  for i in 0..11 loop
    v_pass := v_pass || case when i in (4, 8) then '-' else '' end
                     || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1);
  end loop;
  update login.users set password_hash = crypt(v_pass, gen_salt('bf', 12)), failed_logins = 0, locked_until = null where id = t.user_id;
  update login.refresh_tokens set revoked_at = now() where user_id = t.user_id and revoked_at is null;
  update profiles set must_change_password = true where user_id = t.user_id;
  perform app.audit('password.reset', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'full_name', t.full_name, 'temporary_password', v_pass);
end $$;

-- 2. Anyone changes their own password. Other phones are signed out
create or replace function public.change_my_password(p_old_password text, p_new_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare u login.users%rowtype;
begin
  if not exists (select 1 from profiles where user_id = auth.uid() and status = 'active') then raise exception 'Not allowed'; end if;
  u := (select x from login.users x where x.id = auth.uid());
  if u.id is null or crypt(coalesce(p_old_password,''), u.password_hash) is distinct from u.password_hash then
    raise exception 'Your current password is not correct';
  end if;
  if length(coalesce(p_new_password,'')) not between 10 and 128 then raise exception 'Use a password of 10 to 128 characters'; end if;
  if lower(p_new_password) = u.email then raise exception 'The password cannot be your email address'; end if;
  if p_new_password = p_old_password then raise exception 'Choose a different password'; end if;
  update login.users set password_hash = crypt(p_new_password, gen_salt('bf', 12)), failed_logins = 0, locked_until = null where id = u.id;
  update login.refresh_tokens set revoked_at = now() where user_id = u.id and revoked_at is null;
  update profiles set must_change_password = false where user_id = u.id;
  perform app.audit('password.change', 'profiles', u.id::text, (select branch_id from profiles where user_id = u.id));
  return jsonb_build_object('changed', true);
end $$;

revoke all on function public.reset_staff_password(uuid, text), public.change_my_password(text, text) from public, anon, authenticated;
grant execute on function public.reset_staff_password(uuid, text), public.change_my_password(text, text) to authenticated;

commit;
select 'passwords ready' as result, extensions.crypt('x', extensions.gen_salt('bf', 4)) is not null as encryption_works;


-- ==================== 09_held_sales ====================
-- SAZY: offline sales from a disabled attendant wait for the owner. Needs 01 to 08 first. Safe to run again.
begin;

create table if not exists held_sales (
  id uuid primary key,                      -- the sale id made by the phone, so a retry is never saved twice
  attendant_id uuid not null references profiles(user_id),
  branch_id uuid not null references branches(id),
  payload jsonb not null,
  captured_at timestamptz not null,
  held_at timestamptz not null default now(),
  status text not null default 'held' check (status in ('held','accepted','rejected')),
  decided_by uuid references profiles(user_id), decided_at timestamptz, decision_note text
);
alter table held_sales enable row level security;
revoke all on held_sales from public, anon, authenticated;
grant select on held_sales to authenticated;
drop policy if exists read_held_sales on held_sales;
create policy read_held_sales on held_sales for select to authenticated
  using (app.my_role() = 'owner' or (app.my_role() = 'manager' and branch_id = app.my_branch()));

-- 1. Keep the sale. It does not touch stock, cash or totals yet. Only the backend can call this
create or replace function app.hold_sale(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_asg uuid; v_cap timestamptz; v_branch uuid; v_old text;
begin
  if not exists (select 1 from profiles where user_id = p_user and role = 'attendant' and status = 'disabled') then
    raise exception 'Please sign in';
  end if;
  begin
    v_id := (p->>'id')::uuid; v_asg := (p->>'assignment_id')::uuid; v_cap := (p->>'captured_at')::timestamptz;
  exception when others then v_id := null; end;
  if v_id is null or v_asg is null or v_cap is null then
    return jsonb_build_object('id', p->>'id', 'status', 'rejected', 'reason', 'invalid_payload');
  end if;
  v_old := (select status from sales where id = v_id and attendant_id = p_user);
  if v_old is not null then return jsonb_build_object('id', v_id, 'status', v_old, 'duplicate', true); end if;
  v_old := (select status from held_sales where id = v_id and attendant_id = p_user);
  if v_old is not null then return jsonb_build_object('id', v_id, 'status', v_old, 'duplicate', true); end if;
  v_branch := (select sh.branch_id from shift_assignments a join shifts sh on sh.id = a.shift_id where a.id = v_asg and a.attendant_id = p_user);
  if v_branch is null or exists (select 1 from sales where id = v_id) or exists (select 1 from held_sales where id = v_id) then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'no_valid_assignment');
  end if;
  insert into held_sales(id, attendant_id, branch_id, payload, captured_at) values (v_id, p_user, v_branch, p, v_cap)
  on conflict (id) do nothing;
  perform app.notify(array['owner'], v_branch, 'held_sale', jsonb_build_object('id', v_id));
  perform app.audit('sale.held', 'held_sales', v_id::text, v_branch, null, p, 'Uploaded after the account was disabled', v_cap);
  return jsonb_build_object('id', v_id, 'status', 'held');
end $$;

-- 2. Only the owner decides. Accepting posts the real sale. Rejecting keeps the record but changes no totals
create or replace function public.decide_held_sale(p_id uuid, p_decision text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h held_sales%rowtype; a shift_assignments%rowtype; o outlets%rowtype; pv price_versions%rowtype;
  v_qty numeric; v_total bigint; v_pay jsonb; v_reasons text[] := '{}'; v_reason text; v_sale text;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can decide this'; end if;
  if coalesce(p_decision,'') not in ('accept','reject') then raise exception 'Decision must be accept or reject'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Enter a note'; end if;
  perform 1 from held_sales where id = p_id for update;
  h := (select x from held_sales x where x.id = p_id);
  if h.id is null then raise exception 'Sale not found'; end if;
  if h.status <> 'held' then raise exception 'This sale has already been decided'; end if;

  if p_decision = 'accept' then
    a  := (select x from shift_assignments x where x.id = (h.payload->>'assignment_id')::uuid);
    o  := (select x from outlets x where x.id = a.outlet_id);
    begin
      v_qty := (h.payload->>'quantity')::numeric; v_total := (h.payload->>'total_kobo')::bigint; v_pay := h.payload->'payments';
      pv := (select x from price_versions x where x.id = (h.payload->>'price_version_id')::uuid and x.branch_id = h.branch_id and x.product_id = o.product_id);
      if pv.id is null or v_qty is null or v_qty = 'NaN' or v_qty <= 0 or v_total is null or v_total <= 0
         or v_total is distinct from (select sum((x->>'amount_kobo')::bigint) from jsonb_array_elements(v_pay) x)
         or exists (select 1 from jsonb_array_elements(v_pay) x
                     where coalesce(x->>'method','') not in ('cash','transfer','pos') or (x->>'amount_kobo')::bigint <= 0) then
        v_qty := null;
      end if;
    exception when others then v_qty := null; end;
    if v_qty is null then raise exception 'This sale has wrong details and can only be rejected'; end if;

    if abs(round(v_qty * pv.unit_price_kobo) - v_total) > 100 then v_reasons := array_append(v_reasons, 'total_mismatch'); end if;
    if pv.id is distinct from (select x.id from price_versions x where x.branch_id = h.branch_id and x.product_id = o.product_id
                                and x.effective_from <= h.captured_at order by x.effective_from desc limit 1) then
      v_reasons := array_append(v_reasons, 'price_changed');
    end if;
    v_reason := nullif(array_to_string(v_reasons, ','), '');
    v_sale := case when v_reason is null then 'synced' else 'needs_review' end;
    insert into sales(id, shift_id, assignment_id, branch_id, outlet_id, product_id, attendant_id, quantity, unit,
                      unit_price_kobo, price_version_id, total_kobo, captured_at, status, review_reason)
    values (h.id, a.shift_id, a.id, h.branch_id, o.id, o.product_id, h.attendant_id, v_qty, (select unit from products where id = o.product_id),
            pv.unit_price_kobo, pv.id, v_total, h.captured_at, v_sale, v_reason);
    insert into sale_payments(sale_id, branch_id, attendant_id, method, amount_kobo, reference)
    select h.id, h.branch_id, h.attendant_id, x->>'method', (x->>'amount_kobo')::bigint, x->>'reference' from jsonb_array_elements(v_pay) x;
    if (select status from shifts where id = a.shift_id) in ('approved','provisional') then
      perform app.reopen_shift(a.shift_id, 'A held sale was accepted');
    end if;
  end if;

  update held_sales set status = case p_decision when 'accept' then 'accepted' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note) where id = h.id;
  perform app.audit('sale.held_' || p_decision, 'held_sales', h.id::text, h.branch_id, null, jsonb_build_object('sale_status', v_sale), p_note);
  return jsonb_build_object('id', h.id, 'status', case p_decision when 'accept' then 'accepted' else 'rejected' end, 'sale_status', v_sale);
end $$;

revoke all on function public.decide_held_sale(uuid, text, text), app.hold_sale(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.decide_held_sale(uuid, text, text) to authenticated;

commit;
select 'held sales ready' as result;
