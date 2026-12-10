import crypto from 'node:crypto'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import { config } from './config.js'
import { pool, asAdmin } from './db.js'
import { HttpError } from './errors.js'
import { sendMail } from './mail.js'

const sha = (value) => crypto.createHash('sha256').update(value).digest('hex')
const newToken = () => crypto.randomBytes(32).toString('hex')
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12)   // keeps login timing the same for unknown emails
const ACCESS_MINUTES = 15
const REFRESH_DAYS = 30
const email = (v) => String(v ?? '').trim().toLowerCase()

export function checkPassword(password, mail) {
  const p = String(password ?? '')
  if (p.length < 10 || p.length > 128) throw new HttpError(400, 'Use a password of 10 to 128 characters')
  if (p.toLowerCase() === mail) throw new HttpError(400, 'The password cannot be your email address')
}

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization ?? ''
  if (!header.startsWith('Bearer ')) return next(new HttpError(401, 'Please sign in'))
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret, { algorithms: ['HS256'], issuer: 'sazy' })
    req.userId = payload.sub
    next()
  } catch {
    next(new HttpError(401, 'Your session has expired. Please sign in again'))
  }
}

async function issueTokens(client, userId) {
  const access = jwt.sign({}, config.jwtSecret, { algorithm: 'HS256', issuer: 'sazy', subject: userId, expiresIn: ACCESS_MINUTES * 60 })
  const refresh = newToken()
  await client.query(
    "insert into auth.refresh_tokens(user_id, token_hash, expires_at) values ($1, $2, now() + ($3 || ' days')::interval)",
    [userId, sha(refresh), String(REFRESH_DAYS)])
  const { rows } = await client.query('select user_id, full_name, role, branch_id from profiles where user_id = $1', [userId])
  return { access_token: access, refresh_token: refresh, expires_in: ACCESS_MINUTES * 60, user: rows[0] }
}

