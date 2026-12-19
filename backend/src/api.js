
import { Router } from 'express'
import { asUser, pool } from './db.js'
import { HttpError, fromDatabase } from './errors.js'
import { requireAuth, revokeAllSessions } from './auth.js'

const ID = /^[a-z_][a-z0-9_]*$/
const OPERATORS = { eq: '=', neq: '<>', gte: '>=', lte: '<=', gt: '>', lt: '<' }

export function apiRouter(catalog) {
  const api = Router()

  // Public: active branches available for attendant registration.
  api.get('/public/branches', async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        "select id, name, city from branches where status = 'active' order by name"
      )
      res.json(rows)
    } catch (e) {
      next(e)
    }
  })

  // Authenticated attendant registration.
  api.post('/account/register-attendant', requireAuth, async (req, res, next) => {
    try {
      const { full_name, phone, branch_id } = req.body ?? {}

      if (!full_name || !branch_id) {
        throw new HttpError(400, 'Full name and branch are required')
      }

      const out = await asUser(req.userId, (c) =>
        c.query(
          `select public.register_attendant(
            p_full_name => $1,
            p_phone => $2,
            p_branch_id => $3
          ) as result`,
          [full_name, phone ?? null, branch_id]
        )
      )

      res.status(201).json(out.rows[0].result)
    } catch (e) {
      next(fromDatabase(e) ?? e)
    }
  })

  // Authenticated users can retrieve their profile,
  // including pending, rejected and disabled statuses.
  api.get('/me', requireAuth, async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `select user_id, full_name, email, phone, role, branch_id, status
         from profiles
         where user_id = $1`,
        [req.userId]
      )

      if (!rows[0]) {
        throw new HttpError(404, 'Profile not found')
      }

      res.json(rows[0])
    } catch (e) {
      next(e)
    }
  })

  // Read data. Database permissions and RLS control access.
  // GET /data/sales?status=needs_review&captured_at__gte=2026-12-01&order=captured_at.desc&limit=50&fields=id,status
  api.get('/data/:table', requireAuth, async (req, res, next) => {
    try {
      const cols = catalog.tables.get(req.params.table)
      if (!cols) throw new HttpError(404, 'Unknown data set')

      const { limit, order, fields, ...filters } = req.query
      const select = fields
        ? String(fields).split(',').map((f) => f.trim())
        : [...cols]

      if (select.some((f) => !cols.has(f))) {
        throw new HttpError(400, 'Unknown field requested')
      }

      const values = []
      const where = []

      for (const [key, raw] of Object.entries(filters)) {
        const [col, op = 'eq'] = key.split('__')

        if (!cols.has(col)) {
          throw new HttpError(400, `Unknown filter ${col}`)
        }

        if (op === 'in') {
          values.push(String(raw).split(','))
          where.push(`"${col}"::text = any($${values.length}::text[])`)
        } else if (op === 'null') {
          where.push(`"${col}" is ${String(raw) === 'true' ? '' : 'not '}null`)
        } else if (OPERATORS[op]) {
          values.push(raw)
          where.push(`"${col}" ${OPERATORS[op]} $${values.length}`)
        } else {
          throw new HttpError(400, `Unknown filter operator ${op}`)
        }
      }

      let orderSql = ''

      if (order) {
        const parts = String(order).split(',').map((o) => {
          const [col, dir = 'asc'] = o.split('.')

          if (!cols.has(col) || !['asc', 'desc'].includes(dir)) {
            throw new HttpError(400, 'Invalid order')
          }

          return `"${col}" ${dir}`
        })

        orderSql = ` order by ${parts.join(', ')}`
      }

      const requestedLimit = Number(limit) || 200
      const max = Math.min(Math.max(requestedLimit, 1), 1000)

      const sql = `select ${select.map((f) => `"${f}"`).join(', ')}
        from public."${req.params.table}"
        ${where.length ? 'where ' + where.join(' and ') : ''}
        ${orderSql}
        limit ${max}`

      const out = await asUser(req.userId, (c) => c.query(sql, values))
      res.json(out.rows)
    } catch (e) {
      next(fromDatabase(e) ?? e)
    }
  })

  // Execute approved database business functions.
  api.post('/rpc/:name', requireAuth, async (req, res, next) => {
    try {
      const params = catalog.functions.get(req.params.name)

      if (!params || !ID.test(req.params.name)) {
        throw new HttpError(404, 'Unknown action')
      }

      const args = req.body && typeof req.body === 'object'
        ? req.body
        : {}

      const names = Object.keys(args)

      if (names.some((n) => !params.has(n) || !ID.test(n))) {
        throw new HttpError(400, 'Unknown argument sent')
      }

      const values = names.map((n) =>
        args[n] !== null &&
        typeof args[n] === 'object' &&
        !Array.isArray(args[n])
          ? JSON.stringify(args[n])
          : args[n]
      )

      const sql = `select public.${req.params.name}(
        ${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}
      ) as result`

      const out = await asUser(req.userId, (c) => c.query(sql, values))

      if (req.params.name === 'disable_user' && args.p_user_id) {
        await revokeAllSessions(args.p_user_id)
      }

      res.json({ result: out.rows[0].result })
    } catch (e) {
      next(fromDatabase(e) ?? e)
    }
  })

  return api
}
