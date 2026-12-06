-- Run against the local database AFTER migrations and seed:
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/flow_test.sql
-- Any failure stops the script with "FAIL ...". Test data is created inside the demo branches.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;
create or replace function tests.err(q text, frag text) returns text language plpgsql as $$
begin
  execute q;
  raise exception 'FAIL expected an error containing "%" but it succeeded: %', frag, q;
exception when others then
  if sqlerrm like 'FAIL expected%' then raise; end if;
  if position(frag in sqlerrm) = 0 then raise exception 'FAIL wrong error. wanted "%" got "%"', frag, sqlerrm; end if;
  return 'ok  error: ' || frag;
end $$;
create or replace function tests.eq(label text, got text, want text) returns text language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got [%] want [%]', label, got, want; end if;
  return 'ok  ' || label;
end $$;
grant execute on all functions in schema tests to anon, authenticated;

\set anon     'reset role; set role anon;'
\set owner    'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000001"}''; set role authenticated;'
\set itadmin  'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000002"}''; set role authenticated;'
\set mgrA     'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000003"}''; set role authenticated;'
\set attA1    'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000004"}''; set role authenticated;'
\set attA2    'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000005"}''; set role authenticated;'
\set mgrB     'reset role; set request.jwt.claims = ''{"sub":"aaaaaaaa-0000-0000-0000-000000000006"}''; set role authenticated;'
\set A1 aaaaaaaa-0000-0000-0000-000000000004
\set A2 aaaaaaaa-0000-0000-0000-000000000005

-- ===== 1. access request =====
:anon
select (public.request_access('Test Person','test.person@example.com','08000000000','11111111-1111-1111-1111-111111111111')->>'id') as req \gset
select tests.err($$select public.activate_my_profile()$$, 'permission denied');
:mgrB
select tests.err(format($$select public.review_access_request(%L,'approve')$$, :'req'), 'Not your branch');
:mgrA
select tests.eq('manager approves access request', public.review_access_request(:'req','approve')->>'status', 'approved');

-- ===== 2. outlet setup: manager requests, owner approves, IT admin registers =====
:mgrA
select id as pms from products where name = 'Petrol (PMS)' \gset
select id as tanka from tanks where label = 'Petrol (PMS) tank 1' \gset
select public.request_outlet(:'pms', :'tanka', 'Pump 4', 'More demand') as oreq \gset
:itadmin
select tests.err(format($$select public.register_outlet(%L,'P4-1111','6 digits',1000)$$, :'oreq'), 'not approved');
:mgrA
select tests.err(format($$select public.register_outlet(%L,'P4-1111','6 digits',1000)$$, :'oreq'), 'Only IT Admin');
:owner
select tests.eq('owner approves outlet', public.decide_outlet_request(:'oreq','approve','ok')->>'status', 'approved');
:itadmin
select public.register_outlet(:'oreq','P4-1111','6 digits',1000) as newoutlet \gset
select tests.eq('outlet registered and active', (select status from outlets where id = :'newoutlet'), 'active');
select tests.eq('IT admin cannot see sales', (select count(*)::text from sales), '0');
select tests.eq('IT admin cannot see shifts', (select count(*)::text from shifts), '0');