export async function revokeAllSessions(userId) {
  await pool.query('update auth.refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [userId])
}

const loginLimit = rateLimit({ windowMs: 60_000, limit: Number(process.env.LOGIN_RATE_LIMIT ?? 10), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a minute' } })
const mailLimit = rateLimit({ windowMs: 60 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please try again later' } })

export const authRouter = Router()

authRouter.post('/login', loginLimit, async (req, res, next) => {
  try {
    const mail = email(req.body?.email)
    const password = String(req.body?.password ?? '')
    const bad = new HttpError(401, 'Incorrect email or password')
    const out = await asAdmin(async (c) => {
      const { rows } = await c.query(
        `select u.id, u.password_hash, u.failed_logins, u.locked_until, p.status
           from auth.users u join profiles p on p.user_id = u.id where u.email = $1 for update of u`, [mail])
      const u = rows[0]
      const ok = await bcrypt.compare(password, u?.password_hash ?? DUMMY_HASH)
      if (!u || !u.password_hash) return { fail: bad }
      if (u.locked_until && u.locked_until > new Date()) return { fail: new HttpError(429, 'Too many failed attempts. Try again in 15 minutes') }
      if (!ok || u.status !== 'active') {
        if (!ok) await c.query(`update auth.users set failed_logins = failed_logins + 1,
            locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else null end where id = $1`, [u.id])
        return { fail: bad }   // returned, not thrown, so the failed-attempt count is saved
      }
      await c.query('update auth.users set failed_logins = 0, locked_until = null where id = $1', [u.id])
      return issueTokens(c, u.id)
    })
    if (out.fail) throw out.fail
    res.json(out)
  } catch (e) { next(e) }
})

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = String(req.body?.refresh_token ?? '')
    const out = await asAdmin(async (c) => {
      const { rows } = await c.query(
        `update auth.refresh_tokens r set revoked_at = now()
          where r.token_hash = $1 and r.revoked_at is null and r.expires_at > now()
            and exists (select 1 from profiles p where p.user_id = r.user_id and p.status = 'active')
          returning r.user_id`, [sha(token)])
      if (!rows[0]) throw new HttpError(401, 'Please sign in again')
      return issueTokens(c, rows[0].user_id)
    })
    res.json(out)
  } catch (e) { next(e) }
})

authRouter.post('/logout', async (req, res, next) => {
  try {
    await pool.query('update auth.refresh_tokens set revoked_at = now() where token_hash = $1', [sha(String(req.body?.refresh_token ?? ''))])
    res.json({ ok: true })
  } catch (e) { next(e) }
})

// invited person sets a password from the emailed link
authRouter.post('/accept-invite', loginLimit, async (req, res, next) => {
  try {
    const out = await asAdmin(async (c) => {
      const { rows } = await c.query(
        `update auth.tokens t set used_at = now() from auth.users u
          where t.token_hash = $1 and t.purpose = 'invite' and t.used_at is null and t.expires_at > now() and u.id = t.user_id
          returning t.user_id, u.email`, [sha(String(req.body?.token ?? ''))])
      if (!rows[0]) throw new HttpError(400, 'This invitation link is not valid or has expired')
      checkPassword(req.body?.password, rows[0].email)
      await c.query('update auth.users set password_hash = $2 where id = $1', [rows[0].user_id, await bcrypt.hash(String(req.body.password), 12)])
      const upd = await c.query("update profiles set status = 'active', activated_at = now() where user_id = $1 and status = 'invited'", [rows[0].user_id])
      if (!upd.rowCount) throw new HttpError(400, 'This invitation is no longer valid')
      await c.query("insert into audit_log(actor_id, action, entity, entity_id) values ($1, 'user.activate', 'profiles', $2)", [rows[0].user_id, String(rows[0].user_id)])
      return issueTokens(c, rows[0].user_id)
    })
    res.json(out)
  } catch (e) { next(e) }
})

authRouter.post('/forgot-password', mailLimit, async (req, res, next) => {
  try {
    const mail = email(req.body?.email)
    const { rows } = await pool.query(
      "select u.id from auth.users u join profiles p on p.user_id = u.id where u.email = $1 and p.status = 'active'", [mail])
    if (rows[0]) {
      const token = newToken()
      await pool.query("insert into auth.tokens(user_id, purpose, token_hash, expires_at) values ($1, 'reset', $2, now() + interval '1 hour')", [rows[0].id, sha(token)])
      await sendMail({ to: mail, subject: 'Reset your SAZY password',
        text: `Use this link within one hour to choose a new password:\n${config.appUrl}/?token=${token}#/reset-password\n\nIf you did not ask for this, ignore this email.` })
    }
    res.json({ ok: true })   // same answer whether or not the email exists
  } catch (e) { next(e) }
})

authRouter.post('/reset-password', loginLimit, async (req, res, next) => {
  try {
    await asAdmin(async (c) => {
      const { rows } = await c.query(
        `update auth.tokens t set used_at = now() from auth.users u
          where t.token_hash = $1 and t.purpose = 'reset' and t.used_at is null and t.expires_at > now() and u.id = t.user_id
          returning t.user_id, u.email`, [sha(String(req.body?.token ?? ''))])
      if (!rows[0]) throw new HttpError(400, 'This reset link is not valid or has expired')
      checkPassword(req.body?.password, rows[0].email)
      await c.query('update auth.users set password_hash = $2, failed_logins = 0, locked_until = null where id = $1', [rows[0].user_id, await bcrypt.hash(String(req.body.password), 12)])
      await c.query('update auth.refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [rows[0].user_id])
    })
    res.json({ ok: true })
  } catch (e) { next(e) }
})

// ---------- invitations (owner invites anyone, manager invites attendants for their own branch) ----------
export async function inviteUser(callerId, body) {
  const out = await asAdmin(async (c) => {
    const { rows: [caller] } = await c.query("select * from profiles where user_id = $1 and status = 'active'", [callerId])
    if (!caller) throw new HttpError(403, 'Your account is not active')
    let { full_name, role, branch_id } = body
    let mail = email(body.email)
    let request = null
    if (body.request_id) {
      const r = await c.query("select * from access_requests where id = $1 and status = 'approved' for update", [body.request_id])
      request = r.rows[0]
      if (!request) throw new HttpError(400, 'This access request is not approved')
      full_name = request.full_name; mail = request.email; branch_id = request.branch_id; role = 'attendant'
    }
    full_name = String(full_name ?? '').trim()
    if (!full_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) || !role) throw new HttpError(400, 'Name, email and role are required')
    if (caller.role === 'owner') {
      if (!['manager', 'it_admin', 'attendant'].includes(role)) throw new HttpError(400, 'Invalid role')
    } else if (caller.role === 'manager') {
      if (role !== 'attendant' || branch_id !== caller.branch_id) throw new HttpError(403, 'Managers can only invite attendants to their own branch')
    } else throw new HttpError(403, 'You are not allowed to invite people')
    if (['manager', 'attendant'].includes(role)) {
      if (!branch_id) throw new HttpError(400, 'A branch is required')
    } else branch_id = null

    const existing = await c.query('select u.id, p.role, p.branch_id, p.status from auth.users u left join profiles p on p.user_id = u.id where u.email = $1', [mail])
    let userId
    if (existing.rows[0]) {
      const e = existing.rows[0]
      if (e.status !== 'invited' || e.role !== role || e.branch_id !== branch_id) throw new HttpError(409, 'This email already has an account')
      userId = e.id   // re-send the invitation
    } else {
      userId = (await c.query('insert into auth.users(email) values ($1) returning id', [mail])).rows[0].id
      await c.query("insert into profiles(user_id, full_name, email, role, branch_id, status, invited_by) values ($1, $2, $3, $4, $5, 'invited', $6)",
        [userId, full_name, mail, role, branch_id, caller.user_id])
    }
    const token = newToken()
    await c.query("insert into auth.tokens(user_id, purpose, token_hash, expires_at) values ($1, 'invite', $2, now() + interval '72 hours')", [userId, sha(token)])
    if (request) await c.query("update access_requests set status = 'invited' where id = $1", [request.id])
    await c.query("insert into audit_log(actor_id, branch_id, action, entity, entity_id, new) values ($1, $2, 'user.invite', 'profiles', $3, $4)",
      [caller.user_id, branch_id, userId, JSON.stringify({ role, email: mail })])
    return { userId, mail, token, full_name }
  })
  let emailSent = true
  try {
    await sendMail({ to: out.mail, subject: 'You have been invited to SAZY',
      text: `Hello ${out.full_name},\n\nYou have been invited to the SAZY station system. Choose your password here (valid for 72 hours):\n${config.appUrl}/?token=${out.token}#/create-password` })
  } catch (error) {
    console.error('invite email failed', error.message)
    emailSent = false
  }
  return { ok: true, user_id: out.userId, email_sent: emailSent }
}