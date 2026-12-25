import 'dotenv/config'
import express from 'express'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import mongoose from 'mongoose'
import nodemailer from 'nodemailer'
import { fileURLToPath } from 'url'

const { MONGODB_URI, SMTP_HOST, SMTP_PORT = 587, SMTP_USER, SMTP_PASS, CONTACT_TO, PORT = 5000, TRUST_PROXY } = process.env

const Lead = mongoose.model('Lead', new mongoose.Schema(
  { name: String, email: String, message: String }, { timestamps: true }))
if (MONGODB_URI) mongoose.connect(MONGODB_URI).catch(e => console.error('MongoDB:', e.message))

const mail = SMTP_HOST && nodemailer.createTransport({
  host: SMTP_HOST, port: Number(SMTP_PORT), secure: Number(SMTP_PORT) === 465,
  auth: { user: SMTP_USER, pass: SMTP_PASS }
})

const app = express()
if (TRUST_PROXY) app.set('trust proxy', Number(TRUST_PROXY))
app.use(helmet({ contentSecurityPolicy: false }), express.json({ limit: '10kb' }))

app.post('/api/contact', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5 }), async (req, res) => {
  const get = k => String(req.body?.[k] ?? '').trim()
  if (get('website')) return res.json({ ok: true }) // spam trap
  const d = { name: get('name').replace(/[\r\n]/g, ' '), email: get('email'), message: get('message') }
  const valid = d.name && d.name.length <= 120 && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(d.email) &&
    d.message && d.message.length <= 3000
  if (!valid) return res.status(400).json({ ok: false })

  const results = await Promise.allSettled([
    (async () => {
      if (mongoose.connection.readyState !== 1) throw new Error('Database not connected')
      await Lead.create(d)
    })(),
    (async () => {
      if (!mail) throw new Error('Email not configured')
      await mail.sendMail({ from: SMTP_USER, to: CONTACT_TO, replyTo: d.email,
        subject: `New enquiry from ${d.name}`, text: `${d.name}\n${d.email}\n\n${d.message}` })
    })()
  ])
  results.forEach(r => r.reason && console.error(r.reason.message))
  const ok = results.some(r => r.status === 'fulfilled')
  res.status(ok ? 200 : 500).json({ ok })
})

app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))))
app.listen(PORT, () => console.log(`Running on http://localhost:${PORT}`))
