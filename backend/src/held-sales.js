// Offline sales from an attendant whose account was disabled before the phone could sync.
// The phone can no longer sign in, so it proves who it is with the refresh token it still has.
// The sales are only kept for the owner to review. Nothing is posted here.
import crypto from 'node:crypto'
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { asAdmin } from './db.js'
import { HttpError, fromDatabase } from './errors.js'

const limit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a minute' }
})

export const heldSalesRouter = Router()

heldSalesRouter.post('/held-sales', limit, async (req, res, next) => {
  try {
    const token = String(req.body?.refresh_token ?? '')
    const sales = req.body?.sales

    if (!Array.isArray(sales) || sales.length < 1 || sales.length > 50 ||
        sales.some((s) => !s || typeof s !== 'object' || Array.isArray(s))) {
      throw new HttpError(400, 'Send between 1 and 50 sales')
    }

    const results = await asAdmin(async (client) => {
      const { rows } = await client.query(
        `select t.user_id
         from login.refresh_tokens t
         join profiles p on p.user_id = t.user_id
         where t.token_hash = $1
           and t.expires_at > now()
           and p.status = 'disabled'
           and p.role = 'attendant'`,
        [crypto.createHash('sha256').update(token).digest('hex')]
      )

      if (!rows[0]) {
        throw new HttpError(401, 'Please sign in')
      }

      const userId = rows[0].user_id

      // so the audit log shows whose phone sent the sales
      await client.query(
        `select set_config('request.jwt.claims', $1, true)`,
        [JSON.stringify({ sub: userId })]
      )

      const out = []
      for (const sale of sales) {
        const held = await client.query(
          'select app.hold_sale($1, $2) as result',
          [userId, JSON.stringify(sale)]
        )
        out.push(held.rows[0].result)
      }
      return out
    })

    res.json({ results })
  } catch (error) {
    next(fromDatabase(error) ?? error)
  }
})