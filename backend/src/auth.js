
import crypto from 'node:crypto'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import { config } from './config.js'
import { pool, asAdmin } from './db.js'
import { HttpError } from './errors.js'
import { sendMail } from './mail.js'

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
    const payload = jwt.verify(
      header.slice(7),
      config.jwtSecret,
      {
        algorithms: ['HS256'],
        issuer: 'sazy'
      }
    )

    if (!payload.sub) {
      throw new Error('Invalid token subject')
    }

    req.userId = payload.sub
    next()
  } catch {
    next(
      new HttpError(
        401,
        'Your session has expired. Please sign in again'
      )
    )
  }
}

async function issueTokens(client, userId) {
  const access = jwt.sign(
    {},
    config.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: 'sazy',
      subject: userId,
      expiresIn: ACCESS_MINUTES * 60
    }
  )

  const refresh = newToken()

  await client.query(
    `insert into auth.refresh_tokens
      (user_id, token_hash, expires_at)
     values ($1, $2, now() + ($3 || ' days')::interval)`,
    [userId, sha(refresh), String(REFRESH_DAYS)]
  )

  const { rows } = await client.query(
    `select user_id, full_name, role, branch_id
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
    `update auth.refresh_tokens
     set revoked_at = now()
     where user_id = $1
       and revoked_at is null`,
    [userId]
  )
}

const loginLimit = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many attempts. Please wait a minute'
  }
})

const mailLimit = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please try again later'
  }
})

const registerLimit = rateLimit({
  windowMs: 60 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many registration attempts. Please try again later'
  }
})

export const authRouter = Router()


authRouter.post(
  '/register-attendant',
  registerLimit,
  async (req, res, next) => {
    try {
      const fullName = String(
        req.body?.full_name ?? ''
      ).trim()

      const mail = email(req.body?.email)

      const phone = String(
        req.body?.phone ?? ''
      ).trim()

      const branchId = String(
        req.body?.branch_id ?? ''
      ).trim()

      const password = String(
        req.body?.password ?? ''
      )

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
          `select id
           from auth.users
           where lower(email) = $1`,
          [mail]
        )

        if (existing.rows.length) {
          throw new HttpError(
            409,
            'An account with this email already exists'
          )
        }

        const user = await client.query(
          `insert into auth.users(email, password_hash)
           values ($1, $2)
           returning id`,
          [mail, passwordHash]
        )

        const userId = user.rows[0].id

        // Establish the identity used by auth.uid().
        await client.query(
          'SET LOCAL ROLE authenticated'
        )

        await client.query(
          `select set_config(
            'request.jwt.claims',
            $1,
            true
          )`,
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
          new HttpError(
            409,
            'An account with this email already exists'
          )
        )
      }

      next(error)
    }
  }
)



authRouter.post('/login', loginLimit, async (req, res, next) => {
  try {
    const mail = email(req.body?.email)

    const password = String(
      req.body?.password ?? ''
    )

    const bad = new HttpError(
      401,
      'Incorrect email or password'
    )

    const out = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `select
           u.id,
           u.password_hash,
           u.failed_logins,
           u.locked_until,
           p.status
         from auth.users u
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

      if (
        user.locked_until &&
        user.locked_until > new Date()
      ) {
        return {
          fail: new HttpError(
            429,
            'Too many failed attempts. Try again in 15 minutes'
          )
        }
      }

      if (!passwordMatches) {
        await client.query(
          `update auth.users
           set failed_logins = failed_logins + 1,
               locked_until = case
                 when failed_logins + 1 >= 5
                 then now() + interval '15 minutes'
                 else null
               end
           where id = $1`,
          [user.id]
        )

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
        return {
          fail: new HttpError(
            403,
            'Your account is not active'
          )
        }
      }

      await client.query(
        `update auth.users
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



authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = String(
      req.body?.refresh_token ?? ''
    )

    const out = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `update auth.refresh_tokens r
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
        throw new HttpError(
          401,
          'Please sign in again'
        )
      }

      return issueTokens(client, rows[0].user_id)
    })

    res.json(out)
  } catch (error) {
    next(error)
  }
})



authRouter.post('/logout', async (req, res, next) => {
  try {
    await pool.query(
      `update auth.refresh_tokens
       set revoked_at = now()
       where token_hash = $1`,
      [sha(String(req.body?.refresh_token ?? ''))]
    )

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})



authRouter.post(
  '/forgot-password',
  mailLimit,
  async (req, res, next) => {
    try {
      const mail = email(req.body?.email)

      const { rows } = await pool.query(
        `select u.id
         from auth.users u
         join profiles p on p.user_id = u.id
         where u.email = $1
           and p.status = 'active'`,
        [mail]
      )

      if (rows[0]) {
        const token = newToken()

        await pool.query(
          `insert into auth.tokens
            (user_id, purpose, token_hash, expires_at)
           values (
             $1,
             'reset',
             $2,
             now() + interval '1 hour'
           )`,
          [rows[0].id, sha(token)]
        )

        await sendMail({
          to: mail,
          subject: 'Reset your SAZY password',
          text:
            `Use this link within one hour to choose your password:\n` +
            `${config.appUrl}/?token=${token}#/reset-password\n\n` +
            `If you did not request this, ignore this email.`
        })
      }

      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  }
)



authRouter.post(
  '/reset-password',
  loginLimit,
  async (req, res, next) => {
    try {
      await asAdmin(async (client) => {
        const { rows } = await client.query(
          `update auth.tokens t
           set used_at = now()
           from auth.users u
           where t.token_hash = $1
             and t.purpose = 'reset'
             and t.used_at is null
             and t.expires_at > now()
             and u.id = t.user_id
           returning t.user_id, u.email`,
          [sha(String(req.body?.token ?? ''))]
        )

        if (!rows[0]) {
          throw new HttpError(
            400,
            'This reset link is not valid or has expired'
          )
        }

        checkPassword(
          req.body?.password,
          rows[0].email
        )

        const passwordHash = await bcrypt.hash(
          String(req.body.password),
          12
        )

        await client.query(
          `update auth.users
           set password_hash = $2,
               failed_logins = 0,
               locked_until = null
           where id = $1`,
          [rows[0].user_id, passwordHash]
        )

        await client.query(
          `update auth.refresh_tokens
           set revoked_at = now()
           where user_id = $1
             and revoked_at is null`,
          [rows[0].user_id]
        )
      })

      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  }
)
