import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import { config } from './config.js'
import { pool } from './db.js'
import { HttpError } from './errors.js'
import { authRouter, tokenUser } from './auth.js'
import { heldSalesRouter } from './held-sales.js'
import { apiRouter } from './api.js'
import { loadCatalog } from './catalog.js'

// What the app may read and call comes from the database. It is loaded on the first request and then
// kept, so the server always starts at once. If the load fails, the next request tries again.
let api
const apiRoutes = async (req, res, next) => {
  try {
    api ??= loadCatalog().then(apiRouter)
    const routes = await api
    routes(req, res, next)
  } catch (error) {
    api = undefined
    next(error)
  }
}

const app = express()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet())
app.use(cors({ origin: config.corsOrigins, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type', 'Authorization'] }))
app.use(express.json({ limit: '100kb' }))
// 300 requests a minute for each logged-in person. Phones on one network share an internet address,
// so only requests without a login are counted by address
app.use((req, _res, next) => { req.person = tokenUser(req); next() })
app.use(rateLimit({
  windowMs: 60_000,
  keyGenerator: (req) => req.person ?? req.ip,
  limit: (req) => (req.person ? 300 : 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute' }
}))

app.get('/health', async (_req, res) => {
  try { await pool.query('select 1'); res.json({ ok: true }) } catch { res.status(503).json({ ok: false }) }
})
app.use('/auth', authRouter)
app.use('/auth', heldSalesRouter)
app.use(apiRoutes)
app.use((_req, _res, next) => next(new HttpError(404, 'Not found')))
app.use((error, req, res, _next) => {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message })
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body' })
  console.error(error)
  // shown on the IT Admin Errors page. If the database itself is down, only the server log has it
  pool.query('select app.log_error($1, $2, $3, $4)', [req.method, req.path, error?.message ?? 'Unknown error', req.userId ?? null])
    .catch((e) => console.error('could not save the error:', e.message))
  res.status(500).json({ error: 'Something went wrong. Please try again' })
})

const server = app.listen(config.port, () => console.log(`SAZY API listening on ${config.port}`))
const stop = () => server.close(() => pool.end().then(() => process.exit(0)))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)