-- SAZY: the WHOLE database structure in one file, exported from the real Supabase project on 1 January 2027 (files 01 to 15).
-- Use it ONLY to set up a NEW, EMPTY Supabase project, for example after a disaster or for another filling station owner.
-- Do NOT run it on the live project. It holds no records: sales, people and passwords come from the Supabase backups.
-- SAZY: the full database structure, exported from Supabase
set check_function_bodies = off;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;

create schema if not exists login;

create schema if not exists public;

create table login.refresh_tokens (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  token_hash text not null,
  expires_at timestamp with time zone not null,
  revoked_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  family uuid,
  replaced_by uuid
);

create table login.tokens (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  purpose text not null,
  token_hash text not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table login.users (
  id uuid default gen_random_uuid() not null,
  email text not null,
  password_hash text,
  failed_logins integer default 0 not null,
  locked_until timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.access_requests (
  id uuid default gen_random_uuid() not null,
  full_name text not null,
  email text not null,
  phone text,
  branch_id uuid not null,
  status text default 'new'::text not null,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  user_id uuid
);

create table public.attachments (
  id uuid default gen_random_uuid() not null,
  entity_type text not null,
  entity_id text not null,
  storage_path text not null,
  uploaded_by uuid not null,
  taken_at timestamp with time zone default now() not null
);

create table public.audit_log (
  id bigint generated always as identity not null,
  actor_id uuid,
  branch_id uuid,
  action text not null,
  entity text,
  entity_id text,
  old jsonb,
  new jsonb,
  reason text,
  device_time timestamp with time zone,
  server_time timestamp with time zone default now() not null
);

create table public.branches (
  id uuid default gen_random_uuid() not null,
  name text not null,
  address text,
  city text default 'Benin City'::text not null,
  state text default 'Edo'::text not null,
  status text default 'active'::text not null,
  created_at timestamp with time zone default now() not null
);

create table public.corrections (
  id uuid default gen_random_uuid() not null,
  original_sale_id uuid not null,
  type text not null,
  reason text not null,
  requested_by uuid not null,
  status text default 'requested'::text not null,
  decided_by uuid,
  decided_at timestamp with time zone,
  reversal_sale_id uuid,
  created_at timestamp with time zone default now() not null,
  decision_note text,
  new_reference text,
  new_quantity numeric(14,3),
  new_payments jsonb,
  refund_kobo bigint
);

create table public.deliveries (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  tank_id uuid not null,
  supplier text,
  delivery_ref text,
  tanker_reg text,
  declared_qty numeric(14,3) not null,
  measured_qty numeric(14,3),
  measure_method text,
  verification text default 'document_based'::text not null,
  posted_by uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.devices (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  device_label text not null,
  last_seen_at timestamp with time zone default now() not null,
  reported_queue_count integer default 0 not null,
  app_version text
);

create table public.error_log (
  id bigint generated always as identity not null,
  created_at timestamp with time zone default now() not null,
  method text,
  path text,
  message text,
  user_id uuid,
  status text default 'new'::text not null
);

create table public.exceptions (
  id uuid default gen_random_uuid() not null,
  shift_id uuid not null,
  branch_id uuid not null,
  kind text not null,
  detail jsonb,
  reason text not null,
  status text default 'open'::text not null,
  raised_by uuid not null,
  accepted_by uuid,
  accepted_at timestamp with time zone,
  acceptance_note text,
  created_at timestamp with time zone default now() not null
);

create table public.held_sales (
  id uuid not null,
  attendant_id uuid not null,
  branch_id uuid not null,
  payload jsonb not null,
  captured_at timestamp with time zone not null,
  held_at timestamp with time zone default now() not null,
  status text default 'held'::text not null,
  decided_by uuid,
  decided_at timestamp with time zone,
  decision_note text
);

create table public.it_incidents (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  title text not null,
  detail text,
  status text default 'open'::text not null,
  resolution text,
  created_by uuid not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table public.notifications (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  channel text not null,
  event text not null,
  payload jsonb,
  status text default 'queued'::text not null,
  created_at timestamp with time zone default now() not null,
  sent_at timestamp with time zone
);

create table public.outlet_faults (
  id uuid default gen_random_uuid() not null,
  outlet_id uuid not null,
  assignment_id uuid,
  reported_by uuid not null,
  reason text not null,
  closing_reading numeric(14,3),
  photo text,
  status text default 'reported'::text not null,
  cleared_by uuid,
  cleared_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.outlet_requests (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  product_id uuid not null,
  tank_id uuid not null,
  proposed_label text not null,
  reason text,
  requested_by uuid not null,
  status text default 'requested'::text not null,
  decided_by uuid,
  decided_at timestamp with time zone,
  decision_note text,
  registered_by uuid,
  registered_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.outlets (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  tank_id uuid not null,
  product_id uuid not null,
  label text not null,
  identifier text not null,
  meter_format text,
  initial_reading numeric(14,3) default 0 not null,
  status text default 'active'::text not null,
  request_id uuid,
  registered_by uuid,
  created_at timestamp with time zone default now() not null,
  assigned_to uuid,
  setup_note text,
  created_by uuid
);

create table public.price_requests (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  product_id uuid not null,
  proposed_price_kobo bigint not null,
  reason text,
  effective_at timestamp with time zone not null,
  status text default 'submitted'::text not null,
  requested_by uuid not null,
  decided_by uuid,
  decided_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.price_versions (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  product_id uuid not null,
  unit_price_kobo bigint not null,
  effective_from timestamp with time zone not null,
  requested_by uuid,
  approved_by uuid,
  created_at timestamp with time zone default now() not null
);

create table public.products (
  id uuid default gen_random_uuid() not null,
  name text not null,
  unit text not null
);

create table public.profiles (
  user_id uuid not null,
  full_name text not null,
  email text,
  phone text,
  role text not null,
  branch_id uuid,
  status text default 'pending_approval'::text not null,
  invited_by uuid,
  activated_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  must_change_password boolean default false not null
);

create table public.sale_payments (
  id uuid default gen_random_uuid() not null,
  sale_id uuid not null,
  branch_id uuid not null,
  attendant_id uuid not null,
  method text not null,
  amount_kobo bigint not null,
  reference text,
  status text default 'recorded'::text not null,
  verified_by uuid,
  verified_at timestamp with time zone
);

create table public.sales (
  id uuid not null,
  shift_id uuid not null,
  assignment_id uuid not null,
  branch_id uuid not null,
  outlet_id uuid not null,
  product_id uuid not null,
  attendant_id uuid not null,
  quantity numeric(14,3) not null,
  unit text not null,
  unit_price_kobo bigint not null,
  price_version_id uuid not null,
  total_kobo bigint not null,
  captured_at timestamp with time zone not null,
  received_at timestamp with time zone default now() not null,
  status text not null,
  review_reason text,
  kind text default 'sale'::text not null,
  corrects_sale_id uuid
);

create table public.shift_assignments (
  id uuid default gen_random_uuid() not null,
  shift_id uuid not null,
  outlet_id uuid not null,
  attendant_id uuid not null,
  status text default 'assigned'::text not null,
  opening_reading numeric(14,3),
  opening_photo text,
  opening_verified_by uuid,
  opening_verified_at timestamp with time zone,
  closing_reading numeric(14,3),
  closing_photo text,
  cash_declared_kobo bigint,
  closing_submitted_at timestamp with time zone,
  replaced_by_assignment_id uuid,
  created_at timestamp with time zone default now() not null
);

create table public.shifts (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  business_date date not null,
  label text default 'Day'::text not null,
  status text default 'open'::text not null,
  created_by uuid not null,
  approved_by uuid,
  approved_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.stock_adjustments (
  id uuid default gen_random_uuid() not null,
  tank_id uuid not null,
  branch_id uuid not null,
  quantity_change numeric(14,3) not null,
  reason text not null,
  requested_by uuid not null,
  status text default 'requested'::text not null,
  approved_by uuid,
  decided_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  decision_note text
);

create table public.stock_checks (
  id uuid default gen_random_uuid() not null,
  tank_id uuid not null,
  branch_id uuid not null,
  measured_qty numeric(14,3) not null,
  expected_qty numeric(14,3),
  difference numeric(14,3),
  method text,
  taken_by uuid not null,
  cutoff_at timestamp with time zone default now() not null,
  evidence_path text
);

create table public.tanks (
  id uuid default gen_random_uuid() not null,
  branch_id uuid not null,
  product_id uuid not null,
  label text not null,
  capacity numeric(14,3),
  low_stock_limit numeric(14,3),
  opening_stock numeric(14,3) default 0 not null
);

CREATE OR REPLACE FUNCTION public.accept_exception(p_exception_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e exceptions%rowtype; v_status text;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can accept an exception'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Add a note'; end if;
  select * into e from exceptions where id = p_exception_id;
  if not found then raise exception 'Exception not found'; end if;
  if e.status <> 'open' then raise exception 'This exception is already closed'; end if;
  update exceptions set status = 'accepted', accepted_by = auth.uid(), accepted_at = now(), acceptance_note = p_note where id = e.id;
  select status into v_status from shifts where id = e.shift_id;
  if v_status = 'provisional' and not exists (select 1 from exceptions where shift_id = e.shift_id and status = 'open') then
    update shifts set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = e.shift_id;
    update shift_assignments set status = 'closed' where shift_id = e.shift_id and status = 'closing_submitted';
    v_status := 'approved';
  end if;
  perform app.audit('exception.accept', 'exceptions', e.id::text, e.branch_id, null, jsonb_build_object('shift_status', v_status), p_note);
  return jsonb_build_object('exception_id', e.id, 'shift_status', v_status);
end $function$
;

CREATE OR REPLACE FUNCTION public.add_branch(p_name text, p_address text DEFAULT NULL::text, p_city text DEFAULT 'Benin City'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can add a branch'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Enter the branch name'; end if;
  if exists (select 1 from branches where lower(name) = lower(trim(p_name))) then raise exception 'A branch with this name already exists'; end if;
  insert into branches(name, address, city)
  values (trim(p_name), nullif(trim(p_address),''), coalesce(nullif(trim(p_city),''), 'Benin City')) returning id into v;
  perform app.audit('branch.add', 'branches', v::text, v, null, jsonb_build_object('name', trim(p_name)));
  return jsonb_build_object('id', v, 'name', trim(p_name), 'status', 'active');
end $function$
;

CREATE OR REPLACE FUNCTION public.add_outlet(p_tank_id uuid, p_name text, p_pump_number text, p_meter_type text, p_first_reading numeric, p_confirmed boolean, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tk tanks%rowtype; v uuid := gen_random_uuid();
  v_name text := trim(coalesce(p_name,'')); v_number text := trim(coalesce(p_pump_number,''));
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can add a pump'; end if;
  tk := (select t from tanks t where t.id = p_tank_id and t.branch_id = app.my_branch());
  if tk.id is null then raise exception 'Tank not found in your branch'; end if;
  if length(v_name) not between 1 and 80 then raise exception 'Enter a pump name of up to 80 characters'; end if;
  if length(v_number) not between 1 and 60 then raise exception 'Enter the pump number, up to 60 characters'; end if;
  if coalesce(p_meter_type,'') not in ('Digital','Mechanical') then raise exception 'Choose the meter type: Digital or Mechanical'; end if;
  if p_first_reading is null or p_first_reading = 'NaN' or p_first_reading < 0 or p_first_reading >= 100000000000 then raise exception 'Enter the first meter reading'; end if;
  if not coalesce(p_confirmed, false) then raise exception 'Confirm that you checked the pump number and tank'; end if;
  if exists (select 1 from outlets where branch_id = tk.branch_id and lower(label) = lower(v_name)) then
    raise exception 'A pump with this name already exists';
  end if;
  if exists (select 1 from outlets where branch_id = tk.branch_id and lower(identifier) = lower(v_number)) then
    raise exception 'Another pump already has this pump number';
  end if;
  insert into outlets(id, branch_id, tank_id, product_id, label, identifier, meter_format, initial_reading, setup_note, created_by, registered_by)
  values (v, tk.branch_id, tk.id, tk.product_id, v_name, v_number, p_meter_type, p_first_reading,
          nullif(trim(coalesce(p_note,'')), ''), auth.uid(), auth.uid());
  perform app.audit('outlet.add', 'outlets', v::text, tk.branch_id, null,
    jsonb_build_object('name', v_name, 'pump_number', v_number, 'meter_type', p_meter_type, 'first_reading', p_first_reading), p_note);
  return jsonb_build_object('id', v, 'name', v_name, 'pump_number', v_number, 'status', 'active');
end $function$
;

CREATE OR REPLACE FUNCTION public.add_product(p_name text, p_unit text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can add a product'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Enter the product name'; end if;
  if coalesce(p_unit,'') not in ('litre','kg') then raise exception 'Unit must be litre or kg'; end if;
  if exists (select 1 from products where lower(name) = lower(trim(p_name))) then raise exception 'This product already exists'; end if;
  insert into products(name, unit) values (trim(p_name), p_unit) returning id into v;
  perform app.audit('product.add', 'products', v::text, null, null, jsonb_build_object('name', trim(p_name), 'unit', p_unit));
  return jsonb_build_object('id', v, 'name', trim(p_name), 'unit', p_unit);
end $function$
;

CREATE OR REPLACE FUNCTION public.add_tank(p_branch_id uuid, p_product_id uuid, p_label text, p_capacity numeric DEFAULT NULL::numeric, p_low_stock_limit numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := gen_random_uuid();
begin
  if coalesce(app.my_role(),'') not in ('manager','owner') then raise exception 'Only a branch manager or the owner can add a tank'; end if;
  if app.my_role() = 'manager' and p_branch_id is distinct from app.my_branch() then raise exception 'Not your branch'; end if;
  if not exists (select 1 from branches where id = p_branch_id and status = 'active') then raise exception 'Unknown branch'; end if;
  if not exists (select 1 from products where id = p_product_id) then raise exception 'Unknown product'; end if;
  if length(trim(coalesce(p_label,''))) < 2 then raise exception 'Give the tank a label'; end if;
  if p_capacity <= 0 then raise exception 'Capacity must be more than zero'; end if;
  if p_low_stock_limit < 0 or p_low_stock_limit > p_capacity then raise exception 'The low stock limit must be between zero and the capacity'; end if;
  if exists (select 1 from tanks where branch_id = p_branch_id and lower(label) = lower(trim(p_label))) then
    raise exception 'This branch already has a tank with this label';
  end if;
  insert into tanks(id, branch_id, product_id, label, capacity, low_stock_limit)
  values (v, p_branch_id, p_product_id, trim(p_label), p_capacity, p_low_stock_limit);
  perform app.audit('tank.add', 'tanks', v::text, p_branch_id, null, jsonb_build_object('label', trim(p_label), 'product_id', p_product_id));
  return jsonb_build_object('id', v, 'label', trim(p_label));
end $function$
;

CREATE OR REPLACE FUNCTION app.assignment_recon(p_shift uuid)
 RETURNS TABLE(assignment_id uuid, outlet_label text, unit text, attendant_id uuid, status text, opening_reading numeric, closing_reading numeric, meter_qty numeric, sold_qty numeric, qty_difference numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.id, o.label, p.unit, a.attendant_id, a.status, a.opening_reading, a.closing_reading,
         a.closing_reading - a.opening_reading, coalesce(s.q, 0),
         (a.closing_reading - a.opening_reading) - coalesce(s.q, 0)
    from shift_assignments a
    join outlets o on o.id = a.outlet_id join products p on p.id = o.product_id
    left join lateral (select sum(quantity) q from sales where assignment_id = a.id) s on true
   where a.shift_id = p_shift order by o.label
$function$
;

CREATE OR REPLACE FUNCTION app.attendant_cash(p_shift uuid)
 RETURNS TABLE(attendant_id uuid, cash_declared_kobo bigint, cash_expected_kobo bigint, cash_difference_kobo bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select x.attendant_id, x.d, x.e, x.d - x.e from (
    select a.attendant_id,
           coalesce(sum(a.cash_declared_kobo), 0)::bigint as d,
           coalesce((select sum(sp.amount_kobo) from sale_payments sp join sales s on s.id = sp.sale_id
                      where s.shift_id = p_shift and s.attendant_id = a.attendant_id and sp.method = 'cash' and sp.status <> 'failed'), 0)::bigint as e
      from shift_assignments a where a.shift_id = p_shift group by a.attendant_id) x
$function$
;

CREATE OR REPLACE FUNCTION app.audit(p_action text, p_entity text, p_entity_id text, p_branch uuid, p_old jsonb DEFAULT NULL::jsonb, p_new jsonb DEFAULT NULL::jsonb, p_reason text DEFAULT NULL::text, p_device_time timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into audit_log(actor_id, branch_id, action, entity, entity_id, old, new, reason, device_time)
  values (auth.uid(), p_branch, p_action, p_entity, p_entity_id, p_old, p_new, p_reason, p_device_time)
$function$
;

CREATE OR REPLACE FUNCTION app.expected_stock(p_tank uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.opening_stock
    + coalesce((select sum(coalesce(d.measured_qty, d.declared_qty)) from deliveries d where d.tank_id = t.id), 0)
    + coalesce((select sum(a.quantity_change) from stock_adjustments a where a.tank_id = t.id and a.status = 'approved'), 0)
    - coalesce((select sum(s.quantity) from sales s join outlets o on o.id = s.outlet_id where o.tank_id = t.id), 0)
  from tanks t where t.id = p_tank
$function$
;

CREATE OR REPLACE FUNCTION app.forbid_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception 'Table % is append-only: % is not allowed', tg_table_name, tg_op using errcode = '42501';
end $function$
;

CREATE OR REPLACE FUNCTION app.hold_sale(p_user uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION app.it_target(p_user uuid, p_reason text)
 RETURNS profiles
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t profiles%rowtype;
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can do this'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  t := (select x from profiles x where x.user_id = p_user and x.role in ('attendant','manager'));
  if t.user_id is null then raise exception 'Staff member not found'; end if;
  return t;
end $function$
;

CREATE OR REPLACE FUNCTION app.log_error(p_method text, p_path text, p_message text, p_user uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  delete from error_log where created_at < now() - interval '60 days';
  insert into error_log(method, path, message, user_id) values (left(p_method, 10), left(p_path, 200), left(p_message, 500), p_user);
$function$
;

CREATE OR REPLACE FUNCTION app.my_branch()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select branch_id from profiles where user_id = auth.uid() and status = 'active' $function$
;

CREATE OR REPLACE FUNCTION app.my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select role from profiles where user_id = auth.uid() and status = 'active' and not must_change_password
$function$
;

CREATE OR REPLACE FUNCTION app.notify(p_roles text[], p_branch uuid, p_event text, p_payload jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into notifications(user_id, channel, event, payload)
  select user_id, 'in_app', p_event, p_payload from profiles
   where status = 'active'
     and ((role = 'owner' and 'owner' = any(p_roles))
       or (role = 'manager' and branch_id = p_branch and 'manager' = any(p_roles)))
$function$
;

CREATE OR REPLACE FUNCTION app.payments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION app.reconcile(p_shift uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; v_issues jsonb := '[]'::jsonb; v_open int; v_pay int; v_rev int;
begin
  select count(*) into v_open from shift_assignments where shift_id = p_shift and status in ('assigned','opening_submitted','opening_verified');
  if v_open > 0 then v_issues := v_issues || jsonb_build_object('kind','not_closed','detail', jsonb_build_object('open_assignments', v_open)); end if;
  for r in select * from app.assignment_recon(p_shift) where qty_difference is not null and qty_difference <> 0 loop
    v_issues := v_issues || jsonb_build_object('kind','quantity','detail', to_jsonb(r));
  end loop;
  for r in select * from app.attendant_cash(p_shift) where cash_difference_kobo <> 0 loop
    v_issues := v_issues || jsonb_build_object('kind','cash','detail', to_jsonb(r));
  end loop;
  select count(*) into v_pay from sale_payments sp join sales s on s.id = sp.sale_id
   where s.shift_id = p_shift and sp.method in ('transfer','pos') and sp.status <> 'verified';
  if v_pay > 0 then v_issues := v_issues || jsonb_build_object('kind','payment','detail', jsonb_build_object('unverified_payments', v_pay)); end if;
  select count(*) into v_rev from sales where shift_id = p_shift and status = 'needs_review';
  if v_rev > 0 then v_issues := v_issues || jsonb_build_object('kind','sales_review','detail', jsonb_build_object('sales_needing_review', v_rev)); end if;
  return jsonb_build_object(
    'shift_id', p_shift,
    'assignments', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from app.assignment_recon(p_shift) x),
    'attendants',  (select coalesce(jsonb_agg(to_jsonb(y)), '[]') from app.attendant_cash(p_shift) y),
    'issues', v_issues, 'clean', jsonb_array_length(v_issues) = 0);
end $function$
;

CREATE OR REPLACE FUNCTION app.reopen_shift(p_shift uuid, p_why text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_branch uuid := (select branch_id from shifts where id = p_shift);
begin
  update exceptions set status = 'resolved', accepted_at = now(), acceptance_note = p_why where shift_id = p_shift and status = 'open';
  update shifts set status = 'reopened', approved_by = null, approved_at = null where id = p_shift;
  perform app.audit('shift.reopened', 'shifts', p_shift::text, v_branch, null, null, p_why);
end $function$
;

CREATE OR REPLACE FUNCTION app.sale_for_request(p_sale uuid)
 RETURNS sales
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION app.shift_branch(p_shift uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select branch_id from shifts where id = p_shift $function$
;

CREATE OR REPLACE FUNCTION app.trg_access_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform app.notify(array['manager'], new.branch_id, 'access_request', jsonb_build_object('id', new.id, 'name', new.full_name)); return new; end $function$
;

CREATE OR REPLACE FUNCTION app.trg_correction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b uuid;
begin select branch_id into b from sales where id = new.original_sale_id;
  perform app.notify(array['manager'], b, 'sale_correction', jsonb_build_object('id', new.id)); return new; end $function$
;

CREATE OR REPLACE FUNCTION app.trg_exception()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform app.notify(array['owner'], new.branch_id, 'shift_exception', jsonb_build_object('id', new.id, 'shift_id', new.shift_id)); return new; end $function$
;

CREATE OR REPLACE FUNCTION app.trg_outlet_fault()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b uuid;
begin select branch_id into b from outlets where id = new.outlet_id;
  perform app.notify(array['manager','owner'], b, 'outlet_issue', jsonb_build_object('id', new.id, 'outlet_id', new.outlet_id)); return new; end $function$
;

CREATE OR REPLACE FUNCTION app.trg_price_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform app.notify(array['owner'], new.branch_id, 'price_request', jsonb_build_object('id', new.id)); return new; end $function$
;

CREATE OR REPLACE FUNCTION app.trg_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform app.notify(array['manager'], new.branch_id, 'staff_signup', jsonb_build_object('id', new.user_id, 'name', new.full_name));
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION app.trg_stock_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform app.notify(array['owner'], new.branch_id, 'stock_adjustment', jsonb_build_object('id', new.id)); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.appoint_staff(p_user_id uuid, p_role text, p_branch_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.assign_attendant(p_outlet_id uuid, p_attendant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o outlets%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can assign outlets'; end if;
  select * into o from outlets where id = p_outlet_id and branch_id = app.my_branch();
  if not found then raise exception 'Outlet not found in your branch'; end if;
  if o.status <> 'active' then raise exception 'This outlet is out of service'; end if;
  if o.assigned_to is not null then raise exception 'This outlet is already assigned'; end if;
  if not exists (select 1 from profiles where user_id = p_attendant_id and role = 'attendant' and status = 'active' and branch_id = app.my_branch()) then
    raise exception 'Attendant not found or not active in your branch';
  end if;
  if exists (select 1 from outlets where assigned_to = p_attendant_id) then raise exception 'This attendant is already assigned to an outlet'; end if;
  update outlets set assigned_to = p_attendant_id where id = o.id;
  perform app.audit('outlet.assign', 'outlets', o.id::text, o.branch_id, null, jsonb_build_object('attendant', p_attendant_id));
  return jsonb_build_object('outlet_id', o.id, 'assigned_to', p_attendant_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.assign_outlet(p_shift_id uuid, p_outlet_id uuid, p_attendant_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid; sh shifts%rowtype; o outlets%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can assign outlets'; end if;
  select * into sh from shifts where id = p_shift_id and branch_id = app.my_branch();
  if not found then raise exception 'Shift not found in your branch'; end if;
  if sh.status <> 'open' then raise exception 'This shift is not open'; end if;
  select * into o from outlets where id = p_outlet_id and branch_id = app.my_branch();
  if not found then raise exception 'Outlet not found in your branch'; end if;
  if o.status <> 'active' then raise exception 'This outlet is out of service'; end if;
  if not exists (select 1 from profiles where user_id = p_attendant_id and role = 'attendant'
                 and status = 'active' and branch_id = app.my_branch()) then
    raise exception 'Attendant not found or not active in your branch';
  end if;
  if exists (select 1 from shift_assignments where outlet_id = p_outlet_id
             and status in ('assigned','opening_submitted','opening_verified')) then
    raise exception 'This outlet already has an active attendant';
  end if;
  insert into shift_assignments(shift_id, outlet_id, attendant_id) values (p_shift_id, p_outlet_id, p_attendant_id) returning id into v;
  perform app.audit('assignment.create', 'shift_assignments', v::text, app.my_branch());
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.change_my_password(p_old_password text, p_new_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u login.users%rowtype; n text := coalesce(p_new_password, '');
begin
  if not exists (select 1 from profiles where user_id = auth.uid() and status = 'active') then raise exception 'Not allowed'; end if;
  u := (select x from login.users x where x.id = auth.uid());
  if u.id is null or crypt(coalesce(p_old_password,''), u.password_hash) is distinct from u.password_hash then
    raise exception 'Your current password is not correct';
  end if;
  if length(n) not between 10 and 128 then raise exception 'Use a password of 10 to 128 characters'; end if;
  if n !~ '[A-Z]' or n !~ '[a-z]' or n !~ '[0-9]' or n !~ '[^A-Za-z0-9[:space:]]' then
    raise exception 'The password needs a capital letter, a small letter, a number and a special character';
  end if;
  if lower(n) = u.email then raise exception 'The password cannot be your email address'; end if;
  if n = p_old_password then raise exception 'Choose a different password'; end if;
  update login.users set password_hash = crypt(n, gen_salt('bf', 12)), failed_logins = 0, locked_until = null where id = u.id;
  update login.refresh_tokens set revoked_at = now() where user_id = u.id and revoked_at is null;
  update profiles set must_change_password = false where user_id = u.id;
  perform app.audit('password.change', 'profiles', u.id::text, (select branch_id from profiles where user_id = u.id));
  return jsonb_build_object('changed', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.clear_outlet_fault(p_outlet_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o outlets%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can do this'; end if;
  o := (select x from outlets x where x.id = p_outlet_id and x.branch_id = app.my_branch());
  if o.id is null then raise exception 'Outlet not found in your branch'; end if;
  if o.status not in ('faulty','out_of_service') then raise exception 'This outlet is not out of service'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Add a note about the repair'; end if;
  update outlets set status = 'active' where id = o.id;
  update outlet_faults set status = 'cleared', cleared_by = auth.uid(), cleared_at = now() where outlet_id = o.id and status <> 'cleared';
  perform app.audit('outlet.clear_fault', 'outlets', o.id::text, o.branch_id, null, null, p_note);
  return jsonb_build_object('id', o.id, 'status', 'active');
end $function$
;

CREATE OR REPLACE FUNCTION public.close_shift_for_rep(p_assignment_id uuid, p_closing_reading numeric, p_cash_declared_kobo bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; v_shift shifts%rowtype; v_open numeric; v_rep profiles%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can close a shift for a sales rep'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  perform 1 from shift_assignments where id = p_assignment_id for update;
  a := (select x from shift_assignments x join shifts s on s.id = x.shift_id where x.id = p_assignment_id and s.branch_id = app.my_branch());
  if a.id is null then raise exception 'Shift not found in your branch'; end if;
  if a.status = 'opening_submitted' then raise exception 'Check the opening reading first'; end if;
  if a.status not in ('assigned','opening_verified') then raise exception 'This shift is not in progress'; end if;
  -- no opening reading yet: carry on from the last closing reading of this pump
  v_open := coalesce(a.opening_reading,
    (select x.closing_reading from shift_assignments x where x.outlet_id = a.outlet_id and x.closing_reading is not null and x.id <> a.id
      order by x.closing_submitted_at desc limit 1),
    (select initial_reading from outlets where id = a.outlet_id));
  if p_closing_reading is null or p_closing_reading = 'NaN' or p_closing_reading < v_open then
    raise exception 'Closing reading cannot be lower than the opening reading';
  end if;
  if p_cash_declared_kobo is null or p_cash_declared_kobo < 0 then raise exception 'Enter the cash counted'; end if;
  update shift_assignments set status = 'closing_submitted', opening_reading = v_open, closing_reading = p_closing_reading,
         cash_declared_kobo = p_cash_declared_kobo, closing_submitted_at = now() where id = a.id;
  v_shift := (select x from shifts x where x.id = a.shift_id);
  if v_shift.status in ('open','reopened') and not exists (select 1 from shift_assignments where shift_id = v_shift.id
       and status in ('assigned','opening_submitted','opening_verified')) then
    update shifts set status = 'submitted' where id = v_shift.id;
  end if;
  v_rep := (select x from profiles x where x.user_id = a.attendant_id);
  if v_rep.status <> 'active' then update outlets set assigned_to = null where id = a.outlet_id and assigned_to = a.attendant_id; end if;
  perform app.notify(array['owner'], v_shift.branch_id, 'shift_closed_by_manager', jsonb_build_object('shift_id', v_shift.id, 'name', v_rep.full_name));
  perform app.audit('assignment.closed_by_manager', 'shift_assignments', a.id::text, v_shift.branch_id, null,
    jsonb_build_object('closing_reading', p_closing_reading, 'cash_declared_kobo', p_cash_declared_kobo, 'attendant', a.attendant_id), p_reason);
  return jsonb_build_object('assignment_id', a.id, 'shift_id', v_shift.id, 'status', 'closing_submitted', 'opening_reading', v_open,
    'pump_free', v_rep.status <> 'active');
end $function$
;

CREATE OR REPLACE FUNCTION public.create_shift(p_business_date date, p_label text DEFAULT 'Day'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can create a shift'; end if;
  insert into shifts(branch_id, business_date, label, created_by)
  values (app.my_branch(), p_business_date, coalesce(nullif(trim(p_label),''),'Day'), auth.uid()) returning id into v;
  perform app.audit('shift.create', 'shifts', v::text, app.my_branch());
  return v;
exception when unique_violation then
  raise exception 'A shift with this date and label already exists';
end $function$
;

CREATE OR REPLACE FUNCTION public.decide_held_sale(p_id uuid, p_decision text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.decide_price(p_request_id uuid, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r price_requests%rowtype; v_pv uuid;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can decide price requests'; end if;
  if p_decision not in ('approve','decline') then raise exception 'Decision must be approve or decline'; end if;
  select * into r from price_requests where id = p_request_id;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'submitted' then raise exception 'This request has already been decided'; end if;
  if p_decision = 'approve' then
    insert into price_versions(branch_id, product_id, unit_price_kobo, effective_from, requested_by, approved_by)
    values (r.branch_id, r.product_id, r.proposed_price_kobo, greatest(r.effective_at, now()), r.requested_by, auth.uid()) returning id into v_pv;
  end if;
  update price_requests set status = case p_decision when 'approve' then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now() where id = r.id;
  perform app.audit('price.decide', 'price_requests', r.id::text, r.branch_id, null, jsonb_build_object('decision', p_decision));
  return jsonb_build_object('id', r.id, 'status', case p_decision when 'approve' then 'approved' else 'declined' end, 'price_version_id', v_pv);
end $function$
;

CREATE OR REPLACE FUNCTION public.decide_sale_correction(p_id uuid, p_decision text, p_note text, p_new_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.decide_stock_adjustment(p_id uuid, p_decision text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a stock_adjustments%rowtype; v_new text;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can decide stock adjustments'; end if;
  if p_decision not in ('approve','decline') or length(trim(coalesce(p_note,''))) < 3 then
    raise exception 'Choose a decision and enter a note';
  end if;
  select * into a from stock_adjustments where id = p_id and status = 'requested';
  if not found then raise exception 'This request is no longer pending'; end if;
  if p_decision = 'approve' and app.expected_stock(a.tank_id) + a.quantity_change < 0 then
    raise exception 'This adjustment would make stock negative';
  end if;
  v_new := case p_decision when 'approve' then 'approved' else 'declined' end;
  update stock_adjustments set status = v_new, approved_by = auth.uid(), decided_at = now(), decision_note = trim(p_note) where id = a.id;
  perform app.audit('stock.adjust_decide', 'stock_adjustments', a.id::text, a.branch_id, null, jsonb_build_object('decision', v_new), p_note);
  return jsonb_build_object('id', a.id, 'status', v_new);
end $function$
;

CREATE OR REPLACE FUNCTION public.decline_exception(p_exception_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e exceptions%rowtype; v_status text;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can decline an exception'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Add a note'; end if;
  select * into e from exceptions where id = p_exception_id;
  if not found or e.status <> 'open' then raise exception 'This exception is no longer open'; end if;
  update exceptions set status = 'resolved', accepted_at = now(), acceptance_note = 'Declined: ' || trim(p_note) where id = e.id;
  select status into v_status from shifts where id = e.shift_id;
  if v_status = 'provisional' and not exists (select 1 from exceptions where shift_id = e.shift_id and status = 'open') then
    update shifts set status = 'submitted' where id = e.shift_id;
    v_status := 'submitted';
  end if;
  perform app.audit('exception.decline', 'exceptions', e.id::text, e.branch_id, null, jsonb_build_object('shift_status', v_status), p_note);
  return jsonb_build_object('exception_id', e.id, 'shift_status', v_status);
end $function$
;

CREATE OR REPLACE FUNCTION public.disable_user(p_user_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.get_branch_summary(p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.get_dashboard(p_from date, p_to date, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_branch uuid;
begin
  if app.my_role() = 'owner' then v_branch := p_branch_id;
  elsif app.my_role() = 'manager' then v_branch := app.my_branch();
  else raise exception 'Not allowed';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select s.branch_id, b.name as branch_name, sh.business_date, pr.name as product, s.unit,
           sum(s.quantity) as quantity, sum(s.total_kobo)::bigint as revenue_kobo,
           count(*) as sales_count, count(*) filter (where s.status = 'needs_review') as needs_review
      from sales s join shifts sh on sh.id = s.shift_id join branches b on b.id = s.branch_id join products pr on pr.id = s.product_id
     where sh.business_date between p_from and p_to and (v_branch is null or s.branch_id = v_branch)
     group by s.branch_id, b.name, sh.business_date, pr.name, s.unit
     order by sh.business_date, b.name, pr.name) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_sales_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_role text := coalesce(app.my_role(), ''); v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_month date := date_trunc('month', v_today)::date; v_first date := (v_month - interval '11 months')::date;
begin
  if v_role not in ('owner','manager') then raise exception 'Not allowed'; end if;
  return (
    with sold as (
      select s.branch_id, sh.business_date as day, sum(s.total_kobo) as kobo
        from sales s join shifts sh on sh.id = s.shift_id
       where sh.business_date between v_first and v_today and (v_role = 'owner' or s.branch_id = app.my_branch())
       group by s.branch_id, sh.business_date),
    days as (select d::date as day from generate_series(v_month::timestamp, v_today::timestamp, interval '1 day') d),
    months as (select m::date as month from generate_series(v_first::timestamp, v_month::timestamp, interval '1 month') m)
    select jsonb_build_object(
      'days', (select jsonb_agg(day order by day) from days),
      'months', (select jsonb_agg(to_char(month, 'YYYY-MM') order by month) from months),
      'branches', coalesce((select jsonb_agg(jsonb_build_object(
          'branch_id', b.id, 'name', b.name,
          'days_kobo', (select jsonb_agg(coalesce((select x.kobo from sold x where x.branch_id = b.id and x.day = d.day), 0) order by d.day) from days d),
          'months_kobo', (select jsonb_agg(coalesce((select sum(x.kobo) from sold x where x.branch_id = b.id
                            and date_trunc('month', x.day)::date = m.month), 0) order by m.month) from months m)) order by b.name)
        from branches b
       where (v_role = 'owner' or b.id = app.my_branch()) and (b.status = 'active' or exists (select 1 from sold x where x.branch_id = b.id))), '[]')));
end $function$
;

CREATE OR REPLACE FUNCTION public.get_stock(p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_branch uuid;
begin
  if app.my_role() = 'owner' then
    v_branch := p_branch_id;
  elsif app.my_role() in ('manager', 'attendant') then
    v_branch := app.my_branch();
  else
    raise exception 'Not allowed';
  end if;

  return (
    select coalesce(
      jsonb_agg(to_jsonb(x) order by x.branch_name, x.tank_label),
      '[]'
    )
    from (
      select
        t.id as tank_id,
        t.branch_id,
        b.name as branch_name,
        t.label as tank_label,
        p.name as product,
        p.unit,
        t.opening_stock,
        t.capacity,
        t.low_stock_limit,
        coalesce((
          select sum(coalesce(d.measured_qty, d.declared_qty))
          from deliveries d
          where d.tank_id = t.id
        ), 0) as received,
        coalesce((
          select sum(a.quantity_change)
          from stock_adjustments a
          where a.tank_id = t.id
            and a.status = 'approved'
        ), 0) as adjustments,
        coalesce((
          select sum(s.quantity)
          from sales s
          join outlets o on o.id = s.outlet_id
          where o.tank_id = t.id
        ), 0) as dispensed,
        app.expected_stock(t.id) as expected,
        (
          t.low_stock_limit is not null
          and app.expected_stock(t.id) <= t.low_stock_limit
        ) as below_limit
      from tanks t
      join branches b on b.id = t.branch_id
      join products p on p.id = t.product_id
      where v_branch is null or t.branch_id = v_branch
    ) x
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.heartbeat(p_device_label text, p_queue_count integer, p_version text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is null then raise exception 'Not allowed'; end if;
  insert into devices(user_id, device_label, last_seen_at, reported_queue_count, app_version)
  values (auth.uid(), p_device_label, now(), greatest(coalesce(p_queue_count,0),0), p_version)
  on conflict (user_id, device_label) do update
    set last_seen_at = now(), reported_queue_count = excluded.reported_queue_count, app_version = excluded.app_version;
end $function$
;

CREATE OR REPLACE FUNCTION public.it_devices(p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen_at desc), '[]') from (
    select v.device_label, p.full_name, p.role, b.name as branch, v.app_version, v.last_seen_at, v.reported_queue_count as unsent_sales,
           p.status = 'disabled' as account_disabled
      from devices v join profiles p on p.user_id = v.user_id left join branches b on b.id = p.branch_id
     where p_branch_id is null or p.branch_id = p_branch_id
     order by v.last_seen_at desc limit 500) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.it_error_fixed(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can do this'; end if;
  update error_log set status = 'fixed' where id = p_id;
  if not found then raise exception 'Error not found'; end if;
  return jsonb_build_object('id', p_id, 'status', 'fixed');
end $function$
;

CREATE OR REPLACE FUNCTION public.it_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return jsonb_build_object(
    'errors_today', (select count(*) from error_log where created_at > now() - interval '24 hours'),
    'open_problems', (select count(*) from it_incidents where status <> 'resolved'),
    'branches', (select coalesce(jsonb_agg(to_jsonb(x) order by x.name), '[]') from (
      select b.id as branch_id, b.name, b.city,
        (select m.full_name from profiles m where m.branch_id = b.id and m.role = 'manager' and m.status = 'active' limit 1) as manager,
        (select count(*) from profiles s where s.branch_id = b.id and s.status = 'active') as active_staff,
        d.last_seen_at, coalesce(d.unsent_sales, 0) as unsent_sales,
        (select count(*) from it_incidents i where i.branch_id = b.id and i.status <> 'resolved') as open_problems,
        case when d.last_seen_at is null then 'never_seen'
             when d.stuck then 'sync_delayed'
             when d.last_seen_at < now() - interval '1 hour' then 'offline'
             else 'online' end as state
      from branches b
      left join lateral (select max(v.last_seen_at) as last_seen_at, sum(v.reported_queue_count) as unsent_sales,
                                bool_or(v.reported_queue_count > 0 and v.last_seen_at < now() - interval '1 hour') as stuck
                           from devices v join profiles p on p.user_id = v.user_id where p.branch_id = b.id) d on true
      where b.status = 'active') x));
end $function$
;

CREATE OR REPLACE FUNCTION public.it_problems(p_open_only boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
    select i.id, i.title, i.detail, i.status, i.resolution, i.created_at, b.name as branch, p.full_name as reported_by, p.phone, p.role
      from it_incidents i left join branches b on b.id = i.branch_id left join profiles p on p.user_id = i.created_by
     where not coalesce(p_open_only, true) or i.status <> 'resolved'
     order by i.created_at desc limit 200) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.it_sign_out(p_user_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t profiles%rowtype;
begin
  t := app.it_target(p_user_id, p_reason);
  update login.refresh_tokens set revoked_at = now() where user_id = t.user_id and revoked_at is null;
  perform app.audit('it.sign_out', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'signed_out', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.it_staff(p_search text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_find text := lower(trim(coalesce(p_search, '')));
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.full_name), '[]') from (
    select p.user_id, p.full_name, p.email, p.phone, p.role, p.status, b.name as branch, p.must_change_password,
           coalesce(u.locked_until > now(), false) as locked,
           (select max(v.last_seen_at) from devices v where v.user_id = p.user_id) as last_seen_at,
           p.role in ('attendant','manager') and p.status = 'active' and u.id is not null as can_help
      from profiles p left join branches b on b.id = p.branch_id left join login.users u on u.id = p.user_id
     where (p_branch_id is null or p.branch_id = p_branch_id)
       and (v_find = '' or position(v_find in lower(concat_ws(' ', p.full_name, p.email, p.phone))) > 0)
     order by p.full_name limit 200) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.it_unlock(p_user_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t profiles%rowtype;
begin
  t := app.it_target(p_user_id, p_reason);
  update login.users set failed_logins = 0, locked_until = null where id = t.user_id;
  perform app.audit('it.unlock', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'unlocked', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.log_it_incident(p_branch_id uuid, p_title text, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can log incidents'; end if;
  if not exists (select 1 from branches where id = p_branch_id) then raise exception 'Choose a station'; end if;
  if length(trim(coalesce(p_title,''))) < 3 or length(trim(coalesce(p_note,''))) < 3 then raise exception 'Enter an incident title and note'; end if;
  insert into it_incidents(branch_id, title, detail, created_by) values (p_branch_id, trim(p_title), trim(p_note), auth.uid()) returning id into v;
  perform app.audit('it.incident', 'it_incidents', v::text, p_branch_id, null, null, 'Incident logged: ' || trim(p_title));
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.log_it_support(p_branch_id uuid, p_email text, p_task text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can record support actions'; end if;
  if p_task not in ('Password reset support','Session revocation request','Invitation troubleshooting')
     or position('@' in coalesce(p_email,'')) < 2 or length(trim(coalesce(p_note,''))) < 3 then
    raise exception 'Enter a work email, a support action and a note';
  end if;
  perform app.audit('it.access_support', 'profiles', lower(trim(p_email)), p_branch_id, null, jsonb_build_object('task', p_task), p_note);
end $function$
;

CREATE OR REPLACE FUNCTION public.log_restore_drill(p_branch_id uuid, p_result text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can record restore drills'; end if;
  if p_result not in ('Passed','Failed') or length(trim(coalesce(p_note,''))) < 3 then raise exception 'Select a result and enter evidence'; end if;
  perform app.audit('it.restore_drill', 'backups', null, p_branch_id, null, jsonb_build_object('result', p_result), p_note);
end $function$
;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids uuid[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update notifications set status = 'read' where user_id = auth.uid() and id = any(p_ids)
$function$
;

CREATE OR REPLACE FUNCTION public.post_delivery(p_tank_id uuid, p_supplier text, p_delivery_ref text, p_tanker_reg text, p_declared_qty numeric, p_measured_qty numeric DEFAULT NULL::numeric, p_method text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.reassign_attendant(p_assignment_id uuid, p_replacement_outlet_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare old shift_assignments%rowtype; o outlets%rowtype; v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can reassign'; end if;
  select a.* into old from shift_assignments a join shifts s on s.id = a.shift_id
   where a.id = p_assignment_id and s.branch_id = app.my_branch();
  if not found then raise exception 'Assignment not found in your branch'; end if;
  if old.status <> 'interrupted' then raise exception 'Only an interrupted assignment can be reassigned'; end if;
  if old.replaced_by_assignment_id is not null then raise exception 'This assignment was already reassigned'; end if;
  select * into o from outlets where id = p_replacement_outlet_id and branch_id = app.my_branch();
  if not found then raise exception 'Replacement outlet not found in your branch'; end if;
  if o.status <> 'active' then raise exception 'The replacement outlet is not available'; end if;
  if exists (select 1 from shift_assignments where outlet_id = o.id and status in ('assigned','opening_submitted','opening_verified')) then
    raise exception 'The replacement outlet already has an attendant';
  end if;
  insert into shift_assignments(shift_id, outlet_id, attendant_id) values (old.shift_id, o.id, old.attendant_id) returning id into v;
  update shift_assignments set replaced_by_assignment_id = v where id = old.id;
  update outlet_faults set status = 'reassigned' where assignment_id = old.id and status = 'reported';
  update outlets set status = 'out_of_service' where id = old.outlet_id;   -- stays out until cleared
  perform app.audit('assignment.reassign', 'shift_assignments', v::text, app.my_branch(), jsonb_build_object('from', old.outlet_id), jsonb_build_object('to', o.id));
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.record_handover_close(p_assignment_id uuid, p_closing_reading numeric, p_cash_declared_kobo bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; sh shifts%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can record a handover close'; end if;
  select a2.* into a from shift_assignments a2 join shifts s on s.id = a2.shift_id where a2.id = p_assignment_id and s.branch_id = app.my_branch();
  if not found or a.status <> 'interrupted' or a.closing_reading is not null then
    raise exception 'This handover is no longer waiting for readings';
  end if;
  if a.opening_reading is null or p_closing_reading is null or p_closing_reading < a.opening_reading
     or p_cash_declared_kobo is null or p_cash_declared_kobo < 0 then
    raise exception 'Check the closing reading and cash counted';
  end if;
  update shift_assignments set closing_reading = p_closing_reading, cash_declared_kobo = p_cash_declared_kobo, closing_submitted_at = now() where id = a.id;
  select * into sh from shifts where id = a.shift_id;
  if sh.status in ('open','reopened') and not exists (
       select 1 from shift_assignments where shift_id = sh.id and status in ('assigned','opening_submitted','opening_verified')) then
    update shifts set status = 'submitted' where id = sh.id;
  end if;
  perform app.audit('assignment.handover_close', 'shift_assignments', a.id::text, sh.branch_id, null,
                    jsonb_build_object('closing_reading', p_closing_reading, 'cash_declared_kobo', p_cash_declared_kobo));
  return jsonb_build_object('assignment_id', a.id, 'status', 'interrupted', 'shift_status', 'submitted');
end $function$
;

CREATE OR REPLACE FUNCTION public.record_refund_paid(p_id uuid, p_method text, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.record_stock_check(p_tank_id uuid, p_measured_qty numeric, p_method text DEFAULT NULL::text, p_evidence text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tk tanks%rowtype; v uuid; v_exp numeric;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can record a stock check'; end if;
  select * into tk from tanks where id = p_tank_id and branch_id = app.my_branch();
  if not found then raise exception 'Tank not found in your branch'; end if;
  if p_measured_qty is null or p_measured_qty < 0 then raise exception 'Enter the measured quantity'; end if;
  v_exp := app.expected_stock(tk.id);
  insert into stock_checks(tank_id, branch_id, measured_qty, expected_qty, difference, method, taken_by, evidence_path)
  values (tk.id, tk.branch_id, p_measured_qty, v_exp, p_measured_qty - v_exp, p_method, auth.uid(), p_evidence) returning id into v;
  perform app.audit('stock.check', 'stock_checks', v::text, tk.branch_id, null, jsonb_build_object('difference', p_measured_qty - v_exp));
  return jsonb_build_object('id', v, 'expected', v_exp, 'measured', p_measured_qty, 'difference', p_measured_qty - v_exp);
end $function$
;

CREATE OR REPLACE FUNCTION public.register_attendant(p_full_name text, p_phone text, p_branch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.report_outlet_fault(p_assignment_id uuid, p_reason text, p_closing_reading numeric, p_photo text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; v uuid; v_branch uuid;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only the attendant on the outlet can report a fault'; end if;
  select * into a from shift_assignments where id = p_assignment_id and attendant_id = auth.uid();
  if not found then raise exception 'Assignment not found'; end if;
  if a.status <> 'opening_verified' then raise exception 'This outlet is not in active use'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Describe the fault'; end if;
  if p_closing_reading is null or p_closing_reading < a.opening_reading then raise exception 'Closing reading cannot be lower than the opening reading'; end if;
  update shift_assignments set status = 'interrupted', closing_reading = p_closing_reading, closing_photo = p_photo, closing_submitted_at = now() where id = a.id;
  update outlets set status = 'faulty' where id = a.outlet_id;
  insert into outlet_faults(outlet_id, assignment_id, reported_by, reason, closing_reading, photo)
  values (a.outlet_id, a.id, auth.uid(), p_reason, p_closing_reading, p_photo) returning id into v;
  select branch_id into v_branch from shifts where id = a.shift_id;
  perform app.audit('outlet.fault_reported', 'outlets', a.outlet_id::text, v_branch, null, jsonb_build_object('closing_reading', p_closing_reading), p_reason);
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.report_outlet_issue(p_outlet_id uuid, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o outlets%rowtype; v uuid; v_asg uuid;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only the assigned attendant can report an issue'; end if;
  select * into o from outlets where id = p_outlet_id and assigned_to = auth.uid();
  if not found then raise exception 'This outlet is not assigned to you'; end if;
  if o.status <> 'active' then raise exception 'This outlet is already on hold'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Describe the outlet issue'; end if;
  select id into v_asg from shift_assignments where outlet_id = o.id and attendant_id = auth.uid()
     and status in ('assigned','opening_submitted','opening_verified') limit 1;
  insert into outlet_faults(outlet_id, assignment_id, reported_by, reason) values (o.id, v_asg, auth.uid(), trim(p_note)) returning id into v;
  update outlets set status = 'faulty' where id = o.id;
  perform app.audit('outlet.issue_reported', 'outlets', o.id::text, o.branch_id, null, null, p_note);
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.report_problem(p_title text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := gen_random_uuid(); v_branch uuid := app.my_branch(); v_name text := (select full_name from profiles where user_id = auth.uid());
begin
  if coalesce(app.my_role(), '') not in ('manager','attendant') then raise exception 'Only branch staff can report a problem here'; end if;
  if length(trim(coalesce(p_title,''))) < 3 or length(trim(coalesce(p_note,''))) < 3 then raise exception 'Enter a title and explain the problem'; end if;
  if length(p_title) > 120 or length(p_note) > 1000 then raise exception 'That is too long'; end if;
  if (select count(*) from it_incidents where created_by = auth.uid() and status <> 'resolved') >= 10 then
    raise exception 'You already have 10 open problems. Please wait for IT Admin';
  end if;
  insert into it_incidents(id, branch_id, title, detail, created_by) values (v, v_branch, trim(p_title), trim(p_note), auth.uid());
  insert into notifications(user_id, channel, event, payload)
  select user_id, 'in_app', 'problem_reported', jsonb_build_object('id', v, 'title', trim(p_title), 'from', v_name)
    from profiles where role = 'it_admin' and status = 'active';
  perform app.audit('it.problem_reported', 'it_incidents', v::text, v_branch, null, null, trim(p_title));
  return jsonb_build_object('id', v, 'status', 'open');
end $function$
;

CREATE OR REPLACE FUNCTION public.request_price(p_product_id uuid, p_price_kobo bigint, p_reason text, p_effective_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can request a price change'; end if;
  if p_price_kobo is null or p_price_kobo <= 0 then raise exception 'Enter a valid price'; end if;
  if not exists (select 1 from products where id = p_product_id) then raise exception 'Unknown product'; end if;
  insert into price_requests(branch_id, product_id, proposed_price_kobo, reason, effective_at, requested_by)
  values (app.my_branch(), p_product_id, p_price_kobo, p_reason, coalesce(p_effective_at, now()), auth.uid()) returning id into v;
  perform app.audit('price.request', 'price_requests', v::text, app.my_branch(), null, jsonb_build_object('price_kobo', p_price_kobo), p_reason);
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.request_refund(p_sale_id uuid, p_amount_kobo bigint, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.request_sale_correction(p_sale_id uuid, p_reason text, p_quantity numeric DEFAULT NULL::numeric, p_payments jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.request_stock_adjustment(p_tank_id uuid, p_change numeric, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tk tanks%rowtype; v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can request an adjustment'; end if;
  select * into tk from tanks where id = p_tank_id and branch_id = app.my_branch();
  if not found then raise exception 'Tank not found in your branch'; end if;
  if p_change is null or p_change = 0 or abs(p_change) > 10000000 then raise exception 'Enter a non-zero adjustment'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason for the request'; end if;
  if exists (select 1 from stock_adjustments where tank_id = tk.id and status = 'requested') then
    raise exception 'There is already a matching pending request';
  end if;
  insert into stock_adjustments(tank_id, branch_id, quantity_change, reason, requested_by)
  values (tk.id, tk.branch_id, p_change, trim(p_reason), auth.uid()) returning id into v;
  perform app.audit('stock.adjust_request', 'stock_adjustments', v::text, tk.branch_id, null, jsonb_build_object('change', p_change), p_reason);
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.reset_staff_password(p_user_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t profiles%rowtype; b bytea := gen_random_bytes(12); v_pass text := ''; v_me text := coalesce(app.my_role(), '');
begin
  if v_me not in ('manager','it_admin','owner') then raise exception 'You cannot reset a password'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  t := (select x from profiles x where x.user_id = p_user_id);
  if t.user_id is null or t.role = 'owner'
     or (v_me = 'it_admin' and t.role not in ('attendant','manager'))
     or (v_me = 'manager' and (t.role <> 'attendant' or t.branch_id is distinct from app.my_branch())) then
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
  if v_me = 'it_admin' then
    perform app.notify(array['owner'], t.branch_id, 'password_reset_by_it', jsonb_build_object('user_id', t.user_id, 'name', t.full_name, 'role', t.role));
  end if;
  perform app.audit('password.reset', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'full_name', t.full_name, 'temporary_password', v_pass);
end $function$
;

CREATE OR REPLACE FUNCTION public.resolve_outlet_issue(p_fault_id uuid, p_replacement_outlet_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare f outlet_faults%rowtype; o outlets%rowtype; r outlets%rowtype; v_att uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can resolve outlet issues'; end if;
  if length(trim(coalesce(p_note,''))) < 3 then raise exception 'Enter a handover or resolution note'; end if;
  select * into f from outlet_faults where id = p_fault_id and status = 'reported';
  if not found then raise exception 'This report was already resolved'; end if;
  select * into o from outlets where id = f.outlet_id and branch_id = app.my_branch();
  if not found then raise exception 'Outlet not found in your branch'; end if;
  if p_replacement_outlet_id is null then
    update outlets set status = 'active' where id = o.id;
    update outlet_faults set status = 'cleared', cleared_by = auth.uid(), cleared_at = now() where id = f.id;
    perform app.audit('outlet.clear_fault', 'outlets', o.id::text, o.branch_id, null, null, p_note);
    return jsonb_build_object('fault_id', f.id, 'status', 'cleared');
  end if;
  select * into r from outlets where id = p_replacement_outlet_id and branch_id = app.my_branch();
  if not found or r.status <> 'active' or r.assigned_to is not null
     or exists (select 1 from shift_assignments where outlet_id = r.id and status in ('assigned','opening_submitted','opening_verified'))
     or exists (select 1 from outlet_faults where outlet_id = r.id and status = 'reported') then
    raise exception 'The replacement outlet is not available';
  end if;
  v_att := coalesce(o.assigned_to, f.reported_by);
  update outlets set status = 'out_of_service', assigned_to = null where id = o.id;
  update outlets set assigned_to = v_att where id = r.id;
  update shift_assignments set status = 'interrupted' where outlet_id = o.id and attendant_id = v_att
     and status in ('assigned','opening_submitted','opening_verified');
  update outlet_faults set status = 'reassigned' where id = f.id;
  perform app.audit('assignment.reassign', 'outlets', r.id::text, o.branch_id, jsonb_build_object('from', o.id), jsonb_build_object('to', r.id), p_note);
  return jsonb_build_object('fault_id', f.id, 'status', 'reassigned', 'replacement_outlet_id', r.id, 'attendant_id', v_att);
end $function$
;

CREATE OR REPLACE FUNCTION public.review_attendant(p_user_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.review_close(p_shift_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sh shifts%rowtype; rec jsonb; i jsonb;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can review a shift close'; end if;
  if p_decision not in ('approve','exception') then raise exception 'Decision must be approve or exception'; end if;
  select * into sh from shifts where id = p_shift_id and branch_id = app.my_branch();
  if not found then raise exception 'Shift not found in your branch'; end if;
  if sh.status not in ('submitted','provisional','reopened') then raise exception 'This shift is not waiting for review'; end if;
  rec := app.reconcile(p_shift_id);
  if exists (select 1 from jsonb_array_elements(rec->'issues') x where x->>'kind' = 'not_closed') then
    raise exception 'Not all outlets have been closed yet';
  end if;
  if p_decision = 'approve' then
    if not (rec->>'clean')::boolean then raise exception 'The shift has unresolved differences. Record them as an exception instead'; end if;
    update shifts set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = sh.id;
    update shift_assignments set status = 'closed' where shift_id = sh.id and status = 'closing_submitted';
    perform app.audit('shift.approve', 'shifts', sh.id::text, sh.branch_id, null, null, p_note);
    return jsonb_build_object('shift_id', sh.id, 'status', 'approved');
  end if;
  if length(trim(coalesce(p_note,''))) < 5 then raise exception 'Explain the differences in the note'; end if;
  for i in select * from jsonb_array_elements(rec->'issues') loop
    if not exists (select 1 from exceptions where shift_id = sh.id and kind = i->>'kind' and status = 'open') then
      insert into exceptions(shift_id, branch_id, kind, detail, reason, raised_by)
      values (sh.id, sh.branch_id, i->>'kind', i->'detail', p_note, auth.uid());
    end if;
  end loop;
  update shifts set status = 'provisional' where id = sh.id;
  perform app.audit('shift.exception', 'shifts', sh.id::text, sh.branch_id, null, jsonb_build_object('issues', rec->'issues'), p_note);
  return jsonb_build_object('shift_id', sh.id, 'status', 'provisional', 'issues', rec->'issues');
end $function$
;

CREATE OR REPLACE FUNCTION public.shift_reconciliation(p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sh shifts%rowtype;
begin
  select * into sh from shifts where id = p_shift_id;
  if not found then raise exception 'Shift not found'; end if;
  if (app.my_role() = 'owner' or (app.my_role() = 'manager' and sh.branch_id = app.my_branch())) is not true then raise exception 'Not allowed'; end if;
  return app.reconcile(p_shift_id) || jsonb_build_object('status', sh.status);
end $function$
;

CREATE OR REPLACE FUNCTION public.start_my_shift(p_outlet_id uuid, p_reading numeric, p_photo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o outlets%rowtype; v_shift uuid; v_asg uuid; v_expected numeric;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only attendants can start a shift'; end if;
  select * into o from outlets where id = p_outlet_id and assigned_to = auth.uid();
  if not found then raise exception 'This outlet is not assigned to you'; end if;
  if o.status <> 'active' or exists (select 1 from outlet_faults where outlet_id = o.id and status = 'reported') then
    raise exception 'This outlet is on hold';
  end if;
  if exists (select 1 from shift_assignments where attendant_id = auth.uid() and status in ('assigned','opening_submitted','opening_verified')) then
    raise exception 'You already have a shift in progress';
  end if;
  if p_reading is null or p_reading < 0 then raise exception 'Enter a valid meter reading'; end if;
  select coalesce((select x.closing_reading from shift_assignments x where x.outlet_id = o.id and x.closing_reading is not null
                    order by x.closing_submitted_at desc limit 1), o.initial_reading) into v_expected;
  insert into shifts(branch_id, business_date, label, created_by)
  values (o.branch_id, (now() at time zone 'Africa/Lagos')::date, 'S-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8), auth.uid())
  returning id into v_shift;
  insert into shift_assignments(shift_id, outlet_id, attendant_id, status, opening_reading, opening_photo)
  values (v_shift, o.id, auth.uid(), 'opening_submitted', p_reading, p_photo) returning id into v_asg;
  perform app.audit('assignment.opening_submitted', 'shift_assignments', v_asg::text, o.branch_id, null,
                    jsonb_build_object('reading', p_reading, 'expected_opening', v_expected, 'gap', p_reading - v_expected));
  return jsonb_build_object('assignment_id', v_asg, 'shift_id', v_shift, 'status', 'opening_submitted',
                            'expected_opening', v_expected, 'gap', p_reading - v_expected);
end $function$
;

CREATE OR REPLACE FUNCTION public.submit_close(p_assignment_id uuid, p_closing_reading numeric, p_cash_declared_kobo bigint, p_photo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; sh shifts%rowtype;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only attendants submit closing readings'; end if;
  select * into a from shift_assignments where id = p_assignment_id and attendant_id = auth.uid();
  if not found then raise exception 'Assignment not found'; end if;
  if a.status <> 'opening_verified' then raise exception 'This outlet cannot be closed in its current state'; end if;
  if p_closing_reading is null or p_closing_reading < a.opening_reading then raise exception 'Closing reading cannot be lower than the opening reading'; end if;
  if p_cash_declared_kobo is null or p_cash_declared_kobo < 0 then raise exception 'Enter the cash counted'; end if;
  update shift_assignments set status = 'closing_submitted', closing_reading = p_closing_reading, closing_photo = p_photo,
         cash_declared_kobo = p_cash_declared_kobo, closing_submitted_at = now() where id = a.id;
  select * into sh from shifts where id = a.shift_id;
  if sh.status in ('open','reopened') and not exists (
       select 1 from shift_assignments where shift_id = sh.id and status in ('assigned','opening_submitted','opening_verified')) then
    update shifts set status = 'submitted' where id = sh.id;
  end if;
  perform app.audit('assignment.closing_submitted', 'shift_assignments', a.id::text, sh.branch_id, null,
                    jsonb_build_object('closing_reading', p_closing_reading, 'cash_declared_kobo', p_cash_declared_kobo));
  return jsonb_build_object('id', a.id, 'status', 'closing_submitted');
end $function$
;

CREATE OR REPLACE FUNCTION public.submit_opening_reading(p_assignment_id uuid, p_reading numeric, p_photo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; v_branch uuid; v_expected numeric;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only attendants submit opening readings'; end if;
  select * into a from shift_assignments where id = p_assignment_id and attendant_id = auth.uid();
  if not found then raise exception 'Assignment not found'; end if;
  if a.status <> 'assigned' then raise exception 'The opening reading was already submitted'; end if;
  if p_reading is null or p_reading < 0 then raise exception 'Enter a valid meter reading'; end if;
  -- meter continuity: the opening reading should equal the last closing reading on this outlet
  select coalesce((select x.closing_reading from shift_assignments x
                    where x.outlet_id = a.outlet_id and x.closing_reading is not null and x.id <> a.id
                    order by x.closing_submitted_at desc limit 1),
                  (select initial_reading from outlets where id = a.outlet_id)) into v_expected;
  update shift_assignments set opening_reading = p_reading, opening_photo = p_photo, status = 'opening_submitted' where id = a.id;
  select branch_id into v_branch from shifts where id = a.shift_id;
  perform app.audit('assignment.opening_submitted', 'shift_assignments', a.id::text, v_branch, null,
                    jsonb_build_object('reading', p_reading, 'expected_opening', v_expected, 'gap', p_reading - v_expected));
  return jsonb_build_object('id', a.id, 'status', 'opening_submitted', 'expected_opening', v_expected, 'gap', p_reading - v_expected);
end $function$
;

CREATE OR REPLACE FUNCTION public.submit_sale(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := auth.uid();
  v_id uuid; v_aid uuid; v_pvid uuid; v_qty numeric; v_total bigint; v_cap timestamptz; v_pay jsonb; v_sum bigint;
  a shift_assignments%rowtype; sh shifts%rowtype; o outlets%rowtype; pr products%rowtype; pv price_versions%rowtype;
  ex sales%rowtype; v_latest uuid; v_reasons text[] := '{}'; v_status text; v_reason text; v_ins uuid;
begin
  if app.my_role() is distinct from 'attendant' then raise exception 'Only attendants can record sales'; end if;
  begin
    v_id := (p->>'id')::uuid; v_aid := (p->>'assignment_id')::uuid; v_pvid := (p->>'price_version_id')::uuid;
    v_qty := (p->>'quantity')::numeric; v_total := (p->>'total_kobo')::bigint; v_cap := (p->>'captured_at')::timestamptz;
    v_pay := p->'payments';
    select coalesce(sum((x->>'amount_kobo')::bigint), 0) into v_sum from jsonb_array_elements(v_pay) x;
  exception when others then
    return jsonb_build_object('id', p->>'id', 'status', 'rejected', 'reason', 'invalid_payload');
  end;

  select * into ex from sales where id = v_id;
  if found then
    if ex.attendant_id <> uid then raise exception 'This sale belongs to another user'; end if;
    return jsonb_build_object('id', ex.id, 'status', ex.status, 'reason', ex.review_reason, 'server_received_at', ex.received_at, 'duplicate', true);
  end if;

  select * into a from shift_assignments where id = v_aid;
  if not found or a.attendant_id <> uid then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'no_valid_assignment');
  end if;
  if v_qty is null or v_qty <= 0 or v_total is null or v_total <= 0 or v_cap is null
     or jsonb_typeof(v_pay) is distinct from 'array' or jsonb_array_length(v_pay) = 0 then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'invalid_payload');
  end if;
  if exists (select 1 from jsonb_array_elements(v_pay) x where (x->>'method') not in ('cash','transfer','pos') or (x->>'amount_kobo')::bigint <= 0) then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'invalid_payment');
  end if;
  if v_sum <> v_total then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'payments_do_not_add_up');
  end if;

  select * into sh from shifts where id = a.shift_id;
  select * into o from outlets where id = a.outlet_id;
  select * into pr from products where id = o.product_id;
  select * into pv from price_versions where id = v_pvid and branch_id = sh.branch_id and product_id = o.product_id;
  if not found then
    return jsonb_build_object('id', v_id, 'status', 'rejected', 'reason', 'invalid_price_version');
  end if;

  if a.status in ('assigned','opening_submitted') then v_reasons := array_append(v_reasons, 'opening_not_verified');
  elsif a.status <> 'opening_verified' then v_reasons := array_append(v_reasons, 'assignment_not_open'); end if;
  if o.status <> 'active' then v_reasons := array_append(v_reasons, 'outlet_on_hold'); end if;
  select id into v_latest from price_versions
   where branch_id = sh.branch_id and product_id = o.product_id and effective_from <= v_cap
   order by effective_from desc limit 1;
  if v_latest is distinct from pv.id then v_reasons := array_append(v_reasons, 'price_changed'); end if;
  if abs(round(v_qty * pv.unit_price_kobo) - v_total) > 100 then v_reasons := array_append(v_reasons, 'total_mismatch'); end if;
  if v_cap > now() + interval '10 minutes' then v_reasons := array_append(v_reasons, 'device_clock_ahead'); end if;

  v_reason := nullif(array_to_string(v_reasons, ','), '');
  v_status := case when v_reason is null then 'synced' else 'needs_review' end;

  insert into sales(id, shift_id, assignment_id, branch_id, outlet_id, product_id, attendant_id, quantity, unit,
                    unit_price_kobo, price_version_id, total_kobo, captured_at, status, review_reason)
  values (v_id, sh.id, a.id, sh.branch_id, o.id, o.product_id, uid, v_qty, pr.unit, pv.unit_price_kobo, pv.id, v_total, v_cap, v_status, v_reason)
  on conflict (id) do nothing returning id into v_ins;
  if v_ins is null then
    select * into ex from sales where id = v_id;
    return jsonb_build_object('id', ex.id, 'status', ex.status, 'reason', ex.review_reason, 'server_received_at', ex.received_at, 'duplicate', true);
  end if;

  insert into sale_payments(sale_id, branch_id, attendant_id, method, amount_kobo, reference)
  select v_id, sh.branch_id, uid, x->>'method', (x->>'amount_kobo')::bigint, x->>'reference' from jsonb_array_elements(v_pay) x;

  if sh.status = 'approved' then
    update shifts set status = 'reopened', approved_by = null, approved_at = null where id = sh.id;
    perform app.audit('shift.reopened', 'shifts', sh.id::text, sh.branch_id, null, null, 'Late sale received');
  end if;
  perform app.audit('sale.submit', 'sales', v_id::text, sh.branch_id, null, jsonb_build_object('status', v_status, 'reason', v_reason), null, v_cap);
  return jsonb_build_object('id', v_id, 'status', v_status, 'reason', v_reason, 'server_received_at', now());
end $function$
;

CREATE OR REPLACE FUNCTION public.unassign_attendant(p_outlet_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o outlets%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can unassign outlets'; end if;
  select * into o from outlets where id = p_outlet_id and branch_id = app.my_branch();
  if not found then raise exception 'Outlet not found in your branch'; end if;
  if exists (select 1 from shift_assignments where outlet_id = o.id and status in ('assigned','opening_submitted','opening_verified')) then
    raise exception 'The attendant has a shift in progress on this outlet';
  end if;
  update outlets set assigned_to = null where id = o.id;
  perform app.audit('outlet.unassign', 'outlets', o.id::text, o.branch_id);
  return jsonb_build_object('outlet_id', o.id, 'assigned_to', null);
end $function$
;

CREATE OR REPLACE FUNCTION public.update_branch(p_branch_id uuid, p_name text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.update_it_incident(p_id uuid, p_status text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare i it_incidents%rowtype;
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can update incidents'; end if;
  if p_status not in ('investigating','resolved') or length(trim(coalesce(p_note,''))) < 3 then raise exception 'Choose a valid status and enter a note'; end if;
  select * into i from it_incidents where id = p_id;
  if not found then raise exception 'Incident not found'; end if;
  update it_incidents set status = p_status, resolution = trim(p_note), updated_at = now() where id = i.id;
  perform app.audit('it.incident_update', 'it_incidents', i.id::text, i.branch_id, null, jsonb_build_object('status', p_status), p_note);
  return jsonb_build_object('id', i.id, 'status', p_status);
end $function$
;

CREATE OR REPLACE FUNCTION public.verify_opening(p_assignment_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a shift_assignments%rowtype; v_new text;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can verify readings'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject'; end if;
  select a2.* into a from shift_assignments a2 join shifts s on s.id = a2.shift_id
   where a2.id = p_assignment_id and s.branch_id = app.my_branch();
  if not found then raise exception 'Assignment not found in your branch'; end if;
  if a.status <> 'opening_submitted' then raise exception 'There is no opening reading waiting for verification'; end if;
  if p_decision = 'approve' then
    update shift_assignments set status = 'opening_verified', opening_verified_by = auth.uid(), opening_verified_at = now() where id = a.id;
    v_new := 'opening_verified';
  else
    update shift_assignments set status = 'assigned', opening_reading = null, opening_photo = null where id = a.id;
    v_new := 'assigned';
  end if;
  perform app.audit('assignment.opening_' || p_decision, 'shift_assignments', a.id::text, app.my_branch(),
                    jsonb_build_object('reading', a.opening_reading), jsonb_build_object('status', v_new), p_note);
  return jsonb_build_object('id', a.id, 'status', v_new);
end $function$
;

CREATE OR REPLACE FUNCTION public.verify_payment(p_payment_id uuid, p_result text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pm sale_payments%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can verify payments'; end if;
  if p_result not in ('verified','pending','failed') then raise exception 'Result must be verified, pending or failed'; end if;
  select * into pm from sale_payments where id = p_payment_id and branch_id = app.my_branch();
  if not found then raise exception 'Payment not found in your branch'; end if;
  update sale_payments set status = p_result, verified_by = auth.uid(), verified_at = now() where id = pm.id;
  perform app.audit('payment.verify', 'sale_payments', pm.id::text, pm.branch_id, jsonb_build_object('status', pm.status), jsonb_build_object('status', p_result));
  return jsonb_build_object('id', pm.id, 'status', p_result);
end $function$
;

alter table login.refresh_tokens add constraint refresh_tokens_pkey PRIMARY KEY (id);

alter table login.refresh_tokens add constraint refresh_tokens_token_hash_key UNIQUE (token_hash);

alter table login.tokens add constraint tokens_pkey PRIMARY KEY (id);

alter table login.tokens add constraint tokens_purpose_check CHECK ((purpose = 'reset'::text));

alter table login.tokens add constraint tokens_token_hash_key UNIQUE (token_hash);

alter table login.users add constraint users_email_check CHECK ((email = lower(email)));

alter table login.users add constraint users_email_key UNIQUE (email);

alter table login.users add constraint users_pkey PRIMARY KEY (id);

alter table public.access_requests add constraint access_requests_pkey PRIMARY KEY (id);

alter table public.access_requests add constraint access_requests_status_check CHECK ((status = ANY (ARRAY['new'::text, 'pending_approval'::text, 'approved'::text, 'rejected'::text, 'invited'::text, 'legacy'::text])));

alter table public.attachments add constraint attachments_pkey PRIMARY KEY (id);

alter table public.audit_log add constraint audit_log_pkey PRIMARY KEY (id);

alter table public.branches add constraint branches_name_key UNIQUE (name);

alter table public.branches add constraint branches_pkey PRIMARY KEY (id);

alter table public.branches add constraint branches_status_check CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text])));

alter table public.corrections add constraint corrections_pkey PRIMARY KEY (id);

alter table public.corrections add constraint corrections_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'rejected'::text])));

alter table public.corrections add constraint corrections_type_check CHECK ((type = ANY (ARRAY['correction'::text, 'refund'::text])));

alter table public.deliveries add constraint deliveries_declared_qty_real_number CHECK ((declared_qty <> 'NaN'::numeric));

alter table public.deliveries add constraint deliveries_measured_qty_real_number CHECK ((measured_qty <> 'NaN'::numeric));

alter table public.deliveries add constraint deliveries_pkey PRIMARY KEY (id);

alter table public.deliveries add constraint deliveries_verification_check CHECK ((verification = ANY (ARRAY['measured'::text, 'document_based'::text])));

alter table public.devices add constraint devices_pkey PRIMARY KEY (id);

alter table public.devices add constraint devices_user_id_device_label_key UNIQUE (user_id, device_label);

alter table public.error_log add constraint error_log_pkey PRIMARY KEY (id);

alter table public.error_log add constraint error_log_status_check CHECK ((status = ANY (ARRAY['new'::text, 'fixed'::text])));

alter table public.exceptions add constraint exceptions_kind_check CHECK ((kind = ANY (ARRAY['quantity'::text, 'cash'::text, 'payment'::text, 'sales_review'::text, 'stock'::text])));

alter table public.exceptions add constraint exceptions_pkey PRIMARY KEY (id);

alter table public.exceptions add constraint exceptions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'accepted'::text, 'resolved'::text])));

alter table public.held_sales add constraint held_sales_pkey PRIMARY KEY (id);

alter table public.held_sales add constraint held_sales_status_check CHECK ((status = ANY (ARRAY['held'::text, 'accepted'::text, 'rejected'::text])));

alter table public.it_incidents add constraint it_incidents_pkey PRIMARY KEY (id);

alter table public.it_incidents add constraint it_incidents_status_check CHECK ((status = ANY (ARRAY['open'::text, 'investigating'::text, 'resolved'::text])));

alter table public.notifications add constraint notifications_channel_check CHECK ((channel = ANY (ARRAY['in_app'::text, 'sms'::text, 'email'::text])));

alter table public.notifications add constraint notifications_pkey PRIMARY KEY (id);

alter table public.notifications add constraint notifications_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text, 'read'::text])));

alter table public.outlet_faults add constraint outlet_faults_pkey PRIMARY KEY (id);

alter table public.outlet_faults add constraint outlet_faults_status_check CHECK ((status = ANY (ARRAY['reported'::text, 'reassigned'::text, 'cleared'::text])));

alter table public.outlet_requests add constraint outlet_requests_pkey PRIMARY KEY (id);

alter table public.outlet_requests add constraint outlet_requests_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'declined'::text, 'registered'::text])));

alter table public.outlets add constraint outlets_branch_id_identifier_key UNIQUE (branch_id, identifier);

alter table public.outlets add constraint outlets_initial_reading_real_number CHECK ((initial_reading <> 'NaN'::numeric));

alter table public.outlets add constraint outlets_pkey PRIMARY KEY (id);

alter table public.outlets add constraint outlets_status_check CHECK ((status = ANY (ARRAY['active'::text, 'faulty'::text, 'out_of_service'::text, 'decommissioned'::text])));

alter table public.price_requests add constraint price_requests_pkey PRIMARY KEY (id);

alter table public.price_requests add constraint price_requests_proposed_price_kobo_check CHECK ((proposed_price_kobo > 0));

alter table public.price_requests add constraint price_requests_status_check CHECK ((status = ANY (ARRAY['submitted'::text, 'approved'::text, 'declined'::text])));

alter table public.price_versions add constraint price_versions_pkey PRIMARY KEY (id);

alter table public.price_versions add constraint price_versions_unit_price_kobo_check CHECK ((unit_price_kobo > 0));

alter table public.products add constraint products_name_key UNIQUE (name);

alter table public.products add constraint products_pkey PRIMARY KEY (id);

alter table public.products add constraint products_unit_check CHECK ((unit = ANY (ARRAY['litre'::text, 'kg'::text])));

alter table public.profiles add constraint profiles_check CHECK ((((role = ANY (ARRAY['manager'::text, 'attendant'::text])) AND (branch_id IS NOT NULL)) OR (role = ANY (ARRAY['owner'::text, 'it_admin'::text]))));

alter table public.profiles add constraint profiles_pkey PRIMARY KEY (user_id);

alter table public.profiles add constraint profiles_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'it_admin'::text, 'manager'::text, 'attendant'::text])));

alter table public.profiles add constraint profiles_status_check CHECK ((status = ANY (ARRAY['pending_approval'::text, 'active'::text, 'rejected'::text, 'disabled'::text, 'invited'::text])));

alter table public.sale_payments add constraint sale_payments_amount_kobo_check CHECK ((amount_kobo <> 0));

alter table public.sale_payments add constraint sale_payments_method_check CHECK ((method = ANY (ARRAY['cash'::text, 'transfer'::text, 'pos'::text, 'office_cash'::text])));

alter table public.sale_payments add constraint sale_payments_pkey PRIMARY KEY (id);

alter table public.sale_payments add constraint sale_payments_status_check CHECK ((status = ANY (ARRAY['recorded'::text, 'verified'::text, 'pending'::text, 'failed'::text])));

alter table public.sales add constraint sales_kind_check CHECK ((((kind = 'sale'::text) AND (quantity > (0)::numeric) AND (total_kobo > 0) AND (corrects_sale_id IS NULL)) OR ((kind = ANY (ARRAY['correction'::text, 'refund'::text])) AND (corrects_sale_id IS NOT NULL))));

alter table public.sales add constraint sales_pkey PRIMARY KEY (id);

alter table public.sales add constraint sales_quantity_real_number CHECK ((quantity <> 'NaN'::numeric));

alter table public.sales add constraint sales_status_check CHECK ((status = ANY (ARRAY['synced'::text, 'needs_review'::text])));

alter table public.shift_assignments add constraint shift_assignments_cash_declared_kobo_check CHECK ((cash_declared_kobo >= 0));

alter table public.shift_assignments add constraint shift_assignments_closing_reading_real_number CHECK ((closing_reading <> 'NaN'::numeric));

alter table public.shift_assignments add constraint shift_assignments_opening_reading_real_number CHECK ((opening_reading <> 'NaN'::numeric));

alter table public.shift_assignments add constraint shift_assignments_pkey PRIMARY KEY (id);

alter table public.shift_assignments add constraint shift_assignments_status_check CHECK ((status = ANY (ARRAY['assigned'::text, 'opening_submitted'::text, 'opening_verified'::text, 'closing_submitted'::text, 'closed'::text, 'interrupted'::text])));

alter table public.shifts add constraint shifts_branch_id_business_date_label_key UNIQUE (branch_id, business_date, label);

alter table public.shifts add constraint shifts_pkey PRIMARY KEY (id);

alter table public.shifts add constraint shifts_status_check CHECK ((status = ANY (ARRAY['open'::text, 'submitted'::text, 'provisional'::text, 'approved'::text, 'reopened'::text])));

alter table public.stock_adjustments add constraint stock_adjustments_pkey PRIMARY KEY (id);

alter table public.stock_adjustments add constraint stock_adjustments_quantity_change_real_number CHECK ((quantity_change <> 'NaN'::numeric));

alter table public.stock_adjustments add constraint stock_adjustments_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'declined'::text])));

alter table public.stock_checks add constraint stock_checks_measured_qty_real_number CHECK ((measured_qty <> 'NaN'::numeric));

alter table public.stock_checks add constraint stock_checks_pkey PRIMARY KEY (id);

alter table public.tanks add constraint tanks_branch_id_label_key UNIQUE (branch_id, label);

alter table public.tanks add constraint tanks_capacity_real_number CHECK ((capacity <> 'NaN'::numeric));

alter table public.tanks add constraint tanks_low_stock_limit_real_number CHECK ((low_stock_limit <> 'NaN'::numeric));

alter table public.tanks add constraint tanks_pkey PRIMARY KEY (id);

alter table login.refresh_tokens add constraint refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES login.users(id) ON DELETE CASCADE;

alter table login.tokens add constraint tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES login.users(id) ON DELETE CASCADE;

alter table public.access_requests add constraint access_requests_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.access_requests add constraint access_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(user_id);

alter table public.access_requests add constraint access_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

alter table public.attachments add constraint attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES profiles(user_id);

alter table public.corrections add constraint corrections_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(user_id);

alter table public.corrections add constraint corrections_original_sale_id_fkey FOREIGN KEY (original_sale_id) REFERENCES sales(id);

alter table public.corrections add constraint corrections_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES profiles(user_id);

alter table public.corrections add constraint corrections_reversal_sale_id_fkey FOREIGN KEY (reversal_sale_id) REFERENCES sales(id);

alter table public.deliveries add constraint deliveries_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.deliveries add constraint deliveries_posted_by_fkey FOREIGN KEY (posted_by) REFERENCES profiles(user_id);

alter table public.deliveries add constraint deliveries_tank_id_fkey FOREIGN KEY (tank_id) REFERENCES tanks(id);

alter table public.devices add constraint devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(user_id);

alter table public.exceptions add constraint exceptions_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES profiles(user_id);

alter table public.exceptions add constraint exceptions_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.exceptions add constraint exceptions_raised_by_fkey FOREIGN KEY (raised_by) REFERENCES profiles(user_id);

alter table public.exceptions add constraint exceptions_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES shifts(id);

alter table public.held_sales add constraint held_sales_attendant_id_fkey FOREIGN KEY (attendant_id) REFERENCES profiles(user_id);

alter table public.held_sales add constraint held_sales_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.held_sales add constraint held_sales_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(user_id);

alter table public.it_incidents add constraint it_incidents_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.it_incidents add constraint it_incidents_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id);

alter table public.notifications add constraint notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(user_id);

alter table public.outlet_faults add constraint outlet_faults_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES shift_assignments(id);

alter table public.outlet_faults add constraint outlet_faults_cleared_by_fkey FOREIGN KEY (cleared_by) REFERENCES profiles(user_id);

alter table public.outlet_faults add constraint outlet_faults_outlet_id_fkey FOREIGN KEY (outlet_id) REFERENCES outlets(id);

alter table public.outlet_faults add constraint outlet_faults_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES profiles(user_id);

alter table public.outlet_requests add constraint outlet_requests_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.outlet_requests add constraint outlet_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(user_id);

alter table public.outlet_requests add constraint outlet_requests_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

alter table public.outlet_requests add constraint outlet_requests_registered_by_fkey FOREIGN KEY (registered_by) REFERENCES profiles(user_id);

alter table public.outlet_requests add constraint outlet_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES profiles(user_id);

alter table public.outlet_requests add constraint outlet_requests_tank_id_fkey FOREIGN KEY (tank_id) REFERENCES tanks(id);

alter table public.outlets add constraint outlets_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES profiles(user_id);

alter table public.outlets add constraint outlets_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.outlets add constraint outlets_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id);

alter table public.outlets add constraint outlets_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

alter table public.outlets add constraint outlets_registered_by_fkey FOREIGN KEY (registered_by) REFERENCES profiles(user_id);

alter table public.outlets add constraint outlets_request_id_fkey FOREIGN KEY (request_id) REFERENCES outlet_requests(id);

alter table public.outlets add constraint outlets_tank_id_fkey FOREIGN KEY (tank_id) REFERENCES tanks(id);

alter table public.price_requests add constraint price_requests_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.price_requests add constraint price_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(user_id);

alter table public.price_requests add constraint price_requests_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

alter table public.price_requests add constraint price_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES profiles(user_id);

alter table public.price_versions add constraint price_versions_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES profiles(user_id);

alter table public.price_versions add constraint price_versions_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.price_versions add constraint price_versions_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

alter table public.price_versions add constraint price_versions_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES profiles(user_id);

alter table public.profiles add constraint profiles_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.profiles add constraint profiles_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES profiles(user_id);

alter table public.profiles add constraint profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES login.users(id) NOT VALID;

alter table public.sale_payments add constraint sale_payments_attendant_id_fkey FOREIGN KEY (attendant_id) REFERENCES profiles(user_id);

alter table public.sale_payments add constraint sale_payments_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.sale_payments add constraint sale_payments_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES sales(id);

alter table public.sale_payments add constraint sale_payments_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES profiles(user_id);

alter table public.sales add constraint sales_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES shift_assignments(id);

alter table public.sales add constraint sales_attendant_id_fkey FOREIGN KEY (attendant_id) REFERENCES profiles(user_id);

alter table public.sales add constraint sales_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.sales add constraint sales_corrects_sale_id_fkey FOREIGN KEY (corrects_sale_id) REFERENCES sales(id);

alter table public.sales add constraint sales_outlet_id_fkey FOREIGN KEY (outlet_id) REFERENCES outlets(id);

alter table public.sales add constraint sales_price_version_id_fkey FOREIGN KEY (price_version_id) REFERENCES price_versions(id);

alter table public.sales add constraint sales_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

alter table public.sales add constraint sales_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES shifts(id);

alter table public.shift_assignments add constraint shift_assignments_attendant_id_fkey FOREIGN KEY (attendant_id) REFERENCES profiles(user_id);

alter table public.shift_assignments add constraint shift_assignments_opening_verified_by_fkey FOREIGN KEY (opening_verified_by) REFERENCES profiles(user_id);

alter table public.shift_assignments add constraint shift_assignments_outlet_id_fkey FOREIGN KEY (outlet_id) REFERENCES outlets(id);

alter table public.shift_assignments add constraint shift_assignments_replaced_by_assignment_id_fkey FOREIGN KEY (replaced_by_assignment_id) REFERENCES shift_assignments(id);

alter table public.shift_assignments add constraint shift_assignments_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES shifts(id);

alter table public.shifts add constraint shifts_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES profiles(user_id);

alter table public.shifts add constraint shifts_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.shifts add constraint shifts_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id);

alter table public.stock_adjustments add constraint stock_adjustments_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES profiles(user_id);

alter table public.stock_adjustments add constraint stock_adjustments_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.stock_adjustments add constraint stock_adjustments_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES profiles(user_id);

alter table public.stock_adjustments add constraint stock_adjustments_tank_id_fkey FOREIGN KEY (tank_id) REFERENCES tanks(id);

alter table public.stock_checks add constraint stock_checks_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.stock_checks add constraint stock_checks_taken_by_fkey FOREIGN KEY (taken_by) REFERENCES profiles(user_id);

alter table public.stock_checks add constraint stock_checks_tank_id_fkey FOREIGN KEY (tank_id) REFERENCES tanks(id);

alter table public.tanks add constraint tanks_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

alter table public.tanks add constraint tanks_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id);

CREATE INDEX refresh_tokens_family ON login.refresh_tokens USING btree (family);

CREATE INDEX refresh_tokens_user ON login.refresh_tokens USING btree (user_id);

CREATE UNIQUE INDEX access_requests_user_id_unique ON public.access_requests USING btree (user_id) WHERE (user_id IS NOT NULL);

CREATE INDEX audit_log_branch_id_server_time_idx ON public.audit_log USING btree (branch_id, server_time DESC);

CREATE INDEX audit_time ON public.audit_log USING btree (server_time DESC);

CREATE INDEX deliveries_tank ON public.deliveries USING btree (tank_id);

CREATE INDEX exceptions_branch ON public.exceptions USING btree (branch_id);

CREATE INDEX notifications_user ON public.notifications USING btree (user_id);

CREATE INDEX outlets_tank ON public.outlets USING btree (tank_id);

CREATE INDEX price_versions_branch_id_product_id_effective_from_idx ON public.price_versions USING btree (branch_id, product_id, effective_from DESC);

CREATE INDEX profiles_branch ON public.profiles USING btree (branch_id);

CREATE INDEX payments_attendant ON public.sale_payments USING btree (attendant_id);

CREATE INDEX payments_branch ON public.sale_payments USING btree (branch_id);

CREATE INDEX sale_payments_sale_id_idx ON public.sale_payments USING btree (sale_id);

CREATE INDEX sales_assignment_id_idx ON public.sales USING btree (assignment_id);

CREATE INDEX sales_attendant_time ON public.sales USING btree (attendant_id, captured_at DESC);

CREATE INDEX sales_branch_id_captured_at_idx ON public.sales USING btree (branch_id, captured_at);

CREATE INDEX sales_corrects ON public.sales USING btree (corrects_sale_id);

CREATE INDEX sales_outlet ON public.sales USING btree (outlet_id) INCLUDE (quantity);

CREATE INDEX sales_shift ON public.sales USING btree (shift_id) INCLUDE (branch_id, product_id, total_kobo, quantity);

CREATE INDEX sales_time ON public.sales USING btree (captured_at DESC);

CREATE INDEX assignments_attendant ON public.shift_assignments USING btree (attendant_id);

CREATE INDEX assignments_shift ON public.shift_assignments USING btree (shift_id);

CREATE UNIQUE INDEX one_active_assignment_per_outlet ON public.shift_assignments USING btree (outlet_id) WHERE (status = ANY (ARRAY['assigned'::text, 'opening_submitted'::text, 'opening_verified'::text]));

CREATE INDEX shifts_date ON public.shifts USING btree (business_date);

CREATE INDEX adjustments_tank ON public.stock_adjustments USING btree (tank_id);

CREATE INDEX checks_tank ON public.stock_checks USING btree (tank_id);

alter table login.refresh_tokens enable row level security;

alter table login.tokens enable row level security;

alter table login.users enable row level security;

alter table public.access_requests enable row level security;

alter table public.attachments enable row level security;

alter table public.audit_log enable row level security;

alter table public.branches enable row level security;

alter table public.corrections enable row level security;

alter table public.deliveries enable row level security;

alter table public.devices enable row level security;

alter table public.error_log enable row level security;

alter table public.exceptions enable row level security;

alter table public.held_sales enable row level security;

alter table public.it_incidents enable row level security;

alter table public.notifications enable row level security;

alter table public.outlet_faults enable row level security;

alter table public.outlet_requests enable row level security;

alter table public.outlets enable row level security;

alter table public.price_requests enable row level security;

alter table public.price_versions enable row level security;

alter table public.products enable row level security;

alter table public.profiles enable row level security;

alter table public.sale_payments enable row level security;

alter table public.sales enable row level security;

alter table public.shift_assignments enable row level security;

alter table public.shifts enable row level security;

alter table public.stock_adjustments enable row level security;

alter table public.stock_checks enable row level security;

alter table public.tanks enable row level security;

create policy read_access_requests on public.access_requests as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_attachments on public.attachments as PERMISSIVE for SELECT to authenticated using (((uploaded_by = ( SELECT auth.uid() AS uid)) OR (( SELECT app.my_role() AS my_role) = 'owner'::text)));

create policy read_audit on public.audit_log as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch))) OR ((( SELECT app.my_role() AS my_role) = 'it_admin'::text) AND ((action ~~ 'outlet.%'::text) OR (action ~~ 'it.%'::text)))));

create policy read_branches on public.branches as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text])) OR (id = ( SELECT app.my_branch() AS my_branch))));

create policy read_corrections on public.corrections as PERMISSIVE for SELECT to authenticated using (((requested_by = ( SELECT auth.uid() AS uid)) OR ((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'manager'::text])) AND (original_sale_id IN ( SELECT sales.id
   FROM sales)))));

create policy read_deliveries on public.deliveries as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_devices on public.devices as PERMISSIVE for SELECT to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR (( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text]))));

create policy it_reads_errors on public.error_log as PERMISSIVE for SELECT to authenticated using ((( SELECT app.my_role() AS my_role) = 'it_admin'::text));

create policy read_exceptions on public.exceptions as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_held_sales on public.held_sales as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_it_incidents on public.it_incidents as PERMISSIVE for SELECT to authenticated using ((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text])));

create policy read_my_problems on public.it_incidents as PERMISSIVE for SELECT to authenticated using ((created_by = ( SELECT auth.uid() AS uid)));

create policy read_notifications on public.notifications as PERMISSIVE for SELECT to authenticated using ((user_id = ( SELECT auth.uid() AS uid)));

create policy read_outlet_faults on public.outlet_faults as PERMISSIVE for SELECT to authenticated using (((reported_by = ( SELECT auth.uid() AS uid)) OR ((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text, 'manager'::text])) AND (outlet_id IN ( SELECT outlets.id
   FROM outlets)))));

create policy read_outlet_requests on public.outlet_requests as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'it_admin'::text) AND (status = ANY (ARRAY['approved'::text, 'registered'::text]))) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_outlets on public.outlets as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text])) OR (branch_id = ( SELECT app.my_branch() AS my_branch))));

create policy read_price_requests on public.price_requests as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_price_versions on public.price_versions as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = ANY (ARRAY['manager'::text, 'attendant'::text])) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_products on public.products as PERMISSIVE for SELECT to authenticated using ((( SELECT app.my_role() AS my_role) IS NOT NULL));

create policy read_profiles on public.profiles as PERMISSIVE for SELECT to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR (( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_payments on public.sale_payments as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch))) OR ((( SELECT app.my_role() AS my_role) = 'attendant'::text) AND (attendant_id = ( SELECT auth.uid() AS uid)))));

create policy read_sales on public.sales as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch))) OR ((( SELECT app.my_role() AS my_role) = 'attendant'::text) AND (attendant_id = ( SELECT auth.uid() AS uid)))));

create policy read_assignments on public.shift_assignments as PERMISSIVE for SELECT to authenticated using (((attendant_id = ( SELECT auth.uid() AS uid)) OR (( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (app.shift_branch(shift_id) = ( SELECT app.my_branch() AS my_branch)))));

create policy read_shifts on public.shifts as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch))) OR ((( SELECT app.my_role() AS my_role) = 'attendant'::text) AND (id IN ( SELECT shift_assignments.shift_id
   FROM shift_assignments
  WHERE (shift_assignments.attendant_id = ( SELECT auth.uid() AS uid)))))));

create policy read_stock_adjustments on public.stock_adjustments as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_stock_checks on public.stock_checks as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = 'owner'::text) OR ((( SELECT app.my_role() AS my_role) = 'manager'::text) AND (branch_id = ( SELECT app.my_branch() AS my_branch)))));

