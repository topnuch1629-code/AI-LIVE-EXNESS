import { destination } from '../../public/js/destination.mjs'
import { campaignSource } from '../../public/js/campaigns.mjs'
import { supported } from '../../public/js/locale-config.mjs'
import { isApproved, serializeAccount } from '../lib/access.mjs'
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

export async function getAuthenticatedMember(req, { repo, cfg, now = Date.now() }) {
  const url = new URL(req.url)
  const rawSid = readCookieValue(req, cookieNameFor(url))
  if (!rawSid || rawSid.length < 24) return null
  const sidHash = hmacHex(cfg.sessionKey, `sid:${rawSid}`)
  const row = await repo.getSessionMember(sidHash, new Date(now).toISOString())
  return row ? { member: row, sidHash } : null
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

// The request fixes the intent. Reveal membership only after single-use proof of email ownership.
async function verifiedMember(repo, otp, method, nowIso) {
  const acceptance = { email: otp.email, termsVersion: otp.terms_version, nowIso }
  if (otp.signup_method === 'member_login') return repo.acceptMemberLogin(acceptance)
  return repo.upsertMember({
    ...acceptance,
    signupMethod: method,
    termsAccepted: true,
    newsletterOptIn: otp.newsletter_opt_in,
    marketingOptIn: otp.marketing_opt_in,
  })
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
      copyEnrollmentOpen: cfg.copyEnrollmentOpen,
      minDepositUsd: cfg.minDepositUsd,
      maxDailyLossPct: cfg.maxDailyLossPct,
      termsVersion: cfg.termsVersion,
      mailConfigured: cfg.mailConfigured,
      exnessApiConfigured: cfg.exnessApiConfigured,
    }
    if (!auth) {
      return json({ authenticated: false, member: null, accounts: [], config: publicFlags })
    }
    const [accRows, vpsRequest] = await Promise.all([
      repo.listCopierAccountsByMember(auth.member.id),
      repo.getVpsRequest(auth.member.id).catch(() => ({ state: 'unavailable' })),
    ])
    return json({
      authenticated: true,
      vpsRequest,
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
      accounts: accRows.map((a) => serializeAccount(a, now)),
      config: {
        ...publicFlags,
        copyStrategyUrl: cfg.copyStrategyUrl && accRows.some(a => a.service_path === 'exness_copy' && isApproved(a, now))
          ? cfg.copyStrategyUrl : null,
      },
    })
  }

  // Magic Link landing (GET)
  if (req.method === 'GET' && path === '/api/auth/magic') {
    const lang = supported(url.searchParams.get('lang'))
    const portal = (reason = '') => {
      const params = new URLSearchParams()
      if (reason) params.set('auth', reason)
      if (lang) params.set('lang', lang)
      const tags = url.searchParams.getAll('utm_source')
      const source = tags.length === 1 && campaignSource(tags[0])
      if (source) params.set('utm_source', source)
      const goals = url.searchParams.getAll('goal')
      if (goals.length === 1 && destination(goals[0])) params.set('goal', goals[0])
      return '/' + (params.size ? '?' + params.toString() : '') + '#portal'
    }
    const rawTok = (url.searchParams.get('token') || '').trim()
    if (rawTok.length < 24) {
      return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: portal('invalid') } })
    }
    const tokenHash = sha256Hex(rawTok)
    const otpRow = await repo.findOtpByTokenHash(tokenHash)
    if (!otpRow || Date.parse(otpRow.expires_at) <= now) {
      return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: portal('expired') } })
    }
    if (!await repo.consumeOtp(otpRow.id, nowIso)) {
      return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: portal('expired') } })
    }
    const member = await verifiedMember(repo, otpRow, 'magic_link', nowIso)
    if (!member) return new Response(null, {
      status: 303, headers: { ...PRIVATE_HEADERS, Location: portal('member_missing') },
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
      headers: { ...PRIVATE_HEADERS, Location: portal(), 'Set-Cookie': cookie },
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
    if (body.intent !== undefined && !['sign_in', 'join'].includes(body.intent)) {
      return errJson('Invalid sign-in intent', 400, 'invalid_intent')
    }
    const termsAccepted = body.terms_accepted === true
    const newsletterOptIn = body.newsletter_opt_in === true
    const marketingOptIn = body.marketing_opt_in === true
    const lang = supported(body.lang) || 'th'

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
    const params = new URLSearchParams({ token: rawMagic, lang })
    const source = campaignSource(body.utm_source)
    if (source) params.set('utm_source', source)
    if (destination(body.goal)) params.set('goal', body.goal)
    const magicUrl = `${url.origin}/api/auth/magic?${params}`

    await repo.createOtp({
      email,
      codeHash,
      tokenHash,
      signupMethod: body.intent === 'sign_in' ? 'member_login' : 'email_otp',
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

    if (!await repo.consumeOtp(otpRow.id, nowIso)) return errJson('Code already used or expired', 401, 'otp_invalid')
    const member = await verifiedMember(repo, otpRow, 'email_otp', nowIso)
    if (!member) return errJson('No membership for this email', 409, 'member_missing')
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
        accounts: accRows.map((a) => serializeAccount(a, now)),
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
