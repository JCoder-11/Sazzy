-- SAZY backend v1: business functions (RPC). The frontend calls these with supabase.rpc('name', {...}).
-- All run as SECURITY DEFINER but check the caller's role, branch and state themselves.

create or replace function app.audit(p_action text, p_entity text, p_entity_id text, p_branch uuid,
  p_old jsonb default null, p_new jsonb default null, p_reason text default null, p_device_time timestamptz default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_log(actor_id, branch_id, action, entity, entity_id, old, new, reason, device_time)
  values (auth.uid(), p_branch, p_action, p_entity, p_entity_id, p_old, p_new, p_reason, p_device_time)
$$;

-- ====================== ACCOUNTS AND ACCESS ======================

create or replace function public.request_access(p_full_name text, p_email text, p_phone text, p_branch_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if length(trim(coalesce(p_full_name,''))) < 3 or position('@' in coalesce(p_email,'')) < 3 then
    raise exception 'Enter a valid name and email';
  end if;
  if not exists (select 1 from branches where id = p_branch_id and status = 'active') then
    raise exception 'Unknown branch';
  end if;
  if exists (select 1 from access_requests where lower(email) = lower(trim(p_email)) and status in ('new','approved')) then
    raise exception 'A request for this email is already waiting';
  end if;
  insert into access_requests(full_name, email, phone, branch_id)
  values (trim(p_full_name), lower(trim(p_email)), p_phone, p_branch_id) returning id into v;
  perform app.audit('access.request', 'access_requests', v::text, p_branch_id);
  return jsonb_build_object('id', v, 'status', 'new');
end $$;

create or replace function public.review_access_request(p_request_id uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r access_requests%rowtype; v_new text;
begin
  if app.my_role() not in ('owner','manager') then raise exception 'Not allowed'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject'; end if;
  select * into r from access_requests where id = p_request_id;
  if not found then raise exception 'Request not found'; end if;
  if app.my_role() = 'manager' and r.branch_id <> app.my_branch() then raise exception 'Not your branch'; end if;
  if r.status <> 'new' then raise exception 'This request has already been reviewed'; end if;
  v_new := case p_decision when 'approve' then 'approved' else 'rejected' end;
  update access_requests set status = v_new, reviewed_by = auth.uid(), reviewed_at = now() where id = r.id;
  perform app.audit('access.review', 'access_requests', r.id::text, r.branch_id, null, jsonb_build_object('status', v_new));
  return jsonb_build_object('id', r.id, 'status', v_new);   -- after approve, call the invite-staff function
end $$;

-- called by the app after an invited person sets their password and signs in for the first time
create or replace function public.activate_my_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype;
begin
  update profiles set status = 'active', activated_at = now()
   where user_id = auth.uid() and status = 'invited' returning * into p;
  if not found then raise exception 'No pending invitation for this account'; end if;
  perform app.audit('user.activate', 'profiles', p.user_id::text, p.branch_id);
  return jsonb_build_object('user_id', p.user_id, 'role', p.role, 'branch_id', p.branch_id, 'status', p.status);
end $$;

create or replace function public.disable_user(p_user_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype;
begin
  if app.my_role() not in ('owner','manager') then raise exception 'Not allowed'; end if;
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

-- ====================== OUTLET SETUP (manager requests, owner approves, IT admin registers) ======================

create or replace function public.request_outlet(p_product_id uuid, p_tank_id uuid, p_label text, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; tk tanks%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can request an outlet'; end if;
  select * into tk from tanks where id = p_tank_id and branch_id = app.my_branch();
  if not found then raise exception 'Tank not found in your branch'; end if;
  if tk.product_id <> p_product_id then raise exception 'The tank holds a different product'; end if;
  if length(trim(coalesce(p_label,''))) < 2 then raise exception 'Give the outlet a label'; end if;
  insert into outlet_requests(branch_id, product_id, tank_id, proposed_label, reason, requested_by)
  values (app.my_branch(), p_product_id, p_tank_id, trim(p_label), p_reason, auth.uid()) returning id into v;
  perform app.audit('outlet.request', 'outlet_requests', v::text, app.my_branch(), null, null, p_reason);
  return v;
end $$;

create or replace function public.decide_outlet_request(p_request_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r outlet_requests%rowtype; v_new text;
begin
  if app.my_role() is distinct from 'owner' then raise exception 'Only the owner can decide outlet requests'; end if;
  if p_decision not in ('approve','decline') then raise exception 'Decision must be approve or decline'; end if;
  select * into r from outlet_requests where id = p_request_id;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'requested' then raise exception 'This request has already been decided'; end if;
  v_new := case p_decision when 'approve' then 'approved' else 'declined' end;
  update outlet_requests set status = v_new, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = r.id;
  perform app.audit('outlet.request.decide', 'outlet_requests', r.id::text, r.branch_id, null, jsonb_build_object('status', v_new), p_note);
  return jsonb_build_object('id', r.id, 'status', v_new);
end $$;

create or replace function public.register_outlet(p_request_id uuid, p_identifier text, p_meter_format text, p_initial_reading numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare r outlet_requests%rowtype; v uuid;
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can register outlets'; end if;
  select * into r from outlet_requests where id = p_request_id;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'approved' then raise exception 'The owner has not approved this outlet yet'; end if;
  if length(trim(coalesce(p_identifier,''))) < 1 or coalesce(p_initial_reading, -1) < 0 then
    raise exception 'Identifier and a valid first reading are required';
  end if;
  insert into outlets(branch_id, tank_id, product_id, label, identifier, meter_format, initial_reading, request_id, registered_by)
  values (r.branch_id, r.tank_id, r.product_id, r.proposed_label, trim(p_identifier), p_meter_format, p_initial_reading, r.id, auth.uid())
  returning id into v;
  update outlet_requests set status = 'registered', registered_by = auth.uid(), registered_at = now() where id = r.id;
  perform app.audit('outlet.register', 'outlets', v::text, r.branch_id, null, jsonb_build_object('identifier', p_identifier));
  return v;
end $$;

-- ====================== SHIFT START: assign, opening reading, verify ======================

create or replace function public.create_shift(p_business_date date, p_label text default 'Day')
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can create a shift'; end if;
  insert into shifts(branch_id, business_date, label, created_by)
  values (app.my_branch(), p_business_date, coalesce(nullif(trim(p_label),''),'Day'), auth.uid()) returning id into v;
  perform app.audit('shift.create', 'shifts', v::text, app.my_branch());
  return v;
exception when unique_violation then
  raise exception 'A shift with this date and label already exists';
end $$;

create or replace function public.assign_outlet(p_shift_id uuid, p_outlet_id uuid, p_attendant_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.submit_opening_reading(p_assignment_id uuid, p_reading numeric, p_photo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.verify_opening(p_assignment_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- ====================== FAULTY OUTLET ======================

create or replace function public.report_outlet_fault(p_assignment_id uuid, p_reason text, p_closing_reading numeric, p_photo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.reassign_attendant(p_assignment_id uuid, p_replacement_outlet_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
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
end $$;

-- who may clear a fault is still an open question: manager or IT admin allowed for now
create or replace function public.clear_outlet_fault(p_outlet_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o outlets%rowtype;
begin
  if app.my_role() not in ('manager','it_admin') then raise exception 'Not allowed'; end if;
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

-- ====================== SALES (idempotent, safe to retry) ======================

create or replace function public.submit_sale(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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

  select * into ex from sales where id = v_id;               -- retry of a sale we already hold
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

  if sh.status = 'approved' then   -- a late sale reopens the review, it never edits an approved report
    update shifts set status = 'reopened', approved_by = null, approved_at = null where id = sh.id;
    perform app.audit('shift.reopened', 'shifts', sh.id::text, sh.branch_id, null, null, 'Late sale received');
  end if;
  perform app.audit('sale.submit', 'sales', v_id::text, sh.branch_id, null, jsonb_build_object('status', v_status, 'reason', v_reason), null, v_cap);
  return jsonb_build_object('id', v_id, 'status', v_status, 'reason', v_reason, 'server_received_at', now());
end $$;

create or replace function public.verify_payment(p_payment_id uuid, p_result text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pm sale_payments%rowtype;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can verify payments'; end if;
  if p_result not in ('verified','pending','failed') then raise exception 'Result must be verified, pending or failed'; end if;
  select * into pm from sale_payments where id = p_payment_id and branch_id = app.my_branch();
  if not found then raise exception 'Payment not found in your branch'; end if;
  update sale_payments set status = p_result, verified_by = auth.uid(), verified_at = now() where id = pm.id;
  perform app.audit('payment.verify', 'sale_payments', pm.id::text, pm.branch_id, jsonb_build_object('status', pm.status), jsonb_build_object('status', p_result));
  return jsonb_build_object('id', pm.id, 'status', p_result);
end $$;

-- ====================== SHIFT CLOSE AND RECONCILIATION ======================

create or replace function public.submit_close(p_assignment_id uuid, p_closing_reading numeric, p_cash_declared_kobo bigint, p_photo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function app.assignment_recon(p_shift uuid)
returns table(assignment_id uuid, outlet_label text, unit text, attendant_id uuid, status text,
              opening_reading numeric, closing_reading numeric, meter_qty numeric, sold_qty numeric, qty_difference numeric)
language sql stable security definer set search_path = public as $$
  select a.id, o.label, p.unit, a.attendant_id, a.status, a.opening_reading, a.closing_reading,
         a.closing_reading - a.opening_reading, coalesce(s.q, 0),
         (a.closing_reading - a.opening_reading) - coalesce(s.q, 0)
    from shift_assignments a
    join outlets o on o.id = a.outlet_id join products p on p.id = o.product_id
    left join lateral (select sum(quantity) q from sales where assignment_id = a.id) s on true
   where a.shift_id = p_shift order by o.label
$$;

create or replace function app.attendant_cash(p_shift uuid)
returns table(attendant_id uuid, cash_declared_kobo bigint, cash_expected_kobo bigint, cash_difference_kobo bigint)
language sql stable security definer set search_path = public as $$
  select x.attendant_id, x.d, x.e, x.d - x.e from (
    select a.attendant_id,
           coalesce(sum(a.cash_declared_kobo), 0)::bigint as d,
           coalesce((select sum(sp.amount_kobo) from sale_payments sp join sales s on s.id = sp.sale_id
                      where s.shift_id = p_shift and s.attendant_id = a.attendant_id and sp.method = 'cash' and sp.status <> 'failed'), 0)::bigint as e
      from shift_assignments a where a.shift_id = p_shift group by a.attendant_id) x
$$;

create or replace function app.reconcile(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
end $$;

create or replace function public.shift_reconciliation(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh shifts%rowtype;
begin
  select * into sh from shifts where id = p_shift_id;
  if not found then raise exception 'Shift not found'; end if;
  if not (app.my_role() = 'owner' or (app.my_role() = 'manager' and sh.branch_id = app.my_branch())) then raise exception 'Not allowed'; end if;
  return app.reconcile(p_shift_id) || jsonb_build_object('status', sh.status);
end $$;

create or replace function public.review_close(p_shift_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.accept_exception(p_exception_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- ====================== PRICES ======================

create or replace function public.request_price(p_product_id uuid, p_price_kobo bigint, p_reason text, p_effective_at timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if app.my_role() is distinct from 'manager' then raise exception 'Only a branch manager can request a price change'; end if;
  if p_price_kobo is null or p_price_kobo <= 0 then raise exception 'Enter a valid price'; end if;
  if not exists (select 1 from products where id = p_product_id) then raise exception 'Unknown product'; end if;
  insert into price_requests(branch_id, product_id, proposed_price_kobo, reason, effective_at, requested_by)
  values (app.my_branch(), p_product_id, p_price_kobo, p_reason, coalesce(p_effective_at, now()), auth.uid()) returning id into v;
  perform app.audit('price.request', 'price_requests', v::text, app.my_branch(), null, jsonb_build_object('price_kobo', p_price_kobo), p_reason);
  return v;
end $$;

create or replace function public.decide_price(p_request_id uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- ====================== DEVICES AND DASHBOARD ======================

create or replace function public.heartbeat(p_device_label text, p_queue_count int, p_version text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if app.my_role() is null then raise exception 'Not allowed'; end if;
  insert into devices(user_id, device_label, last_seen_at, reported_queue_count, app_version)
  values (auth.uid(), p_device_label, now(), greatest(coalesce(p_queue_count,0),0), p_version)
  on conflict (user_id, device_label) do update
    set last_seen_at = now(), reported_queue_count = excluded.reported_queue_count, app_version = excluded.app_version;
end $$;

create or replace function public.get_dashboard(p_from date, p_to date, p_branch_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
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
end $$;

-- ====================== PERMISSIONS ON FUNCTIONS ======================
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.request_access(text, text, text, uuid) to anon;
