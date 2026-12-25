import { campaignIds, campaignSource } from '../../public/js/campaigns.mjs'
import { sourceReady } from '../lib/member-signals.mjs'
import { canUseEa, serializeAccount, serviceBlock } from '../lib/access.mjs'
import { notifyAdminTelegram } from '../lib/telegram.mjs'
import { evaluateCopierAccount } from '../lib/auto-approve.mjs'
import { loadEaBinary } from '../lib/ea-store.mjs'
import { getRepo } from '../lib/db.mjs'
import { getConfig } from '../lib/env.mjs'
import {
  ACCOUNT_RE,
  PRIVATE_HEADERS,
  buildSessionCookie,
  errJson,
  generateLicenseKey,
  ipHash,
  json,
  randomToken,
  readJsonLimited,
  sameOrigin,
  sha256Hex,
} from '../lib/http.mjs'
import { getAuthenticatedMember } from './auth.mjs'

export async function handleCopierMember(req, ctx = {}, { repo = getRepo(), env, send = fetch, blobStore, now = Date.now() } = {}) {
  const cfg = getConfig(env)
  if (!cfg.sessionReady) return errJson('Session key not configured', 503, 'not_configured')

  const url = new URL(req.url)
  const path = url.pathname
  const nowIso = new Date(now).toISOString()

  if (req.method !== 'POST' || !sameOrigin(req)) return errJson('Forbidden', 403, 'forbidden')

  // Public IB handoff (records click_id linked to member if signed in)
  if (path === '/api/register') {
    if (!cfg.partnerConfigured) return errJson('Partner link not configured', 503, 'not_configured')
    let source
    let eligible = ''
    let requestedPath
    const ct = (req.headers.get('content-type') || '').toLowerCase()
    if (ct.includes('application/json')) {
      const b = await readJsonLimited(req, 4096)
      source = campaignSource(b?.utm_source)
      eligible = b?.eligible === true || b?.eligible === 'yes' ? 'yes' : ''
      requestedPath = b?.service_path
    } else {
      const form = await req.formData()
      const tags = form.getAll('utm_source')
      if (tags.length === 1) source = campaignSource(tags[0])
      eligible = String(form.get('eligible') || '')
      requestedPath = form.get('service_path')
    }
    if (eligible !== 'yes') return errJson('Eligibility confirmation required', 400, 'eligibility_required')

    // A demo visit is a referral only, never a copier service or entitlement.
    const servicePath = ['exness_demo', 'exness_copy'].includes(requestedPath) ? requestedPath : 'mt5_vps_ea'
    if (servicePath === 'exness_copy' && !cfg.copyEnrollmentOpen) {
      return errJson('Copy strategy not available', 409, 'strategy_unavailable')
    }
    const auth = await getAuthenticatedMember(req, { repo, cfg, now })
    const clickId = 'ck_' + randomToken(16)
    await repo.recordReferralClick({
      clickId,
      memberId: auth?.member?.id ?? null,
      partnerCode: cfg.partnerCode,
      servicePath,
      nowIso,
    })

    // Use the exact campaign link format issued by Exness. partnerConfigured
    // already validated the IB code. Never forward a client URL, ID or extra parameters.
    const target = new URL(`https://one.exnessonelink.com/a/${cfg.partnerCode}/`)
    target.searchParams.set('campaign', campaignIds[source || 'website'])
    target.searchParams.set('clickid', clickId)

    return new Response(null, {
      status: 303,
      headers: {
        ...PRIVATE_HEADERS,
        Location: target.toString(),
        'Referrer-Policy': 'no-referrer',
      },
    })
  }

  // All remaining routes require an authenticated member session
  const auth = await getAuthenticatedMember(req, { repo, cfg, now })
  if (!auth) return errJson('Sign in required', 401, 'unauthorized')
  const { member, sidHash } = auth

  if (path === '/api/copier/download') {
    const accounts = await repo.listCopierAccountsByMember(member.id)
    const active = accounts.some((a) => canUseEa(a, now))
    if (!active) return errJson('Active approved account required', 403, 'not_approved')
    const ea = await loadEaBinary({ blobStore })
    if (!ea) return errJson('EA binary not uploaded yet — upload via /review.html', 503, 'ea_unavailable')
    return new Response(ea.buffer, {
      status: 200,
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${ea.filename}"`,
        'X-EA-SHA256': ea.sha256,
        'X-EA-Source': ea.source,
      },
    })
  }

  if (path === '/api/copier/erase') {
    await repo.deleteSession(sidHash)
    await repo.deleteMember(member.id)
    return json({ ok: true, removed: true }, 200, { 'Set-Cookie': buildSessionCookie(url, '', 0) })
  }

  let body
  try {
    body = await readJsonLimited(req, 4096)
  } catch (err) {
    return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid JSON', err?.status || 400, 'bad_json')
  }

  if (path === '/api/copier/vps-waitlist') {
    const join = body.action === 'join'
    if (!join && body.action !== 'withdraw') return errJson('Unknown action', 400, 'bad_action')
    if (join && body.consent !== true) return errJson('Contact consent required', 400, 'consent_required')
    const id = join ? null : Number(body.request_id)
    if (!join && (!Number.isSafeInteger(id) || id < 1)) return errJson('Invalid request', 400, 'invalid_request')
    if (join) {
      const existing = await repo.getVpsRequest(member.id)
      if (existing) return json({ ok: true, vpsRequest: existing })
      const bucket = sha256Hex('vps-wait:' + member.id + ':' + Math.floor(now / 3600000))
      if (!await repo.checkRateLimit(bucket, 5, new Date(now + 3600000).toISOString())) {
        return errJson('Too many registrations', 429, 'rate_limited')
      }
    }
    const changed = await repo.writeVpsRequest(member.id, id, nowIso)
    if (!changed) {
      const current = await repo.getVpsRequest(member.id)
      if (join && current) return json({ ok: true, vpsRequest: current })
      return errJson('The request changed. Refresh the list.', 409, 'refresh')
    }
    await notifyAdminTelegram(cfg,
      `AI Arena · VPS waitlist #${changed.id} · ${changed.state}\n${cfg.publicBaseUrl}/review.html#vpsBatches`, send)
    return json({ ok: true, vpsRequest: join ? changed : null })
  }

  if (path === '/api/copier/verify') {
    const login = String(body.exness_login || '').trim()
    const accountType = body.account_type ?? 'cent'
    const servicePath = body.service_path ?? 'mt5_vps_ea'
    const block = serviceBlock({ account_type: accountType, service_path: servicePath }, cfg)
    if (block) return errJson('Check account type and available service', 422, block)
    if (!ACCOUNT_RE.test(login)) return errJson('Invalid Exness MT5 account number', 400, 'invalid_login')
    if (body.consent !== true) return errJson('Verification consent required', 400, 'consent_required')

    const bucket = ipHash(cfg.sessionKey, ctx)
    const allowed = await repo.checkRateLimit(sha256Hex('copier:' + bucket.hash), 6, bucket.expiresAt)
    if (!allowed) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': '900' })

    const latestClick = await repo.getLatestClickForMember(member.id)
    const { row, created } = await repo.createOrGetCopierAccount({
      memberId: member.id,
      exnessLogin: login,
      clickId: latestClick?.click_id || null,
      accountType,
      servicePath,
      nowIso,
    })

    // Prevent another member from hijacking an already-claimed Exness account login
    if (row.member_id !== member.id) {
      return errJson('This trading account number is already linked to another member.', 409, 'conflict')
    }

    if (row.service_path !== servicePath || row.account_type !== accountType) {
      return errJson('This account already has a different service. Contact the owner for review.', 409, 'service_conflict')
    }
    if (created) {
      await repo.recordConsentEvent({
        memberId: member.id,
        email: member.email,
        signupMethod: member.signup_method,
        termsAccepted: true,
        newsletterOptIn: member.newsletter_opt_in,
        marketingOptIn: member.marketing_opt_in,
        termsVersion: member.terms_version,
        event: 'account_submitted',
        nowIso,
      })
    }

    const ev = await evaluateCopierAccount({
      repo,
      cfg,
      accountRow: row,
      member,
      actor: 'auto_api',
      issueKeyNow: true,
      send,
      now,
    })

    return json({
      ok: true,
      outcome: ev.outcome,
      account: serializeAccount(ev.account, now),
      license_key: ev.plaintextLicenseKey, // returned ONCE if newly auto-approved
      min_deposit_usd: cfg.minDepositUsd,
    })
  }

  if (path === '/api/copier/recheck') {
    const accountId = Number(body.account_id)
    if (!Number.isInteger(accountId) || accountId <= 0) return errJson('Invalid account_id', 400, 'invalid_account')
    const row = await repo.getCopierAccountById(accountId)
    if (!row || row.member_id !== member.id) return errJson('Account not found', 404, 'not_found')

    const bucket = ipHash(cfg.sessionKey, ctx)
    const allowed = await repo.checkRateLimit(sha256Hex('copier:' + bucket.hash), 6, bucket.expiresAt)
    if (!allowed) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': '900' })

    const ev = await evaluateCopierAccount({
      repo,
      cfg,
      accountRow: row,
      member,
      actor: 'member',
      issueKeyNow: true,
      send,
      now,
    })
    return json({
      ok: true,
      outcome: ev.outcome,
      account: serializeAccount(ev.account, now),
      license_key: ev.plaintextLicenseKey,
      min_deposit_usd: cfg.minDepositUsd,
    })
  }

  if (path === '/api/copier/signal-choice') {
    const { account_id: id, enable, revision } = body || {}
    if (!Number.isSafeInteger(id) || id < 1 || typeof enable !== 'boolean' || !Number.isSafeInteger(revision)) {
      return errJson('Invalid choice', 400, 'invalid_choice')
    }
    const row = await repo.getCopierAccountById(id)
    if (!row || row.member_id !== member.id) return errJson('Account not found', 404, 'not_found')
    if (!canUseEa(row, now) || !row.license_key_hash) return errJson('EA approval required', 403, 'not_approved')
    const account = serializeAccount(row, now)
    if (revision !== account.signal_revision) return errJson('Refresh required', 409, 'refresh')
    if (enable) {
      if (body.consent !== true || body.version !== 'signals-v1') return errJson('Consent required', 400, 'consent_required')
      if (!account.ea_connected || !sourceReady(await repo.getLatestTelemetry(), now)) {
        return errJson('Connection unavailable', 409, 'signal_unavailable')
      }
    }
    if (account.signal_enabled === enable) return json({ ok: true, account })
    const changed = await repo.setSignalChoice(row, enable, nowIso, cfg.termsVersion)
    if (!changed) return errJson('Refresh required', 409, 'refresh')
    return json({ ok: true, account: serializeAccount(changed, now) })
  }

  if (path === '/api/copier/vps-setup') {
    const id = Number(body.account_id)
    if (!Number.isSafeInteger(id) || id < 1) return errJson('Invalid account', 400, 'invalid_account')
    const row = await repo.getCopierAccountById(id)
    if (!row || row.member_id !== member.id) return errJson('Account not found', 404, 'not_found')
    if (!canUseEa(row, now)) return errJson('EA approval required', 403, 'not_approved')
    if (body.action !== 'request' || body.consent !== true) return errJson('Consent required', 400, 'consent_required')
    if (row.vps_setup) return json({ ok: true, status: row.vps_setup })
    const updated = await repo.transitionVps(row.id, null, 'requested', nowIso)
    if (!updated) return errJson('Request already changed', 409, 'refresh')
    await repo.logAudit({ copierAccountId: id, actor: 'member', action: 'vps_help_requested',
      evidenceJson: { consent: true, terms_version: cfg.termsVersion }, nowIso })
    await notifyAdminTelegram(cfg, `AI Arena · VPS setup request #${id}\n${cfg.publicBaseUrl}/review.html`, send)
    return json({ ok: true, status: updated.vps_setup })
  }

  if (path === '/api/copier/license/rotate') {
    const accountId = Number(body.account_id)
    if (!Number.isInteger(accountId) || accountId <= 0) return errJson('Invalid account_id', 400, 'invalid_account')
    const row = await repo.getCopierAccountById(accountId)
    if (!row || row.member_id !== member.id) return errJson('Account not found', 404, 'not_found')
    if (!canUseEa(row, now)) return errJson('Account must be active first', 403, 'not_active')

    const plaintext = generateLicenseKey()
    const updated = await repo.updateCopierAccount(row.id, {
      license_key_hash: sha256Hex(plaintext),
      key_hint: plaintext.slice(-4),
      key_issued_at: nowIso,
      last_seen_at: null,
      ea_version: null,
      updated_at: nowIso,
    }, row)
    if (!updated) return errJson('Account changed. Refresh and try again.', 409, 'refresh')
    await repo.logAudit({
      copierAccountId: row.id,
      actor: 'member',
      action: 'license_rotated',
      evidenceJson: { key_hint: updated.key_hint },
      nowIso,
    })
    return json({
      ok: true,
      license_key: plaintext,
      account: serializeAccount(updated, now),
    })
  }

  return errJson('Not found', 404, 'not_found')
}

export default async function copierMember(req, ctx) {
  try {
    return await handleCopierMember(req, ctx)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = {
  path: [
    '/api/register',
    '/api/copier/verify',
    '/api/copier/signal-choice',
    '/api/copier/recheck',
    '/api/copier/license/rotate',
    '/api/copier/vps-setup',
    '/api/copier/vps-waitlist',
    '/api/copier/download',
    '/api/copier/erase',
  ],
}
