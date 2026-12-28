import pg from 'pg'
import { config } from './config.js'

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
})

// Without this, a connection dropped by Supabase while idle would crash the whole backend
pool.on('error', (error) => console.error('idle database connection lost:', error.message))

// Runs fn inside ONE transaction as the logged-in user. The database then applies
// row-level security and the SQL rules for that user's role and branch.
export async function asUser(userId, fn, role = 'authenticated') {
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(`set local role ${role === 'anon' ? 'anon' : 'authenticated'}`)
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId ?? null })])
    const result = await fn(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

// Runs fn in a transaction with full rights. Only for login and account setup.
export async function asAdmin(fn) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await fn(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}