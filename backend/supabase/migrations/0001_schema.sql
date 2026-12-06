-- SAZY backend v1: schema. Money is whole kobo (bigint). Quantities are exact decimals.
create schema if not exists app;

create table branches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  address text,
  city text not null default 'Benin City',
  state text not null default 'Edo',
  status text not null default 'active' check (status in ('active','closed')),
  created_at timestamptz not null default now()
);

create table profiles (
  user_id uuid primary key references auth.users(id),
  full_name text not null,
  email text,
  phone text,
  role text not null check (role in ('owner','it_admin','manager','attendant')),
  branch_id uuid references branches(id),
  status text not null default 'invited' check (status in ('invited','active','disabled')),
  invited_by uuid references profiles(user_id),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  check ((role in ('manager','attendant') and branch_id is not null) or role in ('owner','it_admin'))
);

create table access_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null, email text not null, phone text,
  branch_id uuid not null references branches(id),
  status text not null default 'new' check (status in ('new','approved','rejected','invited')),
  reviewed_by uuid references profiles(user_id), reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  unit text not null check (unit in ('litre','kg'))
);

create table tanks (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  label text not null,
  capacity numeric(14,3), low_stock_limit numeric(14,3),
  unique (branch_id, label)
);

create table outlet_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  tank_id uuid not null references tanks(id),
  proposed_label text not null, reason text,
  requested_by uuid not null references profiles(user_id),
  status text not null default 'requested' check (status in ('requested','approved','declined','registered')),
  decided_by uuid references profiles(user_id), decided_at timestamptz, decision_note text,
  registered_by uuid references profiles(user_id), registered_at timestamptz,
  created_at timestamptz not null default now()
);

create table outlets (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  tank_id uuid not null references tanks(id),
  product_id uuid not null references products(id),
  label text not null, identifier text not null, meter_format text,
  initial_reading numeric(14,3) not null default 0,
  status text not null default 'active' check (status in ('active','faulty','out_of_service','decommissioned')),
  request_id uuid references outlet_requests(id),
  registered_by uuid references profiles(user_id),
  created_at timestamptz not null default now(),
  unique (branch_id, identifier)
);

create table price_versions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  unit_price_kobo bigint not null check (unit_price_kobo > 0),
  effective_from timestamptz not null,
  requested_by uuid references profiles(user_id), approved_by uuid references profiles(user_id),
  created_at timestamptz not null default now()
);
create index on price_versions (branch_id, product_id, effective_from desc);

create table price_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  proposed_price_kobo bigint not null check (proposed_price_kobo > 0),
  reason text, effective_at timestamptz not null,
  status text not null default 'submitted' check (status in ('submitted','approved','declined')),
  requested_by uuid not null references profiles(user_id),
  decided_by uuid references profiles(user_id), decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  business_date date not null,
  label text not null default 'Day',
  status text not null default 'open' check (status in ('open','submitted','provisional','approved','reopened')),
  created_by uuid not null references profiles(user_id),
  approved_by uuid references profiles(user_id), approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (branch_id, business_date, label)
);

create table shift_assignments (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id),
  outlet_id uuid not null references outlets(id),
  attendant_id uuid not null references profiles(user_id),
  status text not null default 'assigned' check (status in ('assigned','opening_submitted','opening_verified','closing_submitted','closed','interrupted')),
  opening_reading numeric(14,3), opening_photo text,
  opening_verified_by uuid references profiles(user_id), opening_verified_at timestamptz,
  closing_reading numeric(14,3), closing_photo text,
  cash_declared_kobo bigint check (cash_declared_kobo >= 0),
  closing_submitted_at timestamptz,
  replaced_by_assignment_id uuid references shift_assignments(id),
  created_at timestamptz not null default now()
);
-- one active assignment per outlet at a time
create unique index one_active_assignment_per_outlet on shift_assignments (outlet_id)
  where status in ('assigned','opening_submitted','opening_verified');

create table outlet_faults (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id),
  assignment_id uuid not null references shift_assignments(id),
  reported_by uuid not null references profiles(user_id),
  reason text not null, closing_reading numeric(14,3) not null, photo text,
  status text not null default 'reported' check (status in ('reported','reassigned','cleared')),
  cleared_by uuid references profiles(user_id), cleared_at timestamptz,
  created_at timestamptz not null default now()
);