create policy read_tanks on public.tanks as PERMISSIVE for SELECT to authenticated using (((( SELECT app.my_role() AS my_role) = ANY (ARRAY['owner'::text, 'it_admin'::text])) OR (branch_id = ( SELECT app.my_branch() AS my_branch))));

CREATE TRIGGER notify_access AFTER INSERT ON public.access_requests FOR EACH ROW EXECUTE FUNCTION app.trg_access_request();

CREATE TRIGGER audit_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION app.forbid_change();

CREATE TRIGGER notify_correction AFTER INSERT ON public.corrections FOR EACH ROW EXECUTE FUNCTION app.trg_correction();

CREATE TRIGGER notify_exception AFTER INSERT ON public.exceptions FOR EACH ROW EXECUTE FUNCTION app.trg_exception();

CREATE TRIGGER notify_fault AFTER INSERT ON public.outlet_faults FOR EACH ROW EXECUTE FUNCTION app.trg_outlet_fault();

CREATE TRIGGER notify_price AFTER INSERT ON public.price_requests FOR EACH ROW EXECUTE FUNCTION app.trg_price_request();

CREATE TRIGGER price_versions_append_only BEFORE DELETE OR UPDATE ON public.price_versions FOR EACH ROW EXECUTE FUNCTION app.forbid_change();