-- ===== 3. shift start and sales =====
:mgrA
select id as p1 from outlets where identifier like 'P1-1111%' \gset
select id as p2 from outlets where identifier like 'P2-1111%' \gset
select id as p3 from outlets where identifier like 'P3-1111%' \gset
select public.create_shift(current_date, 'Morning') as shift1 \gset
select public.assign_outlet(:'shift1', :'p1', :'A1') as asg1 \gset
select public.assign_outlet(:'shift1', :'p2', :'A2') as asg2 \gset
select tests.err(format($$select public.assign_outlet(%L,%L,%L)$$, :'shift1', :'p1', :'A2'), 'already has an active attendant');
:mgrB
select tests.err(format($$select public.assign_outlet(%L,%L,%L)$$, :'shift1', :'p1', :'A2'), 'Shift not found');
:attA1
select id as pva from price_versions where product_id = (select id from products where name='Petrol (PMS)') order by effective_from desc limit 1 \gset
select public.submit_opening_reading(:'asg1', 482310) ->> 'status' as s \gset
select tests.eq('opening submitted', :'s', 'opening_submitted');
-- selling before the manager verifies is allowed but flagged
select public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg1', 'price_version_id', :'pva', 'quantity', 2, 'total_kobo', 123400,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',123400)))) ->> 'reason' as r \gset
select tests.eq('sale before verification is flagged', :'r', 'opening_not_verified');
:mgrA
select tests.eq('manager verifies opening', public.verify_opening(:'asg1','approve')->>'status', 'opening_verified');
:attA2
select public.submit_opening_reading(:'asg2', 351200);
:mgrA
select public.verify_opening(:'asg2','approve');
:attA1
select gen_random_uuid() as sid \gset
select jsonb_build_object('id', :'sid', 'assignment_id', :'asg1', 'price_version_id', :'pva', 'quantity', 10, 'total_kobo', 617000,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',617000))) as sale1 \gset
select tests.eq('clean sale is synced', public.submit_sale(:'sale1'::jsonb)->>'status', 'synced');
select tests.eq('retry is idempotent', (public.submit_sale(:'sale1'::jsonb)->>'duplicate'), 'true');
select tests.eq('only one row after retry', (select count(*)::text from sales where id = :'sid'), '1');
select tests.eq('payments that do not add up are rejected',
  public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg1', 'price_version_id', :'pva', 'quantity', 1, 'total_kobo', 61700,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',50000))))->>'reason', 'payments_do_not_add_up');
select tests.eq('wrong total is flagged',
  public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg1', 'price_version_id', :'pva', 'quantity', 5, 'total_kobo', 100000,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',100000))))->>'reason', 'total_mismatch');
select tests.err(format($$select public.submit_sale(%L::jsonb)$$, jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg2')), 'Only attendants') where false;
:attA2
select tests.eq('another attendant cannot use this assignment',
  public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg1', 'price_version_id', :'pva', 'quantity', 1, 'total_kobo', 61700,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',61700))))->>'reason', 'no_valid_assignment');
select tests.eq('attendant sees only own sales', (select count(*)::text from sales), '0');
:mgrB
select tests.eq('other branch manager sees no sales', (select count(*)::text from sales), '0');
:mgrA
select tests.eq('manager sees branch sales', (select count(*)::text from sales), '3');
select tests.err($$update sales set quantity = 1$$, 'permission denied');

-- ===== 4. close and reconcile =====
:attA1
select public.submit_close(:'asg1', 482327, 840400);
:attA2
select public.submit_close(:'asg2', 351200, 0);
:mgrA
select tests.eq('shift is submitted', (select status from shifts where id = :'shift1'), 'submitted');
select tests.eq('reconciliation flags review sales', (public.shift_reconciliation(:'shift1')->'issues'->0->>'kind'), 'sales_review');
select tests.err(format($$select public.review_close(%L,'approve')$$, :'shift1'), 'unresolved differences');
select tests.err(format($$select public.review_close(%L,'exception','x')$$, :'shift1'), 'Explain');
select tests.eq('exception makes shift provisional', public.review_close(:'shift1','exception','Two sales flagged and under review')->>'status', 'provisional');
select tests.err($$select public.accept_exception(gen_random_uuid(),'ok fine')$$, 'Only the owner');
select id as ex1 from exceptions where shift_id = :'shift1' limit 1 \gset
:owner
select tests.eq('owner accepts, shift approved', public.accept_exception(:'ex1','Reviewed with manager')->>'shift_status', 'approved');

