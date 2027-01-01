-- SAZY: pump number and meter type, stronger passwords, sales chart. Needs 01 to 11 first. Safe to run again.
begin;

-- 1. Manager adds a pump. identifier = pump number, meter_format = Digital or Mechanical
drop function if exists public.add_outlet(uuid, text, text, boolean, numeric);
create or replace function public.add_outlet(p_tank_id uuid, p_name text, p_pump_number text, p_meter_type text,
  p_first_reading numeric, p_confirmed boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- 2. A new password follows the same five rules as the sign-up page
create or replace function public.change_my_password(p_old_password text, p_new_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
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
end $$;

-- 3. Sales chart: this month by day and the last 12 months, per branch, in kobo, oldest first
-- The owner sees every branch. A manager sees their own. Refunds and corrections are already taken off
create or replace function public.get_sales_chart()
returns jsonb language plpgsql stable security definer set search_path = public as $$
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
end $$;

revoke all on function public.add_outlet(uuid, text, text, text, numeric, boolean, text), public.change_my_password(text, text), public.get_sales_chart() from public, anon, authenticated;
grant execute on function public.add_outlet(uuid, text, text, text, numeric, boolean, text), public.change_my_password(text, text), public.get_sales_chart() to authenticated;

commit;
select 'pumps, passwords and chart ready' as result,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('add_outlet','change_my_password','get_sales_chart')) = 3 as all_three_ready;
