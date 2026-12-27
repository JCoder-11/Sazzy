// Creates the first owner account.  Usage:  npm run create-owner -- owner@email.com "Full Name"
import readline from 'node:readline'
import bcrypt from 'bcryptjs'
import { pool } from '../db.js'
import { checkPassword } from '../auth.js'

const [mail, ...nameParts] = process.argv.slice(2)
const fullName = nameParts.join(' ').trim()
if (!mail || !fullName) { console.error('Usage: npm run create-owner -- owner@email.com "Full Name"'); process.exit(1) }

function askPassword() {
  if (process.env.OWNER_PASSWORD) return Promise.resolve(process.env.OWNER_PASSWORD)
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  rl._writeToOutput = (s) => { if (s.includes('Password')) process.stdout.write(s) }   // hide typing
  return new Promise((resolve) => rl.question('Password (10+ characters): ', (a) => { rl.close(); process.stdout.write('\n'); resolve(a) }))
}

const email = mail.toLowerCase()
const password = await askPassword()
checkPassword(password, email)
const hash = await bcrypt.hash(password, 12)
const client = await pool.connect()
try {
  await client.query('begin')
  if ((await client.query("select 1 from profiles where role = 'owner' and status = 'active'")).rowCount) throw new Error('An owner already exists')
  const { rows } = await client.query('insert into login.users(email, password_hash) values ($1, $2) returning id', [email, hash])
  await client.query("insert into profiles(user_id, full_name, email, role, status, activated_at) values ($1, $2, $3, 'owner', 'active', now())", [rows[0].id, fullName, email])
  await client.query('commit')
  console.log('Owner created:', email, '(user id', rows[0].id + ')')
} catch (error) {
  await client.query('rollback')
  console.error('Failed:', error.message)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}