create table sales (
  id uuid primary key,                       -- generated on the phone (idempotency key)
  shift_id uuid not null references shifts(id),
  assignment_id uuid not null references shift_assignments(id),
  branch_id uuid not null references branches(id),
  outlet_id uuid not null references outlets(id),
  product_id uuid not null references products(id),
  attendant_id uuid not null references profiles(user_id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null,
  unit_price_kobo bigint not null,
  price_version_id uuid not null references price_versions(id),
  total_kobo bigint not null check (total_kobo > 0),
  captured_at timestamptz not null,
  received_at timestamptz not null default now(),
  status text not null check (status in ('synced','needs_review')),
  review_reason text
);
create index on sales (branch_id, captured_at);
create index on sales (assignment_id);

create table sale_payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id),
  branch_id uuid not null references branches(id),
  attendant_id uuid not null references profiles(user_id),
  method text not null check (method in ('cash','transfer','pos')),
  amount_kobo bigint not null check (amount_kobo > 0),
  reference text,
  status text not null default 'recorded' check (status in ('recorded','verified','pending','failed')),
  verified_by uuid references profiles(user_id), verified_at timestamptz
);
create index on sale_payments (sale_id);

create table corrections (
  id uuid primary key default gen_random_uuid(),
  original_sale_id uuid not null references sales(id),
  type text not null check (type in ('correction','refund')),
  reason text not null,
  requested_by uuid not null references profiles(user_id),
  status text not null default 'requested' check (status in ('requested','approved','rejected')),
  decided_by uuid references profiles(user_id), decided_at timestamptz,
  reversal_sale_id uuid references sales(id),
  created_at timestamptz not null default now()
);

create table deliveries (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  tank_id uuid not null references tanks(id),
  supplier text, delivery_ref text, tanker_reg text,
  declared_qty numeric(14,3) not null, measured_qty numeric(14,3), measure_method text,
  verification text not null default 'document_based' check (verification in ('measured','document_based')),
  posted_by uuid not null references profiles(user_id),
  created_at timestamptz not null default now()
);

create table stock_checks (
  id uuid primary key default gen_random_uuid(),
  tank_id uuid not null references tanks(id),
  branch_id uuid not null references branches(id),
  measured_qty numeric(14,3) not null, expected_qty numeric(14,3), difference numeric(14,3),
  method text, taken_by uuid not null references profiles(user_id), cutoff_at timestamptz not null default now(),
  evidence_path text
);

create table stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  tank_id uuid not null references tanks(id),
  branch_id uuid not null references branches(id),
  quantity_change numeric(14,3) not null, reason text not null,
  requested_by uuid not null references profiles(user_id),
  status text not null default 'requested' check (status in ('requested','approved','declined')),
  approved_by uuid references profiles(user_id), decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table exceptions (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id),
  branch_id uuid not null references branches(id),
  kind text not null check (kind in ('quantity','cash','payment','sales_review','stock')),
  detail jsonb, reason text not null,
  status text not null default 'open' check (status in ('open','accepted','resolved')),
  raised_by uuid not null references profiles(user_id),
  accepted_by uuid references profiles(user_id), accepted_at timestamptz, acceptance_note text,
  created_at timestamptz not null default now()
);

create table attachments (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null, entity_id text not null, storage_path text not null,
  uploaded_by uuid not null references profiles(user_id), taken_at timestamptz not null default now()
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(user_id),
  device_label text not null,
  last_seen_at timestamptz not null default now(),
  reported_queue_count int not null default 0, app_version text,
  unique (user_id, device_label)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(user_id),
  channel text not null check (channel in ('in_app','sms','email')),
  event text not null, payload jsonb,
  status text not null default 'queued' check (status in ('queued','sent','failed','read')),
  created_at timestamptz not null default now(), sent_at timestamptz
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid, branch_id uuid,
  action text not null, entity text, entity_id text,
  old jsonb, new jsonb, reason text,
  device_time timestamptz, server_time timestamptz not null default now()
);
create index on audit_log (branch_id, server_time desc);
