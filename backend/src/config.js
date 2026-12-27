const need = (key) => {
  if (!process.env[key]) throw new Error(`Missing environment variable ${key}`)
  return process.env[key]
}
const jwtSecret = need('JWT_SECRET')
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: need('DATABASE_URL'),
  dbSsl: process.env.DB_SSL === 'true',
  jwtSecret,
  corsOrigins: (process.env.CORS_ORIGIN ?? need('APP_URL')).split(',').map((s) => s.trim()),
}