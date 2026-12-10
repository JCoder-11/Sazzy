import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { asUser, pool } from './db.js'
import { HttpError, fromDatabase } from './errors.js'
import { requireAuth, inviteUser, revokeAllSessions } from './auth.js'

const ID = /^[a-z_][a-z0-9_]*$/
const OPERATORS = { eq: '=', neq: '<>', gte: '>=', lte: '<=', gt: '>', lt: '<' }

export function apiRouter(catalog) {
  const api = Router()
  const publicLimit = rateLimit({ windowMs: 60 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please try again later' } })

  // ----- public (no login) -----
  api.get('/public/branches', async (_req, res, next) => {
    try {
      const { rows } = await pool.query("select id, name, city from branches where status = 'active' order by name")
      res.json(rows)
    } catch (e) { next(e) }
  })

  api.post('/public/request-access', publicLimit, async (req, res, next) => {
    try {
      const { full_name, email, phone, branch_id } = req.body ?? {}
      const out = await asUser(null, (c) => c.query('select public.request_access(p_full_name => $1, p_email => $2, p_phone => $3, p_branch_id => $4) as result',
        [full_name, email, phone ?? null, branch_id]), 'anon')
      res.json({ status: out.rows[0].result.status })
    } catch (e) { next(fromDatabase(e) ?? e) }
  })

  // ----- everything below needs a signed-in user -----
  api.get('/me', requireAuth, async (req, res, next) => {
    try {
      const { rows } = await pool.query('select user_id, full_name, email, role, branch_id, status from profiles where user_id = $1', [req.userId])
      if (!rows[0] || rows[0].status !== 'active') throw new HttpError(403, 'Your account is not active')
      res.json(rows[0])
    } catch (e) { next(e) }
  })

  // read data. The database decides which rows this person may see.
  // GET /data/sales?status=needs_review&captured_at__gte=2026-12-01&order=captured_at.desc&limit=50&fields=id,status
  api.get('/data/:table', requireAuth, async (req, res, next) => {
    try {
      const cols = catalog.tables.get(req.params.table)
      if (!cols) throw new HttpError(404, 'Unknown data set')
      const { limit, order, fields, ...filters } = req.query
      const select = fields ? String(fields).split(',').map((f) => f.trim()) : [...cols]
      if (select.some((f) => !cols.has(f))) throw new HttpError(400, 'Unknown field requested')
      const values = []
      const where = []
      for (const [key, raw] of Object.entries(filters)) {
        const [col, op = 'eq'] = key.split('__')
        if (!cols.has(col)) throw new HttpError(400, `Unknown filter ${col}`)
        if (op === 'in') {
          values.push(String(raw).split(',')); where.push(`"${col}"::text = any($${values.length}::text[])`)
        } else if (op === 'null') {
          where.push(`"${col}" is ${String(raw) === 'true' ? '' : 'not '}null`)
        } else if (OPERATORS[op]) {
          values.push(raw); where.push(`"${col}" ${OPERATORS[op]} $${values.length}`)
        } else throw new HttpError(400, `Unknown filter operator ${op}`)
      }
      let orderSql = ''
      if (order) {
        const parts = String(order).split(',').map((o) => {
          const [col, dir = 'asc'] = o.split('.')
          if (!cols.has(col) || !['asc', 'desc'].includes(dir)) throw new HttpError(400, 'Invalid order')
          return `"${col}" ${dir}`
        })
        orderSql = ` order by ${parts.join(', ')}`
      }
      const max = Math.min(Number(limit) || 200, 1000)
      const sql = `select ${select.map((f) => `"${f}"`).join(', ')} from public."${req.params.table}"${where.length ? ' where ' + where.join(' and ') : ''}${orderSql} limit ${max}`
      const out = await asUser(req.userId, (c) => c.query(sql, values))
      res.json(out.rows)
    } catch (e) { next(fromDatabase(e) ?? e) }
  })

  // run one of the SQL rules, e.g. POST /rpc/submit_sale with { "p": { ... } }
  api.post('/rpc/:name', requireAuth, async (req, res, next) => {
    try {
      const params = catalog.functions.get(req.params.name)
      if (!params || !ID.test(req.params.name)) throw new HttpError(404, 'Unknown action')
      const args = req.body && typeof req.body === 'object' ? req.body : {}
      const names = Object.keys(args)
      if (names.some((n) => !params.has(n) || !ID.test(n))) throw new HttpError(400, 'Unknown argument sent')
      const values = names.map((n) => (args[n] !== null && typeof args[n] === 'object' && !Array.isArray(args[n]) ? JSON.stringify(args[n]) : args[n]))
      const sql = `select public.${req.params.name}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`
      const out = await asUser(req.userId, (c) => c.query(sql, values))
      if (req.params.name === 'disable_user' && args.p_user_id) await revokeAllSessions(args.p_user_id)
      res.json({ result: out.rows[0].result })
    } catch (e) { next(fromDatabase(e) ?? e) }
  })

  api.post('/users/invite', requireAuth, async (req, res, next) => {
    try { res.json(await inviteUser(req.userId, req.body ?? {})) } catch (e) { next(fromDatabase(e) ?? e) }
  })

  return api
}