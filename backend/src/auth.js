import crypto from 'node:crypto'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import { config } from './config.js'
import { pool, asAdmin } from './db.js'
import { HttpError, fromDatabase } from './errors.js'

const sha = (value) =>
  crypto.createHash('sha256').update(value).digest('hex')

const newToken = () => crypto.randomBytes(32).toString('hex')

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12)

const ACCESS_MINUTES = 15
const REFRESH_DAYS = 30

const email = (value) =>
  String(value ?? '').trim().toLowerCase()

export function checkPassword(password, mail) {
  const p = String(password ?? '')

  if (p.length < 10 || p.length > 128) {
    throw new HttpError(400, 'Use a password of 10 to 128 characters')
  }

  // the same rules as frontend/src/components/PasswordRules.jsx
  if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9\s]/.test(p)) {
    throw new HttpError(400, 'The password needs a capital letter, a small letter, a number and a special character')
  }

  if (p.toLowerCase() === mail) {
    throw new HttpError(400, 'The password cannot be your email address')
  }
}

// The id of the logged-in person, or null when the token is missing, wrong or expired
export function tokenUser(req) {
  const header = req.headers.authorization ?? ''
  if (!header.startsWith('Bearer ')) return null

  try {
    return jwt.verify(header.slice(7), config.jwtSecret, {
      algorithms: ['HS256'],
      issuer: 'sazy'
    }).sub || null
  } catch {
    return null
  }
}

export function requireAuth(req, _res, next) {
  req.userId = tokenUser(req)
  if (req.userId) return next()

  next(new HttpError(401, req.headers.authorization
    ? 'Your session has expired. Please sign in again'
    : 'Please sign in'))
}

async function issueTokens(client, userId, family = crypto.randomUUID()) {
  const access = jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    issuer: 'sazy',
    subject: userId,
    expiresIn: ACCESS_MINUTES * 60
  })

  const refresh = newToken()

  const saved = await client.query(
    `insert into login.refresh_tokens
      (user_id, token_hash, expires_at, family)
     values ($1, $2, now() + ($3 || ' days')::interval, $4)
     returning id`,
    [userId, sha(refresh), String(REFRESH_DAYS), family]
  )

  const { rows } = await client.query(
    `select user_id, full_name, email, role, branch_id, must_change_password
     from profiles
     where user_id = $1`,
    [userId]
  )

  return {
    tokenId: saved.rows[0].id,
    session: {
      access_token: access,
      refresh_token: refresh,
      expires_in: ACCESS_MINUTES * 60,
      user: rows[0]
    }
  }
}

export async function revokeAllSessions(userId) {
  await pool.query(
    `update login.refresh_tokens
     set revoked_at = now()
     where user_id = $1
       and revoked_at is null`,
    [userId]
  )
}

const loginLimit = rateLimit({
  windowMs: 60_000,
  // counted per internet address, which a mobile network shares between many phones, so it is generous.
  // One account still locks for 15 minutes after 5 wrong passwords
  limit: Number(process.env.LOGIN_RATE_LIMIT ?? 150),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a minute' }
})

const registerLimit = rateLimit({
  windowMs: 60 * 60_000,
  // counted per IP address: a whole branch can share one connection
  limit: Number(process.env.REGISTER_RATE_LIMIT ?? 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again later' }
})

export const authRouter = Router()

// ---------- sign up (then wait for the branch manager) ----------
authRouter.post('/register-attendant', registerLimit, async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name ?? '').trim()
    const mail = email(req.body?.email)
    const phone = String(req.body?.phone ?? '').trim()
    const branchId = String(req.body?.branch_id ?? '').trim()
    const password = String(req.body?.password ?? '')

    if (!fullName || fullName.length > 120) {
      throw new HttpError(400, 'Enter a valid full name')
    }

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
      throw new HttpError(400, 'Enter a valid email address')
    }

    if (!phone || phone.length > 30) {
      throw new HttpError(400, 'Enter a valid phone number')
    }

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId)
    ) {
      throw new HttpError(400, 'Select a valid branch')
    }

    checkPassword(password, mail)

    const passwordHash = await bcrypt.hash(password, 12)

    const result = await asAdmin(async (client) => {
      const existing = await client.query(
        'select id from login.users where lower(email) = $1',
        [mail]
      )

      if (existing.rows.length) {
        throw new HttpError(409, 'An account with this email already exists')
      }

      const user = await client.query(
        `insert into login.users(email, password_hash)
         values ($1, $2)
         returning id`,
        [mail, passwordHash]
      )

      const userId = user.rows[0].id

      // Establish the identity used by auth.uid().
      await client.query('SET LOCAL ROLE authenticated')
      await client.query(
        `select set_config('request.jwt.claims', $1, true)`,
        [JSON.stringify({ sub: userId })]
      )

      const registration = await client.query(
        `select public.register_attendant(
          p_full_name => $1,
          p_phone => $2,
          p_branch_id => $3
        ) as result`,
        [fullName, phone, branchId]
      )

      return registration.rows[0].result
    })

    res.status(201).json({
      message:
        'Registration successful. Your account is awaiting branch manager approval.',
      ...result
    })
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'users_email_key') {
      return next(
        new HttpError(409, 'An account with this email already exists')
      )
    }

    next(fromDatabase(error) ?? error)
  }
})

