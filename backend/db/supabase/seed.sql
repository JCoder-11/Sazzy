-- DEMO DATA FOR LOCAL DEVELOPMENT ONLY. Never run this against the real production project.
-- All demo users share the password: Password123!

insert into branches (id, name, address) values
  ('11111111-1111-1111-1111-111111111111', 'Demo Branch A', 'Demo address A, Benin City'),
  ('22222222-2222-2222-2222-222222222222', 'Demo Branch B', 'Demo address B, Benin City');

-- auth users (local development pattern; on a real project create users from the Supabase dashboard)
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('Password123!', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
from (values
  ('aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'owner@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'itadmin@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'manager.a@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000004'::uuid, 'attendant.a1@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000005'::uuid, 'attendant.a2@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000006'::uuid, 'manager.b@sazy.test'),
  ('aaaaaaaa-0000-0000-0000-000000000007'::uuid, 'attendant.b1@sazy.test')) as u(id, email);

insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, jsonb_build_object('sub', id::text, 'email', email), 'email', id::text, now(), now(), now()
from auth.users where email like '%@sazy.test';

insert into profiles (user_id, full_name, email, role, branch_id, status, activated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Demo Owner',        'owner@sazy.test',        'owner',     null, 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'Demo IT Admin',     'itadmin@sazy.test',      'it_admin',  null, 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'Demo Manager A',    'manager.a@sazy.test',    'manager',   '11111111-1111-1111-1111-111111111111', 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'Demo Attendant A1', 'attendant.a1@sazy.test', 'attendant', '11111111-1111-1111-1111-111111111111', 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'Demo Attendant A2', 'attendant.a2@sazy.test', 'attendant', '11111111-1111-1111-1111-111111111111', 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'Demo Manager B',    'manager.b@sazy.test',    'manager',   '22222222-2222-2222-2222-222222222222', 'active', now()),
  ('aaaaaaaa-0000-0000-0000-000000000007', 'Demo Attendant B1', 'attendant.b1@sazy.test', 'attendant', '22222222-2222-2222-2222-222222222222', 'active', now());

insert into products (name, unit) values ('Petrol (PMS)', 'litre'), ('Diesel (AGO)', 'litre'), ('Kerosene (DPK)', 'litre'), ('Cooking gas', 'kg');

insert into tanks (branch_id, product_id, label, capacity, low_stock_limit)
select b.id, p.id, p.name || ' tank 1', 33000, 5000
from branches b cross join products p where p.name in ('Petrol (PMS)', 'Diesel (AGO)');

insert into outlets (branch_id, tank_id, product_id, label, identifier, meter_format, initial_reading)
select t.branch_id, t.id, t.product_id, l.label, l.ident || '-' || left(t.branch_id::text, 4), '6 digits', l.start
from tanks t join (values
  ('Petrol (PMS) tank 1', 'Pump 1', 'P1', 482310), ('Petrol (PMS) tank 1', 'Pump 2', 'P2', 351200),
  ('Diesel (AGO) tank 1', 'Pump 3', 'P3', 229040)) as l(tank_label, label, ident, start) on l.tank_label = t.label;

-- demo prices, 30 days old. REPLACE with the client's real approved prices before pilot.
insert into price_versions (branch_id, product_id, unit_price_kobo, effective_from)
select b.id, p.id, case p.name when 'Petrol (PMS)' then 61700 when 'Diesel (AGO)' then 105000 when 'Kerosene (DPK)' then 120000 else 90000 end,
       now() - interval '30 days'
from branches b cross join products p;
