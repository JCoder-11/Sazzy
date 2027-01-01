-- SAZY: keeps the app fast when there are years of sales. Needs 01 to 12 first. Safe to run again.
begin;

-- 1. Indexes, so the database can jump to the right records and not read every sale
create index if not exists sales_attendant_time on sales (attendant_id, captured_at desc);
create index if not exists sales_time on sales (captured_at desc);
create index if not exists sales_shift on sales (shift_id) include (branch_id, product_id, total_kobo, quantity);
create index if not exists sales_outlet on sales (outlet_id) include (quantity);
create index if not exists payments_branch on sale_payments (branch_id);
create index if not exists payments_attendant on sale_payments (attendant_id);
create index if not exists assignments_shift on shift_assignments (shift_id);
create index if not exists assignments_attendant on shift_assignments (attendant_id);
create index if not exists shifts_date on shifts (business_date);
create index if not exists deliveries_tank on deliveries (tank_id);
create index if not exists adjustments_tank on stock_adjustments (tank_id);
create index if not exists checks_tank on stock_checks (tank_id);
create index if not exists outlets_tank on outlets (tank_id);
create index if not exists notifications_user on notifications (user_id);
create index if not exists exceptions_branch on exceptions (branch_id);
create index if not exists profiles_branch on profiles (branch_id);
create index if not exists audit_time on audit_log (server_time desc);

-- 2. The access rules stay the same, but who you are is checked once per request and not once per record
do $$ declare p record; q text; w text; f text; begin
  for p in select * from pg_policies where schemaname = 'public' loop
    q := p.qual; w := p.with_check;
    foreach f in array array['app.my_role()', 'app.my_branch()', 'auth.uid()'] loop
      if position('SELECT ' || f in coalesce(q, '')) = 0 then q := replace(q, f, '(select ' || f || ')'); end if;
      if position('SELECT ' || f in coalesce(w, '')) = 0 then w := replace(w, f, '(select ' || f || ')'); end if;
    end loop;
    if q is distinct from p.qual or w is distinct from p.with_check then
      execute format('alter policy %I on public.%I', p.policyname, p.tablename)
        || case when q is null then '' else ' using (' || q || ')' end
        || case when w is null then '' else ' with check (' || w || ')' end;
    end if;
  end loop;
end $$;

commit;
select 'speed ready' as result,
  (select count(*) from pg_policies where schemaname = 'public'
    and (replace(coalesce(qual, '') || coalesce(with_check, ''), 'SELECT app.my_role()', '') like '%app.my_role()%')) as rules_still_slow;
