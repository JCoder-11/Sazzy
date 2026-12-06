// Edge Function: invite-staff
// Sends an invitation email and creates the profile (status "invited").
// Owner can invite managers, IT admins and attendants. A manager can invite attendants for their own branch only.
// Body: { full_name, email, role, branch_id }  OR  { request_id }  (an access request that was already approved)
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // 1. who is calling?
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: auth, error: authErr } = await admin.auth.getUser(token)
    if (authErr || !auth.user) return json({ error: 'Not signed in' }, 401)
    const { data: caller } = await admin.from('profiles').select('*')
      .eq('user_id', auth.user.id).eq('status', 'active').maybeSingle()
    if (!caller) return json({ error: 'Your account is not active' }, 403)

    // 2. what are they inviting?
    const body = await req.json()
    let { full_name, email, role, branch_id } = body
    if (body.request_id) {
      const { data: r } = await admin.from('access_requests').select('*').eq('id', body.request_id).maybeSingle()
      if (!r || r.status !== 'approved') return json({ error: 'This access request is not approved' }, 400)
      full_name = r.full_name; email = r.email; branch_id = r.branch_id; role = 'attendant'
    }
    if (!full_name || !email || !role) return json({ error: 'Name, email and role are required' }, 400)
    email = String(email).trim().toLowerCase()

    // 3. are they allowed to?
    if (caller.role === 'owner') {
      if (!['manager', 'it_admin', 'attendant'].includes(role)) return json({ error: 'Invalid role' }, 400)
    } else if (caller.role === 'manager') {
      if (role !== 'attendant' || branch_id !== caller.branch_id) {
        return json({ error: 'Managers can only invite attendants to their own branch' }, 403)
      }
    } else {
      return json({ error: 'Not allowed' }, 403)
    }
    if (['manager', 'attendant'].includes(role) && !branch_id) return json({ error: 'A branch is required' }, 400)
    if (role === 'it_admin') branch_id = null

    // 4. send the invitation and create the profile
    const { data: invited, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: Deno.env.get('INVITE_REDIRECT_URL') ?? undefined,
      data: { full_name },
    })
    if (invErr || !invited.user) return json({ error: invErr?.message ?? 'Could not send invitation' }, 400)

    const { error: profErr } = await admin.from('profiles').insert({
      user_id: invited.user.id, full_name, email, role, branch_id, status: 'invited', invited_by: caller.user_id,
    })
    if (profErr) return json({ error: profErr.message }, 400)

    if (body.request_id) await admin.from('access_requests').update({ status: 'invited' }).eq('id', body.request_id)
    await admin.from('audit_log').insert({
      actor_id: caller.user_id, branch_id, action: 'user.invite', entity: 'profiles',
      entity_id: invited.user.id, new: { role, email },
    })
    return json({ ok: true, user_id: invited.user.id })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
