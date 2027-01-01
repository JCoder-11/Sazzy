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

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization ?? ''

  if (!header.startsWith('Bearer ')) {
    return next(new HttpError(401, 'Please sign in'))
  }

  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret, {
      algorithms: ['HS256'],
      issuer: 'sazy'
    })

    if (!payload.sub) {
      throw new Error('Invalid token subject')
    }

    req.userId = payload.sub
    next()
  } catch {
    next(new HttpError(401, 'Your session has expired. Please sign in again'))
  }
}

async function issueTokens(client, userId) {
  const access = jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    issuer: 'sazy',
    subject: userId,
    expiresIn: ACCESS_MINUTES * 60
  })

  const refresh = newToken()

  await client.query(
    `insert into login.refresh_tokens
      (user_id, token_hash, expires_at)
     values ($1, $2, now() + ($3 || ' days')::interval)`,
    [userId, sha(refresh), String(REFRESH_DAYS)]
  )

  const { rows } = await client.query(
    `select user_id, full_name, email, role, branch_id, must_change_password
     from profiles
     where user_id = $1`,
    [userId]
  )

  return {
    access_token: access,
    refresh_token: refresh,
    expires_in: ACCESS_MINUTES * 60,
    user: rows[0]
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
  // counted per IP address. One account still locks for 15 minutes after 5 wrong passwords
  limit: Number(process.env.LOGIN_RATE_LIMIT ?? 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a minute' }
})

const registerLimit = rateLimit({
  windowMs: 60 * 60_000,
  // counted per IP address: a whole branch can share one connection
  limit: Number(process.env.REGISTER_RATE_LIMIT ?? 30),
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
    if (error.code === '23505') {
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

    const out = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `select
           u.id,
           u.password_hash,
           u.failed_logins,
           u.locked_until,
           p.status
         from login.users u
         join profiles p on p.user_id = u.id
         where u.email = $1
         for update of u`,
        [mail]
      )

      const user = rows[0]

      const passwordMatches = await bcrypt.compare(
        password,
        user?.password_hash ?? DUMMY_HASH
      )

      if (!user || !user.password_hash) {
        return { fail: bad }
      }

      if (user.locked_until && user.locked_until > new Date()) {
        return {
          fail: new HttpError(
            429,
            'Too many failed attempts. Try again in 15 minutes'
          )
        }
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

      return issueTokens(client, user.id)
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
authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = String(req.body?.refresh_token ?? '')

    const out = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `update login.refresh_tokens r
         set revoked_at = now()
         where r.token_hash = $1
           and r.revoked_at is null
           and r.expires_at > now()
           and exists (
             select 1
             from profiles p
             where p.user_id = r.user_id
               and p.status = 'active'
           )
         returning r.user_id`,
        [sha(token)]
      )

      if (!rows[0]) {
        throw new HttpError(401, 'Please sign in again')
      }

      return issueTokens(client, rows[0].user_id)
    })

    res.json(out)
  } catch (error) {
    next(error)
  }
})

// ---------- logout ----------
authRouter.post('/logout', async (req, res, next) => {
  try {
    await pool.query(
      `update login.refresh_tokens
       set revoked_at = now()
       where token_hash = $1`,
      [sha(String(req.body?.refresh_token ?? ''))]
    )

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})