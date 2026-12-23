import { getRepo } from '../lib/db.mjs'
import { getConfig } from '../lib/env.mjs'
import {
  EMAIL_RE,
  OTP_TTL_MS,
  PRIVATE_HEADERS,
  SESSION_DAYS,
  SESSION_MS,
  buildSessionCookie,
  cookieNameFor,
  errJson,
  generateOtpCode,
  hmacHex,
  ipHash,
  json,
  normalizeEmail,
  randomToken,
  readCookieValue,
  readJsonLimited,
  safeEqual,
  sameOrigin,
  sha256Hex,
} from '../lib/http.mjs'
import { sendAuthEmail } from '../lib/mailer.mjs'

const EA_ONLINE_MS = 120_000

export async function getAuthenticatedMember(req, { repo, cfg, now = Date.now() }) {
  const url = new URL(req.url)
  const rawSid = readCookieValue(req, cookieNameFor(url))
  if (!rawSid || rawSid.length < 24) return null
  const sidHash = hmacHex(cfg.sessionKey, `sid:${rawSid}`)
  const row = await repo.getSessionMember(sidHash, new Date(now).toISOString())
  return row ? { member: row, sidHash } : null
}

function serializeAccountForMember(row, now = Date.now()) {
  const lastSeenMs = row.last_seen_at ? Date.parse(row.last_seen_at) : 0
  return {
    id: row.id,
    exness_login: row.exness_login,
    account_type: row.account_type,
    service_path: row.service_path,
    ib_verified: Boolean(row.ib_verified),
    api_deposit_usd: Number(row.api_deposit_usd || 0),
    postback_deposit_usd: Number(row.postback_deposit_usd || 0),
    min_deposit_verified: Boolean(row.min_deposit_verified),
    status: row.status,
    has_license_key: Boolean(row.license_key_hash),
    key_hint: row.key_hint || null,
    key_issued_at: row.key_issued_at || null,
    ea_connected: Boolean(lastSeenMs && now - lastSeenMs < EA_ONLINE_MS),
    last_seen_at: row.last_seen_at || null,
    ea_version: row.ea_version || null,
    verify_attempts: Number(row.verify_attempts || 0),
    last_checked_at: row.last_checked_at || null,
    next_check_at: row.next_check_at || null,
    last_verify_error: row.last_verify_error || null,
    updated_at: row.updated_at,
  }
}

async function createMemberSession({ repo, cfg, member, urlObj, now }) {
  const rawSid = randomToken(32)
  const sidHash = hmacHex(cfg.sessionKey, `sid:${rawSid}`)
  await repo.createSession({
    id: sidHash,
    memberId: member.id,
    expiresAtIso: new Date(now + SESSION_MS).toISOString(),
    nowIso: new Date(now).toISOString(),
  })
  return buildSessionCookie(urlObj, rawSid, SESSION_DAYS * 86400)
}