CREATE TRIGGER notify_signup AFTER INSERT ON public.profiles FOR EACH ROW WHEN ((new.status = 'pending_approval'::text)) EXECUTE FUNCTION app.trg_signup();

CREATE TRIGGER payments_guard BEFORE DELETE OR UPDATE ON public.sale_payments FOR EACH ROW EXECUTE FUNCTION app.payments_guard();

CREATE TRIGGER sales_append_only BEFORE DELETE OR UPDATE ON public.sales FOR EACH ROW EXECUTE FUNCTION app.forbid_change();

CREATE TRIGGER notify_stock AFTER INSERT ON public.stock_adjustments FOR EACH ROW EXECUTE FUNCTION app.trg_stock_request();

revoke all on all tables in schema app from public, anon, authenticated; revoke all on all functions in schema app from public, anon, authenticated;

revoke all on all tables in schema login from public, anon, authenticated; revoke all on all functions in schema login from public, anon, authenticated;

revoke all on all tables in schema public from public, anon, authenticated; revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema app to authenticated;

grant usage on schema public to anon;

grant usage on schema public to authenticated;

grant SELECT on public.access_requests to authenticated;

grant SELECT on public.attachments to authenticated;

grant SELECT on public.audit_log to authenticated;

grant SELECT on public.branches to authenticated;

