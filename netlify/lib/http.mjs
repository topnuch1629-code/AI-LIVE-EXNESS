import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const SESSION_DAYS = 30
export const SESSION_MS = SESSION_DAYS * 86400 * 1000
export const OTP_TTL_MS = 10 * 60 * 1000
export const ACCOUNT_RE = /^[1-9][0-9]{4,19}$/
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Netlify-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

export function json(body, status = 200, extraHeaders = {}) {
  return Response.json(body, { status, headers: { ...PRIVATE_HEADERS, ...extraHeaders } })
}

export function errJson(message, status = 400, code = 'error') {
  return json({ ok: false, error: code, message }, status)
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const A = Buffer.from(a)
  const B = Buffer.from(b)
  return A.length === B.length && timingSafeEqual(A, B)
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

export function hmacHex(secret, value) {
  return createHmac('sha256', String(secret)).update(String(value)).digest('hex')
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString('base64url')
}

export function generateLicenseKey() {
  return 'aa_live_' + randomBytes(24).toString('base64url')
}

export function generateOtpCode() {
  const n = randomBytes(4).readUInt32BE(0) % 1000000
  return String(n).padStart(6, '0')
}

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().toLowerCase()
}

export function isLocalUrl(urlObj) {
  return urlObj.hostname === '127.0.0.1' || urlObj.hostname === 'localhost'
}

export function cookieNameFor(urlObj) {
  return isLocalUrl(urlObj) ? 'arena_sid' : '__Host-arena_sid'
}

export function buildSessionCookie(urlObj, rawSid, maxAgeSec = SESSION_DAYS * 86400) {
  const name = cookieNameFor(urlObj)
  const secure = isLocalUrl(urlObj) ? '' : '; Secure'
  return `${name}=${rawSid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`
}

export function readCookieValue(req, name) {
  const raw = req.headers.get('cookie') || ''
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const k = part.slice(0, idx).trim()
    if (k === name) return part.slice(idx + 1).trim()
  }
  return ''
}

export function sameOrigin(req) {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(req.url).origin
  } catch {
    return false
  }
}

export function bearerToken(req) {
  const h = req.headers.get('authorization') || ''
  const m = h.match(/^Bearer\s+(.+)$/i)
  return m ? m[1].trim() : ''
}

export async function readBodyLimited(req, maxBytes = 16384) {
  const len = Number(req.headers.get('content-length') || '0')
  if (Number.isFinite(len) && len > maxBytes) {
    const err = new Error('payload_too_large')
    err.status = 413
    throw err
  }
  const text = await req.text()
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    const err = new Error('payload_too_large')
    err.status = 413
    throw err
  }
  return text
}

export async function readJsonLimited(req, maxBytes = 32768) {
  const text = await readBodyLimited(req, maxBytes)
  if (!text.trim()) return {}
  return JSON.parse(text)
}

export function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}

export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@')
  if (!domain) return '***'
  const prefix = local.slice(0, Math.min(2, local.length))
  return `${prefix}***@${domain}`
}

export function maskLogin(login) {
  const s = String(login || '')
  if (s.length <= 4) return '****'
  return `${'*'.repeat(Math.max(2, s.length - 4))}${s.slice(-4)}`
}

export function ipHash(secret, ctx) {
  const ip = ctx?.ip || 'local'
  const bucket = Math.floor(Date.now() / 900000)
  return { hash: hmacHex(secret, `ip:${bucket}:${ip}`), expiresAt: new Date((bucket + 1) * 900000).toISOString() }
}