// ---------- login ----------
authRouter.post('/login', loginLimit, async (req, res, next) => {
  try {
    const mail = email(req.body?.email)
    const password = String(req.body?.password ?? '')
    const bad = new HttpError(401, 'Incorrect email or password')
    const locked = new HttpError(429, 'Too many failed attempts. Try again in 15 minutes')

    // The password check is slow on purpose, so it runs before a database connection is taken
    const found = await pool.query(
      'select id, password_hash, locked_until from login.users where email = $1',
      [mail]
    )
    const login = found.rows[0]
    if (login?.locked_until && login.locked_until > new Date()) throw locked

    const passwordMatches = await bcrypt.compare(
      password,
      login?.password_hash ?? DUMMY_HASH
    )
    if (!login?.password_hash) throw bad

    const out = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `select
           u.id,
           u.password_hash,
           u.locked_until,
           p.status
         from login.users u
         join profiles p on p.user_id = u.id
         where u.id = $1
         for update of u`,
        [login.id]
      )

      const user = rows[0]

      // checked again: the password may have been reset, or the account locked, a moment ago
      if (!user || user.password_hash !== login.password_hash) {
        return { fail: bad }
      }

      if (user.locked_until && user.locked_until > new Date()) {
        return { fail: locked }
      }

      if (!passwordMatches) {
        await client.query(
          `update login.users
           set failed_logins = failed_logins + 1,
               locked_until = case
                 when failed_logins + 1 >= 5
                 then now() + interval '15 minutes'
                 else null
               end
           where id = $1`,
          [user.id]
        )

        // returned, not thrown, so the failed-attempt count is saved
        return { fail: bad }
      }

      if (user.status === 'pending_approval') {
        return {
          fail: new HttpError(
            403,
            'Your account is awaiting branch manager approval'
          )
        }
      }

      if (user.status === 'rejected') {
        return {
          fail: new HttpError(
            403,
            'Your registration was not approved. Contact your branch manager.'
          )
        }
      }

      if (user.status !== 'active') {
        return { fail: new HttpError(403, 'Your account is not active') }
      }

      await client.query(
        `update login.users
         set failed_logins = 0,
             locked_until = null
         where id = $1`,
        [user.id]
      )

      return (await issueTokens(client, user.id)).session
    })

    if (out.fail) {
      throw out.fail
    }

    res.json(out)
  } catch (error) {
    next(error)
  }
})

// ---------- refresh ----------
// Each refresh token is exchanged for a new one. On a weak network the new one can get lost on its way
// to the phone, so the old one keeps working until the new one has been used. After that it is dead.
authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = String(req.body?.refresh_token ?? '')

    const out = await asAdmin(async (client) => {
      // two tabs can ask at the same moment, so they take turns
      await client.query('select 1 from login.refresh_tokens where token_hash = $1 for update', [sha(token)])

      const { rows } = await client.query(
        `select r.id, r.user_id, r.family
         from login.refresh_tokens r
         join profiles p on p.user_id = r.user_id and p.status = 'active'
         where r.token_hash = $1
           and r.expires_at > now()
           and (r.revoked_at is null
             or exists (
               select 1
               from login.refresh_tokens n
               where n.id = r.replaced_by
                 and n.revoked_at is null
             ))`,
        [sha(token)]
      )

      const old = rows[0]
      if (!old) {
        throw new HttpError(401, 'Please sign in again')
      }

      const { tokenId, session } = await issueTokens(client, old.user_id, old.family ?? undefined)

      await client.query(
        `update login.refresh_tokens
         set revoked_at = coalesce(revoked_at, now()),
             replaced_by = coalesce(replaced_by, $2)
         where id = $1`,
        [old.id, tokenId]
      )

      return session
    })

    res.json(out)
  } catch (error) {
    next(error)
  }
})

// ---------- logout ----------
// Ends every token that came from this login
authRouter.post('/logout', async (req, res, next) => {
  try {
    await pool.query(
      `update login.refresh_tokens
       set revoked_at = now()
       where revoked_at is null
         and (token_hash = $1
           or family = (select family from login.refresh_tokens where token_hash = $1))`,
      [sha(String(req.body?.refresh_token ?? ''))]
    )

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})
