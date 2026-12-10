import nodemailer from 'nodemailer'
import { config } from './config.js'

const transport = config.mail.host
  ? nodemailer.createTransport({
      host: config.mail.host, port: config.mail.port, secure: config.mail.port === 465,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
    })
  : nodemailer.createTransport({ jsonTransport: true })   // development: prints the email instead of sending

export async function sendMail({ to, subject, text }) {
  const info = await transport.sendMail({ from: config.mail.from, to, subject, text })
  if (!config.mail.host) console.log('[mail:dev]', JSON.stringify({ to, subject, text }))
  return info
}