export async function handleAuth(req, ctx = {}, { repo = getRepo(), env, send = fetch, now = Date.now() } = {}) {
  const cfg = getConfig(env)
  if (!cfg.sessionReady) return errJson('Session key not configured', 503, 'not_configured')

  const url = new URL(req.url)
  const path = url.pathname
  const nowIso = new Date(now).toISOString()

  if (req.method === 'GET' && path === '/api/me') {
    const auth = await getAuthenticatedMember(req, { repo, cfg, now })
    const publicFlags = {
      partnerConfigured: cfg.partnerConfigured,
      copyStrategyConfigured: Boolean(cfg.copyStrategyUrl),
      copyStrategyUrl: cfg.copyStrategyUrl || null,
      minDepositUsd: cfg.minDepositUsd,
      maxDailyLossPct: cfg.maxDailyLossPct,
      termsVersion: cfg.termsVersion,
      mailConfigured: cfg.mailConfigured,
      exnessApiConfigured: cfg.exnessApiConfigured,
    }
    if (!auth) {
      return json({ authenticated: false, member: null, accounts: [], config: publicFlags })
    }
    const accRows = await repo.listCopierAccountsByMember(auth.member.id)
    return json({
      authenticated: true,
      member: {
        id: auth.member.id,
        email: auth.member.email,
        signup_method: auth.member.signup_method,
        terms_accepted: Boolean(auth.member.terms_accepted),
        newsletter_opt_in: Boolean(auth.member.newsletter_opt_in),
        marketing_opt_in: Boolean(auth.member.marketing_opt_in),
        terms_version: auth.member.terms_version,
        accepted_at: auth.member.accepted_at,
      },
      accounts: accRows.map((a) => serializeAccountForMember(a, now)),
      config: publicFlags,
    })
  }

  // Magic Link landing (GET)
  if (req.method === 'GET' && path === '/api/auth/magic') {
    const rawTok = (url.searchParams.get('token') || '').trim()
    if (rawTok.length < 24) {
      return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: '/?auth=invalid#portal' } })
    }
    const tokenHash = sha256Hex(rawTok)
    const otpRow = await repo.findOtpByTokenHash(tokenHash)
    if (!otpRow || Date.parse(otpRow.expires_at) <= now) {
      return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: '/?auth=expired#portal' } })
    }
    await repo.consumeOtp(otpRow.id, nowIso)
    const member = await repo.upsertMember({
      email: otpRow.email,
      signupMethod: 'magic_link',
      termsAccepted: true,
      newsletterOptIn: otpRow.newsletter_opt_in,
      marketingOptIn: otpRow.marketing_opt_in,
      termsVersion: otpRow.terms_version,
      nowIso,
    })
    await repo.recordConsentEvent({
      memberId: member.id,
      email: member.email,
      signupMethod: 'magic_link',
      termsAccepted: true,
      newsletterOptIn: member.newsletter_opt_in,
      marketingOptIn: member.marketing_opt_in,
      termsVersion: member.terms_version,
      event: 'magic_link_verified',
      nowIso,
    })
    const cookie = await createMemberSession({ repo, cfg, member, urlObj: url, now })
    return new Response(null, {
      status: 303,
      headers: { ...PRIVATE_HEADERS, Location: '/#portal', 'Set-Cookie': cookie },
    })
  }

  if (req.method !== 'POST' || !sameOrigin(req)) return errJson('Forbidden', 403, 'forbidden')

  if (path === '/api/auth/logout') {
    const auth = await getAuthenticatedMember(req, { repo, cfg, now })
    if (auth) await repo.deleteSession(auth.sidHash)
    return json({ ok: true }, 200, { 'Set-Cookie': buildSessionCookie(url, '', 0) })
  }

  let body
  try {
    body = await readJsonLimited(req, 8192)
  } catch (err) {
    return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid JSON', err?.status || 400, 'bad_json')
  }

  if (path === '/api/auth/request') {
    const email = normalizeEmail(body.email)
    const termsAccepted = body.terms_accepted === true
    const newsletterOptIn = body.newsletter_opt_in === true
    const marketingOptIn = body.marketing_opt_in === true
    const lang = body.lang === 'en' ? 'en' : 'th'

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return errJson('Invalid email address', 400, 'invalid_email')
    }
    if (!termsAccepted) {
      return errJson('Terms acceptance required', 400, 'terms_required')
    }

    const ipBucket = ipHash(cfg.sessionKey, ctx)
    const ipOk = await repo.checkRateLimit(ipBucket.hash, 12, ipBucket.expiresAt)
    const mailBucketKey = hmacHex(cfg.sessionKey, `otp:${Math.floor(now / 900000)}:${email}`)
    const mailOk = await repo.checkRateLimit(mailBucketKey, 5, new Date(now + 900000).toISOString())
    if (!ipOk || !mailOk) {
      return json({ ok: false, error: 'rate_limited', message: 'Too many requests' }, 429, { 'Retry-After': '900' })
    }

    const otpCode = generateOtpCode()
    const rawMagic = randomToken(28)
    const codeHash = hmacHex(cfg.sessionKey, `code:${email}:${otpCode}`)
    const tokenHash = sha256Hex(rawMagic)
    const magicUrl = `${url.origin}/api/auth/magic?token=${encodeURIComponent(rawMagic)}`

    await repo.createOtp({
      email,
      codeHash,
      tokenHash,
      signupMethod: 'email_otp',
      newsletterOptIn,
      marketingOptIn,
      termsVersion: cfg.termsVersion,
      expiresAtIso: new Date(now + OTP_TTL_MS).toISOString(),
    })

    const mailRes = await sendAuthEmail({ cfg, to: email, otpCode, magicUrl, lang, send })
    const out = {
      ok: true,
      sent: Boolean(mailRes.sent),
      mailConfigured: cfg.mailConfigured,
      expiresInSec: Math.round(OTP_TTL_MS / 1000),
    }
    // Strictly test-only echo flag (never enabled in production!)
    if (cfg.allowTestOtpEcho) {
      out.test_otp = otpCode
      out.test_magic_url = magicUrl
    }
    return json(out, 200)
  }

  if (path === '/api/auth/verify') {
    const email = normalizeEmail(body.email)
    const code = String(body.code || '').trim()
    if (!EMAIL_RE.test(email) || !/^[0-9]{6}$/.test(code)) {
      return errJson('Invalid email or 6-digit code', 400, 'invalid_input')
    }
    const otpRow = await repo.findLatestOtpByEmail(email)
    if (!otpRow || Date.parse(otpRow.expires_at) <= now) {
      return errJson('Code expired or not found', 401, 'otp_expired')
    }
    if (Number(otpRow.attempts || 0) >= 5) {
      await repo.consumeOtp(otpRow.id, nowIso)
      return errJson('Too many attempts, request a new code', 429, 'otp_locked')
    }
    const expectedHash = hmacHex(cfg.sessionKey, `code:${email}:${code}`)
    if (!safeEqual(expectedHash, otpRow.code_hash)) {
      await repo.bumpOtpAttempts(otpRow.id)
      return errJson('Incorrect verification code', 401, 'otp_invalid')
    }

    await repo.consumeOtp(otpRow.id, nowIso)
    const member = await repo.upsertMember({
      email,
      signupMethod: 'email_otp',
      termsAccepted: true,
      newsletterOptIn: otpRow.newsletter_opt_in,
      marketingOptIn: otpRow.marketing_opt_in,
      termsVersion: otpRow.terms_version,
      nowIso,
    })
    await repo.recordConsentEvent({
      memberId: member.id,
      email: member.email,
      signupMethod: 'email_otp',
      termsAccepted: true,
      newsletterOptIn: member.newsletter_opt_in,
      marketingOptIn: member.marketing_opt_in,
      termsVersion: member.terms_version,
      event: 'otp_verified',
      nowIso,
    })
    const cookie = await createMemberSession({ repo, cfg, member, urlObj: url, now })
    const accRows = await repo.listCopierAccountsByMember(member.id)
    return json(
      {
        ok: true,
        member: {
          id: member.id,
          email: member.email,
          terms_accepted: true,
          newsletter_opt_in: Boolean(member.newsletter_opt_in),
          marketing_opt_in: Boolean(member.marketing_opt_in),
          terms_version: member.terms_version,
        },
        accounts: accRows.map((a) => serializeAccountForMember(a, now)),
      },
      200,
      { 'Set-Cookie': cookie },
    )
  }

  return errJson('Not found', 404, 'not_found')
}

export default async function authFn(req, ctx) {
  try {
    return await handleAuth(req, ctx)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = {
  path: ['/api/me', '/api/auth/request', '/api/auth/verify', '/api/auth/magic', '/api/auth/logout'],
}
