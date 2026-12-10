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
  appUrl: need('APP_URL').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGIN ?? process.env.APP_URL).split(',').map((s) => s.trim()),
  mail: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.MAIL_FROM ?? 'SAZY <no-reply@localhost>',
  },
}
if (config.env === 'production' && !config.mail.host) throw new Error('SMTP_HOST is required in production')