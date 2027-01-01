-- SAZY: the branch manager sets up their own tanks and pumps. IT Admin and the owner are no longer in the way.
-- Needs 01 to 09 first. Safe to run again.
begin;

-- 1. The old route (manager asks, owner approves, IT Admin registers) is replaced by add_outlet
drop function if exists public.request_outlet(uuid, uuid, text, text);
drop function if exists public.decide_outlet_request(uuid, text, text);
drop function if exists public.register_outlet(uuid, text, text, numeric);

-- 2. A manager adds tanks in their own branch. The owner can still add one anywhere
create or replace function public.add_tank(p_branch_id uuid, p_product_id uuid, p_label text,
  p_capacity numeric default null, p_low_stock_limit numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- 3. Only the branch manager puts a repaired pump back to work
create or replace function public.clear_outlet_fault(p_outlet_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

revoke all on function public.add_tank(uuid, uuid, text, numeric, numeric), public.clear_outlet_fault(uuid, text) from public, anon, authenticated;
grant execute on function public.add_tank(uuid, uuid, text, numeric, numeric), public.clear_outlet_fault(uuid, text) to authenticated;

commit;
select 'manager setup ready' as result;