grant SELECT on public.corrections to authenticated;

grant SELECT on public.deliveries to authenticated;

grant SELECT on public.devices to authenticated;

grant SELECT on public.error_log to authenticated;

grant SELECT on public.exceptions to authenticated;

grant SELECT on public.held_sales to authenticated;

grant SELECT on public.it_incidents to authenticated;

grant SELECT on public.notifications to authenticated;

grant SELECT on public.outlet_faults to authenticated;

grant SELECT on public.outlet_requests to authenticated;

grant SELECT on public.outlets to authenticated;

grant SELECT on public.price_requests to authenticated;

grant SELECT on public.price_versions to authenticated;

grant SELECT on public.products to authenticated;

grant SELECT on public.profiles to authenticated;

grant SELECT on public.sale_payments to authenticated;

grant SELECT on public.sales to authenticated;

grant SELECT on public.shift_assignments to authenticated;

grant SELECT on public.shifts to authenticated;

grant SELECT on public.stock_adjustments to authenticated;

grant SELECT on public.stock_checks to authenticated;

grant SELECT on public.tanks to authenticated;

grant execute on function accept_exception(uuid,text) to authenticated;

grant execute on function add_branch(text,text,text) to authenticated;

grant execute on function add_outlet(uuid,text,text,text,numeric,boolean,text) to authenticated;

