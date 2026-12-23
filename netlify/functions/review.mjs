import { canUseEa, serviceBlock } from '../lib/access.mjs'
import { verifiedGoogleOwner } from '../lib/review-google.mjs'
import { evaluateCopierAccount } from '../lib/auto-approve.mjs'
import { getEaBinaryInfo, saveEaBinary } from '../lib/ea-store.mjs'
import { getRepo } from '../lib/db.mjs'
import { getConfig } from '../lib/env.mjs'
import { probePartnershipApi } from '../lib/exness.mjs'
import { PRIVATE_HEADERS, bearerToken, csvCell, errJson, json, maskLogin, readJsonLimited, safeEqual, sameOrigin } from '../lib/http.mjs'
import { sendApprovalNotice } from '../lib/mailer.mjs'
import { notifyAdminTelegram } from '../lib/telegram.mjs'

function toMembersCsv(rows) {
  const header = ['อีเมล', 'วิธีสมัคร', 'ยอมรับเงื่อนไข', 'รับข่าวสาร', 'รับการตลาด', 'เวอร์ชันเงื่อนไข', 'แก้ไขล่าสุด UTC', 'วันที่ยอมรับ UTC']
  const lines = [header.map(csvCell).join(',')]
  for (const r of rows) {
    lines.push([
      r.email,
      r.signup_method,
      r.terms_accepted ? 'true' : 'false',
      r.newsletter_opt_in ? 'true' : 'false',
      r.marketing_opt_in ? 'true' : 'false',
      r.terms_version,
      r.updated_at || '',
      r.accepted_at || '',
    ].map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

function toConsentCsv(rows) {
  const header = ['อีเมล', 'วิธีสมัคร', 'ยอมรับเงื่อนไข', 'รับข่าวสาร', 'รับการตลาด', 'เวอร์ชันเงื่อนไข', 'แก้ไขล่าสุด UTC', 'เหตุการณ์']
  const lines = [header.map(csvCell).join(',')]
  for (const r of rows) {
    lines.push([
      r.email,
      r.signup_method,
      r.terms_accepted ? 'true' : 'false',
      r.newsletter_opt_in ? 'true' : 'false',
      r.marketing_opt_in ? 'true' : 'false',
      r.terms_version,
      r.created_at || '',
      r.event,
    ].map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

export async function handleReview(req, { repo = getRepo(), env, send = fetch, blobStore, now = Date.now() } = {}) {
  const cfg = getConfig(env)
  if (req.method !== 'POST' || !sameOrigin(req)) return errJson('Forbidden', 403, 'forbidden')
  if (req.headers.get('authorization')?.startsWith('Identity ')) {
    try {
      if (!(await verifiedGoogleOwner(req, { env, send }))) return errJson('Owner access required', 403, 'owner_required')
    } catch {
      return errJson('Identity unavailable', 503, 'identity_unavailable')
    }
  } else {
    if (!cfg.reviewReady) return errJson('Review key not configured', 503, 'not_configured')
    if (!safeEqual(bearerToken(req), cfg.reviewKey)) return errJson('Unauthorized', 401, 'unauthorized')
  }

  let body
  try {
    body = await readJsonLimited(req, 900_000)
  } catch (err) {
    return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid JSON', err?.status || 400, 'bad_json')
  }

  const nowIso = new Date(now).toISOString()

  if (body.action === 'vps-list' || body.action === 'vps-batch') {
    const batch = body.batch_no ?? null
    if (batch !== null && (!Number.isInteger(batch) || batch < 1 || batch > 999999)) {
      return errJson('Invalid batch number', 400, 'invalid_batch')
    }
    if (body.action === 'vps-list') {
      const after = Number(body.after ?? 0)
      if (!Number.isSafeInteger(after) || after < 0 || !['waiting','scheduled','completed'].includes(body.state)) {
        return errJson('Invalid filter', 400, 'invalid_filter')
      }
      return json({ ok: true, ...await repo.listVpsRequests(body.state, after, batch) })
    }
    const ids = body.request_ids
    if (!batch || body.checked !== true || !['scheduled','waiting','completed'].includes(body.to) ||
        !Array.isArray(ids) || !ids.length || ids.length > 50 || new Set(ids).size !== ids.length ||
        !ids.every(id => Number.isSafeInteger(id) && id > 0)) {
      return errJson('Check the selection and batch number', 400, 'invalid_selection')
    }
    const count = await repo.updateVpsBatch(ids, batch, body.to, nowIso)
    if (count !== ids.length) return errJson('Selection changed. Refresh the queue.', 409, 'refresh')
    return json({ ok: true, count })
  }

  if (body.action === 'upload-ea') {
    if (typeof body.base64 !== 'string' || !body.base64.trim()) return errJson('Missing base64 EA payload', 400, 'missing_ea')
    try {
      const buf = Buffer.from(body.base64.trim(), 'base64')
      const version = String(body.version || '1.00').slice(0, 16)
      const saved = await saveEaBinary(buf, { version, blobStore })
      return json({ ok: true, ...saved })
    } catch {
      return errJson('Invalid EA binary size (must be 1KB–512KB)', 400, 'invalid_ea')
    }
  }

  if (body.action === 'probe') {
    if (!cfg.partnerConfigured) return errJson('Partner URL not configured', 503, 'partner_missing')
    const probe = await probePartnershipApi(cfg, cfg.partnerCode, send, now)
    return json({ ok: true, ...probe })
  }

  if (body.action === 'list') {
    const [{ accounts, postbacks }, eaInfo] = await Promise.all([
      repo.listAdminOverview(),
      getEaBinaryInfo({ blobStore }),
    ])
    return json({
      ok: true,
      config: {
        destination: cfg.partnerUrl || null,
        copyStrategyUrl: cfg.copyStrategyUrl || null,
        copyEnrollmentOpen: cfg.copyEnrollmentOpen,
        minDepositUsd: cfg.minDepositUsd,
        maxDailyLossPct: cfg.maxDailyLossPct,
        exnessApiConfigured: cfg.exnessApiConfigured,
        postbackConfigured: cfg.postbackReady,
        ingestConfigured: cfg.ingestReady,
        mailConfigured: cfg.mailConfigured,
        telegramConfigured: cfg.telegramConfigured,
        eaUploaded: eaInfo.present,
        eaSource: eaInfo.source,
        eaSha256: eaInfo.sha256,
      },
      accounts: accounts.map((a) => ({
        id: a.id,
        member_email: a.member_email,
        exness_login: a.exness_login,
        account_type: a.account_type,
        vps_setup: a.vps_setup || null,
        service_path: a.service_path,
        aff_client: a.aff_client || null,
        ib_verified: Boolean(a.ib_verified),
        api_deposit_usd: Number(a.api_deposit_usd || 0),
        postback_deposit_usd: Number(a.postback_deposit_usd || 0),
        min_deposit_verified: Boolean(a.min_deposit_verified),
        status: a.status,
        has_license_key: Boolean(a.license_key_hash),
        key_hint: a.key_hint || null,
        last_seen_at: a.last_seen_at || null,
        ea_version: a.ea_version || null,
        verify_attempts: Number(a.verify_attempts || 0),
        last_checked_at: a.last_checked_at || null,
        next_check_at: a.next_check_at || null,
        last_verify_error: a.last_verify_error || null,
        updated_at: a.updated_at,
      })),
      postbacks,
    })
  }

  if (body.action === 'export-csv') {
    const which = body.which === 'consent' ? 'consent' : 'members'
    const rows = which === 'consent' ? await repo.exportConsentCsvRows() : await repo.exportMembersCsvRows()
    const csv = which === 'consent' ? toConsentCsv(rows) : toMembersCsv(rows)
    const filename = which === 'consent' ? 'consent-history.csv' : 'members.csv'
    return new Response(csv, {
      status: 200,
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  }

  const accountId = Number(body.account_id)
  if (!Number.isInteger(accountId) || accountId <= 0) return errJson('Invalid account_id', 400, 'invalid_account')
  const row = await repo.getCopierAccountById(accountId)
  if (!row) return errJson('Account not found', 404, 'not_found')
  const member = await repo.getMemberById(row.member_id)

  if (body.action === 'recheck') {
    const ev = await evaluateCopierAccount({
      repo,
      cfg,
      accountRow: row,
      member,
      actor: 'admin',
      issueKeyNow: false,
      send,
      now,
    })
    return json({ ok: true, outcome: ev.outcome, status: ev.account.status })
  }

  if (body.checked !== true) return errJson('Confirmation checkbox required', 400, 'check_required')

  if (body.action === 'vps-assist' || body.action === 'vps-complete') {
    if (!canUseEa(row, now)) return errJson('EA approval required', 403, 'not_approved')
    const [from, to] = body.action === 'vps-assist' ? ['requested', 'assisting'] : ['assisting', 'completed']
    const updated = await repo.transitionVps(row.id, from, to, nowIso)
    if (!updated) return errJson('Refresh the queue before continuing.', 409, 'refresh')
    await repo.logAudit({ copierAccountId: row.id, actor: 'admin', action: body.action, evidenceJson: { from, to }, nowIso })
    return json({ ok: true, vps_setup: to })
  }
  let targetStatus
  let patch = { updated_at: nowIso, next_check_at: null }
  if (body.action === 'approve' || body.action === 'reactivate') {
    const blocked = serviceBlock(row, cfg)
    if (blocked || row.last_verify_error === 'cent_required') {
      return errJson('Account type or service not eligible', 409, blocked || 'cent_required')
    }
    if (body.confirmCentAndDeposit !== true) return errJson('Confirm Cent, IB and minimum deposit', 400, 'proof_required')
    targetStatus = 'active'
    patch = { ...patch, status: 'active', ib_verified: true, ib_verified_at: row.ib_verified_at || nowIso, min_deposit_verified: true, last_verify_error: null }
  } else if (body.action === 'decline') {
    targetStatus = 'declined'
    patch = { ...patch, status: 'declined', license_key_hash: null, key_hint: null }
  } else if (body.action === 'suspend') {
    targetStatus = 'suspended'
    patch = { ...patch, status: 'suspended' }
  } else {
    return errJson('Unsupported action', 400, 'bad_action')
  }

  const updated = await repo.updateCopierAccount(row.id, patch, row)
  if (!updated) return errJson('Account changed. Refresh the queue.', 409, 'refresh')
  await repo.logAudit({
    copierAccountId: row.id,
    actor: 'admin',
    action: `admin_${body.action}`,
    evidenceJson: { prev_status: row.status, new_status: targetStatus, cent_ib_deposit_checked: targetStatus === 'active' },
    nowIso,
  })

  if (targetStatus === 'active') {
    if (member?.email) {
      await sendApprovalNotice({ cfg, to: member.email, loginMasked: maskLogin(updated.exness_login), servicePath: updated.service_path, send })
    }
    await notifyAdminTelegram(cfg, `✅ [Admin Approved]\nบัญชี ${maskLogin(updated.exness_login)} → ACTIVE`, send)
  } else {
    await notifyAdminTelegram(cfg, `🛑 [Admin ${body.action.toUpperCase()}]\nบัญชี ${maskLogin(updated.exness_login)} → ${targetStatus}`, send)
  }

  return json({ ok: true, status: updated.status })
}

export default async function reviewFn(req) {
  try {
    return await handleReview(req)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = { path: '/api/review' }