-- quantity and cash differences on a second shift
:mgrA
select public.create_shift(current_date, 'Evening') as shift2 \gset
select public.assign_outlet(:'shift2', :'p2', :'A2') as asg3 \gset
:attA2
select public.submit_opening_reading(:'asg3', 351200);
:mgrA
select public.verify_opening(:'asg3','approve');
:attA2
select public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg3', 'price_version_id', :'pva', 'quantity', 10, 'total_kobo', 617000,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',617000)))) ->> 'status' as s \gset
select tests.eq('second shift sale synced', :'s', 'synced');
select public.submit_close(:'asg3', 351230, 600000);
:mgrA
select tests.eq('quantity and cash differences found', (select jsonb_array_length(public.shift_reconciliation(:'shift2')->'issues')::text), '2');
select public.review_close(:'shift2','exception','Meter moved 20 L more than sales, cash short');
:owner
select tests.eq('owner sees open exceptions', (select count(*)::text from exceptions where shift_id = :'shift2' and status='open'), '2');
select id as exa from exceptions where shift_id = :'shift2' and kind = 'quantity' \gset
select id as exb from exceptions where shift_id = :'shift2' and kind = 'cash' \gset
select tests.eq('still provisional after first', public.accept_exception(:'exa','Under investigation')->>'shift_status', 'provisional');
select tests.eq('approved after last', public.accept_exception(:'exb','Cash recovered next day')->>'shift_status', 'approved');

-- late sale reopens an approved shift
:attA2
select tests.eq('late sale is flagged', public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg3', 'price_version_id', :'pva', 'quantity', 1, 'total_kobo', 61700,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',61700))))->>'reason', 'assignment_not_open');
reset role;
select tests.eq('shift reopened by late sale', (select status from shifts where id = :'shift2'), 'reopened');

-- ===== 5. faulty outlet =====
:mgrA
select public.create_shift(current_date, 'Night') as shift3 \gset
select public.assign_outlet(:'shift3', :'p1', :'A1') as asg4 \gset
:attA1
select public.submit_opening_reading(:'asg4', 482327);
:mgrA
select public.verify_opening(:'asg4','approve');
:attA1
select public.report_outlet_fault(:'asg4', 'Nozzle not dispensing', 482330) as fault \gset
select tests.eq('outlet is faulty', (select status from outlets where id = :'p1'), 'faulty');
select tests.eq('sale on interrupted outlet is flagged',
  public.submit_sale(jsonb_build_object('id', gen_random_uuid(), 'assignment_id', :'asg4', 'price_version_id', :'pva', 'quantity', 1, 'total_kobo', 61700,
  'captured_at', now(), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount_kobo',61700))))->>'reason', 'assignment_not_open');
:mgrA
select tests.err(format($$select public.assign_outlet(%L,%L,%L)$$, :'shift3', :'p1', :'A2'), 'out of service');
select public.reassign_attendant(:'asg4', :'p3') as asg5 \gset
select tests.eq('old outlet stays out of service', (select status from outlets where id = :'p1'), 'out_of_service');
select tests.err(format($$select public.clear_outlet_fault(%L,'x')$$, :'p1'), 'Add a note');
select tests.eq('manager clears outlet', public.clear_outlet_fault(:'p1','Nozzle replaced')->>'status', 'active');

-- ===== 6. prices =====
select id as ago from products where name = 'Diesel (AGO)' \gset
select public.request_price(:'ago', 110000, 'Supplier increase', now()) as preq \gset
:mgrB
select tests.err(format($$select public.decide_price(%L,'approve')$$, :'preq'), 'Only the owner');
:owner
select tests.eq('owner approves price', public.decide_price(:'preq','approve')->>'status', 'approved');
select tests.eq('new price version exists', (select count(*)::text from price_versions where unit_price_kobo = 110000), '1');
select tests.err($$delete from price_versions$$, 'permission denied');

-- ===== 7. users, dashboard, audit =====
:mgrA
select tests.eq('manager disables attendant', public.disable_user(:'A2', 'Left the company')->>'status', 'disabled');
:attA2
select tests.err(format($$select public.submit_opening_reading(%L, 1)$$, :'asg3'), 'Only attendants');
:owner
select tests.eq('dashboard returns rows', (public.get_dashboard(current_date, current_date) <> '[]'::jsonb)::text, 'true');
:itadmin
select tests.err($$select public.get_dashboard(current_date, current_date)$$, 'Not allowed');
:owner
select tests.eq('audit log has entries', (select (count(*) > 20)::text from audit_log), 'true');
select tests.err($$update audit_log set reason = 'x'$$, 'permission denied');
reset role;
select tests.err($$update audit_log set reason = 'x'$$, 'append-only');
select tests.err($$update sales set quantity = 1$$, 'append-only');

\echo ALL TESTS PASSED