grant execute on function add_product(text,text) to authenticated;

grant execute on function add_tank(uuid,uuid,text,numeric,numeric) to authenticated;

grant execute on function app.my_branch() to authenticated;

grant execute on function app.my_role() to authenticated;

grant execute on function app.shift_branch(uuid) to authenticated;

grant execute on function appoint_staff(uuid,text,uuid,text) to authenticated;

grant execute on function assign_attendant(uuid,uuid) to authenticated;

grant execute on function assign_outlet(uuid,uuid,uuid) to authenticated;

grant execute on function change_my_password(text,text) to authenticated;

grant execute on function clear_outlet_fault(uuid,text) to authenticated;

grant execute on function close_shift_for_rep(uuid,numeric,bigint,text) to authenticated;

grant execute on function create_shift(date,text) to authenticated;

grant execute on function decide_held_sale(uuid,text,text) to authenticated;

grant execute on function decide_price(uuid,text) to authenticated;

grant execute on function decide_sale_correction(uuid,text,text,text) to authenticated;

grant execute on function decide_stock_adjustment(uuid,text,text) to authenticated;

grant execute on function decline_exception(uuid,text) to authenticated;

grant execute on function disable_user(uuid,text) to authenticated;

grant execute on function get_branch_summary(date) to authenticated;

