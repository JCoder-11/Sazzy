-- SAZY: a branch manager closes a shift for a sales rep who cannot (left the job, disabled, lost phone).
-- Needs 01 to 13 first. Safe to run again.
begin;
create or replace function public.close_shift_for_rep(p_assignment_id uuid, p_closing_reading numeric, p_cash_declared_kobo bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;
revoke all on function public.close_shift_for_rep(uuid, numeric, bigint, text) from public, anon, authenticated;
grant execute on function public.close_shift_for_rep(uuid, numeric, bigint, text) to authenticated;
commit;
select 'managers can close for a rep' as result;
