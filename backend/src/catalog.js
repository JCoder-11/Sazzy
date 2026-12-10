import { pool } from './db.js'

// What the app is allowed to read and call, taken straight from the database permissions
export async function loadCatalog() {
  const tables = new Map()
  const t = await pool.query(`
    select c.relname as name, array_agg(a.attname::text order by a.attnum) as cols
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where n.nspname = 'public' and c.relkind in ('r','v') and has_table_privilege('authenticated', c.oid, 'select')
     group by c.relname`)
  for (const row of t.rows) tables.set(row.name, new Set(row.cols))
  const functions = new Map()
  const f = await pool.query(`
    select p.proname as name, coalesce(p.proargnames, '{}')::text[] as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')`)
  for (const row of f.rows) functions.set(row.name, new Set(row.args))
  return { tables, functions }
}