grant execute on function get_dashboard(date,date,uuid) to authenticated;

grant execute on function get_sales_chart() to authenticated;

grant execute on function get_stock(uuid) to authenticated;

grant execute on function heartbeat(text,integer,text) to authenticated;

grant execute on function it_devices(uuid) to authenticated;

grant execute on function it_error_fixed(bigint) to authenticated;

grant execute on function it_health() to authenticated;

grant execute on function it_problems(boolean) to authenticated;

grant execute on function it_sign_out(uuid,text) to authenticated;

grant execute on function it_staff(text,uuid) to authenticated;

grant execute on function it_unlock(uuid,text) to authenticated;

grant execute on function log_it_incident(uuid,text,text) to authenticated;

grant execute on function log_it_support(uuid,text,text,text) to authenticated;

grant execute on function log_restore_drill(uuid,text,text) to authenticated;

grant execute on function mark_notifications_read(uuid[]) to authenticated;

grant execute on function post_delivery(uuid,text,text,text,numeric,numeric,text) to authenticated;

grant execute on function reassign_attendant(uuid,uuid) to authenticated;

grant execute on function record_handover_close(uuid,numeric,bigint) to authenticated;

grant execute on function record_refund_paid(uuid,text,text) to authenticated;

grant execute on function record_stock_check(uuid,numeric,text,text) to authenticated;

