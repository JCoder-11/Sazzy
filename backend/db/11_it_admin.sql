-- SAZY: IT Admin support desk. Needs 01 to 10 first. Safe to run again.
-- IT Admin helps people and watches the system. It never sees or changes sales, prices, stock or cash.
begin;

-- Errors from the backend, kept for 60 days
create table if not exists error_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  method text, path text, message text,
  user_id uuid, status text not null default 'new' check (status in ('new','fixed'))
);
alter table error_log enable row level security;
revoke all on error_log from public, anon, authenticated;
grant select on error_log to authenticated;
drop policy if exists it_reads_errors on error_log;
create policy it_reads_errors on error_log for select to authenticated using (app.my_role() = 'it_admin');

create or replace function app.log_error(p_method text, p_path text, p_message text, p_user uuid) returns void
language sql security definer set search_path = public as $$
  delete from error_log where created_at < now() - interval '60 days';
  insert into error_log(method, path, message, user_id) values (left(p_method, 10), left(p_path, 200), left(p_message, 500), p_user);
$$;

-- "NaN" is a value the database accepts as a number. One such sale would ruin every total, so refuse it everywhere
do $$ declare c record; begin
  for c in select * from (values ('sales','quantity'), ('deliveries','declared_qty'), ('deliveries','measured_qty'),
      ('stock_checks','measured_qty'), ('stock_adjustments','quantity_change'), ('shift_assignments','opening_reading'),
      ('shift_assignments','closing_reading'), ('outlets','initial_reading'), ('tanks','capacity'), ('tanks','low_stock_limit')) x(t, col) loop
    execute format('alter table %I drop constraint if exists %I', c.t, c.t || '_' || c.col || '_real_number');
    execute format('alter table %I add constraint %I check (%I <> ''NaN'')', c.t, c.t || '_' || c.col || '_real_number', c.col);
  end loop;
end $$;

-- 1. Health: every branch at a glance, without any money
create or replace function public.it_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
end $$;

-- 2. People: find staff by name, email or phone
create or replace function public.it_staff(p_search text default null, p_branch_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
end $$;

-- IT Admin no longer sees stock levels in get_stock
do $$ begin
  execute replace(pg_get_functiondef('public.get_stock(uuid)'::regprocedure),
    $a$app.my_role() in ('owner', 'it_admin')$a$, $b$app.my_role() = 'owner'$b$);
end $$;

do $$ declare f text; begin
  foreach f in array array['it_health()', 'it_staff(text, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
revoke all on function app.log_error(text, text, text, uuid) from public, anon, authenticated;

commit;
select 'it admin part 1 done' as result;

begin;

-- Attendants and managers only. The owner and other IT Admins are off limits
create or replace function app.it_target(p_user uuid, p_reason text) returns profiles
language plpgsql stable security definer set search_path = public as $$
declare t profiles%rowtype;
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can do this'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  t := (select x from profiles x where x.user_id = p_user and x.role in ('attendant','manager'));
  if t.user_id is null then raise exception 'Staff member not found'; end if;
  return t;
end $$;

create or replace function public.it_unlock(p_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype;
begin
  t := app.it_target(p_user_id, p_reason);
  update login.users set failed_logins = 0, locked_until = null where id = t.user_id;
  perform app.audit('it.unlock', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'unlocked', true);
end $$;

-- For a lost phone. An open session stops within 15 minutes and cannot be renewed
create or replace function public.it_sign_out(p_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t profiles%rowtype;
begin
  t := app.it_target(p_user_id, p_reason);
  update login.refresh_tokens set revoked_at = now() where user_id = t.user_id and revoked_at is null;
  perform app.audit('it.sign_out', 'profiles', t.user_id::text, t.branch_id, null, null, p_reason);
  return jsonb_build_object('user_id', t.user_id, 'signed_out', true);
end $$;

-- Manager: attendants in their branch. IT Admin: attendants and managers. Owner: everyone except an owner
create or replace function public.reset_staff_password(p_user_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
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
end $$;

-- 3. Devices
create or replace function public.it_devices(p_branch_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen_at desc), '[]') from (
    select v.device_label, p.full_name, p.role, b.name as branch, v.app_version, v.last_seen_at, v.reported_queue_count as unsent_sales,
           p.status = 'disabled' as account_disabled
      from devices v join profiles p on p.user_id = v.user_id left join branches b on b.id = p.branch_id
     where p_branch_id is null or p.branch_id = p_branch_id
     order by v.last_seen_at desc limit 500) x);
end $$;

-- 4. Problems: staff report, IT Admin follows up with the existing update_it_incident
create or replace function public.report_problem(p_title text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.it_problems(p_open_only boolean default true) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can see this'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
    select i.id, i.title, i.detail, i.status, i.resolution, i.created_at, b.name as branch, p.full_name as reported_by, p.phone, p.role
      from it_incidents i left join branches b on b.id = i.branch_id left join profiles p on p.user_id = i.created_by
     where not coalesce(p_open_only, true) or i.status <> 'resolved'
     order by i.created_at desc limit 200) x);
end $$;

-- staff can follow what they reported
grant select on it_incidents to authenticated;
drop policy if exists read_my_problems on it_incidents;
create policy read_my_problems on it_incidents for select to authenticated using (created_by = auth.uid());

-- 5. Errors: tick one off once it is fixed
create or replace function public.it_error_fixed(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if app.my_role() is distinct from 'it_admin' then raise exception 'Only IT Admin can do this'; end if;
  update error_log set status = 'fixed' where id = p_id;
  if not found then raise exception 'Error not found'; end if;
  return jsonb_build_object('id', p_id, 'status', 'fixed');
end $$;

do $$ declare f text; begin
  foreach f in array array['it_unlock(uuid, text)', 'it_sign_out(uuid, text)', 'reset_staff_password(uuid, text)', 'it_devices(uuid)', 'report_problem(text, text)', 'it_problems(boolean)', 'it_error_fixed(bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
revoke all on function app.it_target(uuid, text) from public, anon, authenticated;

commit;
select 'it admin part 2 done' as result;
