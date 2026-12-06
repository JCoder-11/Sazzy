# SAZY backend (Supabase) - starter

Four roles: **owner**, **it_admin**, **manager**, **attendant**. The database is the security boundary: the app can only
*read* tables (filtered by row level security) and *writes* only through the functions below.

## 1. Get it running in VS Code

Prerequisites: Node.js, Git, **Docker Desktop** (running), and `psql` (PostgreSQL client) for the tests.

```bash
# in your cloned repo (next to the frontend folder)
mkdir backend && cd backend
npm init -y
npm install supabase --save-dev
npx supabase init            # creates supabase/config.toml
```

Now copy the files from this starter into `backend/supabase/`: `migrations/`, `seed.sql`, `functions/`, `tests/`.

```bash
npx supabase start           # starts local Postgres, Auth, Studio. Prints the API URL and anon key
npx supabase db reset        # applies migrations/0001..0003 and seed.sql
```

- Studio (tables, SQL editor): http://127.0.0.1:54323
- Demo logins (password `Password123!`): `owner@sazy.test`, `itadmin@sazy.test`, `manager.a@sazy.test`,
  `attendant.a1@sazy.test`, `attendant.a2@sazy.test`, `manager.b@sazy.test`, `attendant.b1@sazy.test`

Run the automated tests (56 checks of the flows and permissions):

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/flow_test.sql
```
It ends with `ALL TESTS PASSED`. Run it after every migration change.

Give the frontend its keys (`frontend/.env.local`):
```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<anon key printed by supabase start>
```
Generate TypeScript types for the frontend after any schema change:
```bash
npx supabase gen types typescript --local > ../frontend/src/types/database.ts
```

## 2. Edge Function (staff invitations)
```bash
# backend/supabase/functions/.env   (local only)
INVITE_REDIRECT_URL=http://localhost:5173/accept-invite
npx supabase functions serve invite-staff --env-file supabase/functions/.env
```
Frontend: `supabase.functions.invoke('invite-staff', { body: { request_id } })` or
`{ body: { full_name, email, role, branch_id } }`.

## 3. Cloud project (when ready)
```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push                       # migrations ONLY. Never run seed.sql on production
npx supabase functions deploy invite-staff
npx supabase secrets set INVITE_REDIRECT_URL=https://your-app-url/accept-invite
```
Create the first owner by hand: Dashboard > Authentication > Add user, then in the SQL editor:
```sql
insert into profiles (user_id, full_name, email, role, status, activated_at)
values ('<auth user id>', 'Owner name', 'owner@email.com', 'owner', 'active', now());
```

## 4. How the frontend calls things
```ts
const { data, error } = await supabase.rpc('submit_sale', { p: payload })   // note: the argument is named p
const { data } = await supabase.from('sales').select('*')                  // reads are filtered by role and branch
```
Errors from rules come back as `error.message` in plain words, ready to show the user.

| Function | Who | Purpose |
|---|---|---|
| `request_access(full_name, email, phone, branch_id)` | public | Staff asks for access. No account yet |
| `review_access_request(request_id, decision)` | manager, owner | `approve` or `reject`. After approve call `invite-staff` |
| `activate_my_profile()` | invited user | Call once after the invited person sets a password and signs in |
| `disable_user(user_id, reason)` | owner, manager (own attendants) | Takes effect immediately |
| `request_outlet(product_id, tank_id, label, reason)` | manager | Step 1 of outlet setup |
| `decide_outlet_request(request_id, decision, note)` | owner | `approve` or `decline` |
| `register_outlet(request_id, identifier, meter_format, initial_reading)` | it_admin | Only after owner approval |
| `create_shift(business_date, label)` | manager | |
| `assign_outlet(shift_id, outlet_id, attendant_id)` | manager | |
| `submit_opening_reading(assignment_id, reading, photo)` | attendant | Returns `expected_opening` and `gap` |
| `verify_opening(assignment_id, decision, note)` | manager | `approve` or `reject`. Selling is clean only after approve |
| `report_outlet_fault(assignment_id, reason, closing_reading, photo)` | attendant | Closes the assignment, outlet becomes faulty |
| `reassign_attendant(assignment_id, replacement_outlet_id)` | manager | New assignment. Old outlet stays out of service |
| `clear_outlet_fault(outlet_id, note)` | manager, it_admin | Back to active |
| `submit_sale(p)` | attendant | Idempotent. See below |
| `verify_payment(payment_id, result)` | manager | `verified`, `pending`, `failed` |
| `submit_close(assignment_id, closing_reading, cash_declared_kobo, photo)` | attendant | |
| `shift_reconciliation(shift_id)` | manager, owner | Meter vs sales, cash vs expected, issues list |
| `review_close(shift_id, decision, note)` | manager | `approve` (only if clean) or `exception` (needs a note) |
| `accept_exception(exception_id, note)` | owner | When the last exception is accepted the shift is approved |
| `request_price(product_id, price_kobo, reason, effective_at)` | manager | |
| `decide_price(request_id, decision)` | owner | Approve creates the new price version |
| `heartbeat(device_label, queue_count, version)` | everyone | Device last-seen for the owner |
| `get_dashboard(from, to, branch_id)` | owner, manager | Totals by branch, day, product and unit |

### `submit_sale` (the offline sync contract)
```json
{ "id": "<uuid made on the phone>", "assignment_id": "...", "price_version_id": "...",
  "quantity": 10, "total_kobo": 617000, "captured_at": "2026-11-25T09:30:00Z",
  "payments": [ { "method": "cash", "amount_kobo": 617000, "reference": null } ] }
```
Returns `{ id, status, reason, server_received_at }` where `status` is `synced`, `needs_review` or `rejected`.
Retrying the same `id` is safe and returns the same answer (`duplicate: true`).
**Frontend rule:** mark a sale as synced only from this reply. Never because the browser is online.
Remove it from the phone queue only after `synced` or `needs_review`. Keep `rejected` ones for the manager.
The price is taken from `price_version_id` on the server. Money is whole kobo (61700 = N617.00).

## 5. Decisions I made (change if the client disagrees)
- Selling before the manager verifies the opening reading is **allowed but flagged** (`opening_not_verified`).
- A sale whose total differs from quantity x price by more than N1 (100 kobo) is flagged `total_mismatch`.
- Closing submitted frees the outlet for the next attendant. Approving the shift marks assignments `closed`.
- `clear_outlet_fault`: manager or IT admin (the client has not decided).
- IT admin sees outlets, tanks, devices and setup audit only. No sales, money or reports.
- The opening reading is compared with the last closing reading on that outlet. A gap is reported, not blocked.

## 6. Not built yet (next)
Deliveries and stock checks/adjustments, corrections and refunds, photo storage buckets and rules,
SMS and email sending, scheduled alerts (pg_cron), spam protection for `request_access`
(captcha or an Edge Function), report exports, two-step login enforcement for owner/manager/IT admin.

## 7. What was tested
The SQL was tested on plain PostgreSQL 16 with a stand-in for Supabase's `auth` schema (56 checks, all passing).
It has **not** yet been run on `supabase start`. Your first `db reset` and test run is the real check.
If something fails there, send me the error text.