grant execute on function register_attendant(text,text,uuid) to authenticated;

grant execute on function report_outlet_fault(uuid,text,numeric,text) to authenticated;

grant execute on function report_outlet_issue(uuid,text) to authenticated;

grant execute on function report_problem(text,text) to authenticated;

grant execute on function request_price(uuid,bigint,text,timestamp with time zone) to authenticated;

grant execute on function request_refund(uuid,bigint,text) to authenticated;

grant execute on function request_sale_correction(uuid,text,numeric,jsonb) to authenticated;

grant execute on function request_stock_adjustment(uuid,numeric,text) to authenticated;

grant execute on function reset_staff_password(uuid,text) to authenticated;

grant execute on function resolve_outlet_issue(uuid,uuid,text) to authenticated;

grant execute on function review_attendant(uuid,text,text) to authenticated;

grant execute on function review_close(uuid,text,text) to authenticated;

grant execute on function shift_reconciliation(uuid) to authenticated;

grant execute on function start_my_shift(uuid,numeric,text) to authenticated;

grant execute on function submit_close(uuid,numeric,bigint,text) to authenticated;

grant execute on function submit_opening_reading(uuid,numeric,text) to authenticated;

grant execute on function submit_sale(jsonb) to authenticated;

grant execute on function unassign_attendant(uuid) to authenticated;

grant execute on function update_branch(uuid,text,text,text,text) to authenticated;

grant execute on function update_it_incident(uuid,text,text) to authenticated;

grant execute on function verify_opening(uuid,text,text) to authenticated;

grant execute on function verify_payment(uuid,text) to authenticated;
