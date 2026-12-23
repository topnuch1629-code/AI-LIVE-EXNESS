import { serviceBlock } from './access.mjs'
import { lookupClientAccount, lookupClientReport, reportReady } from './exness.mjs'
import { generateLicenseKey, maskEmail, maskLogin, sha256Hex } from './http.mjs'
import { sendApprovalNotice } from './mailer.mjs'
import { notifyAdminTelegram } from './telegram.mjs'

const BACKOFF_MINUTES = [2, 5, 15, 60]
const MAX_RETRY_HOURS = 72

export function computeNextCheckAt(attempts, createdAtIso, nowMs = Date.now()) {
  const createdMs = Date.parse(createdAtIso || '') || nowMs
  if (nowMs - createdMs >= MAX_RETRY_HOURS * 3600 * 1000) return null
  const mins = BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length - 1)]
  return new Date(nowMs + mins * 60 * 1000).toISOString()
}

export async function evaluateCopierAccount({
  repo,
  cfg,
  accountRow,
  member,
  actor = 'auto_api',
  issueKeyNow = false,
  send = fetch,
  now = Date.now(),
}) {
  // A stale callback must never undo an owner's decision or revoke an active license.
  if (!['pending_ib', 'pending_deposit', 'pending_verification'].includes(accountRow.status)) {
    return { account: accountRow, outcome: accountRow.status, plaintextLicenseKey: null }
  }
  const nowIso = new Date(now).toISOString()
  const attempts = Number(accountRow.verify_attempts || 0) + 1
  const minDeposit = cfg.minDepositUsd

  // Layer 2: Exness Partnership API (IB attribution + deposit/FTD if exposed)
  let apiRes = { status: 'offline', reason: 'not_configured', ibVerified: false, affClient: null, depositUsd: null }
  if (reportReady(cfg) && cfg.partnerConfigured) {
    apiRes = await lookupClientAccount(cfg, cfg.partnerCode, accountRow.exness_login, send, now)
  }

  const affClient = apiRes.affClient || null
  const ibVerified = apiRes.status === 'match' && apiRes.ibVerified === true
  const ibVerifiedAt = ibVerified ? accountRow.ib_verified_at || nowIso : null
  let apiDepositUsd = ibVerified && Number.isFinite(apiRes.depositUsd) ? apiRes.depositUsd : 0
  if (ibVerified && !Number.isFinite(apiRes.depositUsd) && affClient) {
    const client = await lookupClientReport(cfg, cfg.partnerCode, affClient, send, now)
    if (client.status === 'match' && Number.isFinite(client.depositUsd)) apiDepositUsd = client.depositUsd
  }

  // A click may wake the queue but cannot prove a deposit for this client.
  const postbackDepositUsd = ibVerified && affClient
    ? await repo.sumPostbackDeposits({ affClient })
    : 0

  const bestDepositUsd = Math.max(apiDepositUsd, postbackDepositUsd)
  const blocked = serviceBlock(accountRow, cfg)
  const clientOnly = bestDepositUsd >= minDeposit && !(apiRes.depositUsd >= minDeposit)
  const ambiguousDeposit = !!(ibVerified && !blocked && apiRes.reportType === 'cent' && clientOnly &&
    (!affClient || !await repo.reserveClientDeposit(accountRow.id, affClient)))
  const minDepositVerified = bestDepositUsd >= minDeposit && !ambiguousDeposit

  let nextStatus = accountRow.status
  let errorCode = null
  let plaintextLicenseKey = null
  let licenseKeyHash = accountRow.license_key_hash || null
  let keyHint = accountRow.key_hint || null
  let keyIssuedAt = accountRow.key_issued_at || null
  let nextCheckAt = null
  let auditAction = 'evaluated_pending'

  if (ambiguousDeposit) {
    nextStatus = 'pending_verification'
    errorCode = 'account_deposit_unverified'
    auditAction = 'manual_review_required'
    nextCheckAt = computeNextCheckAt(attempts, accountRow.created_at, now)
  } else if (blocked || (ibVerified && apiRes.reportType !== 'cent')) {
    nextStatus = 'pending_verification'
    errorCode = blocked || (apiRes.reportType === 'non_cent' ? 'cent_required' : 'cent_unverified')
    auditAction = 'manual_review_required'
    if (errorCode !== 'cent_required') nextCheckAt = computeNextCheckAt(attempts, accountRow.created_at, now)
  } else if (ibVerified && minDepositVerified) {
    nextStatus = 'active'
    auditAction = 'auto_approved'
    if (issueKeyNow && accountRow.service_path === 'mt5_vps_ea' && !licenseKeyHash) {
      plaintextLicenseKey = generateLicenseKey()
      licenseKeyHash = sha256Hex(plaintextLicenseKey)
      keyHint = plaintextLicenseKey.slice(-4)
      keyIssuedAt = nowIso
    }
  } else if (ibVerified && !minDepositVerified) {
    nextStatus = 'pending_deposit'
    errorCode = bestDepositUsd > 0 ? 'deposit_below_min' : 'deposit_not_reported_yet'
    nextCheckAt = computeNextCheckAt(attempts, accountRow.created_at, now)
    auditAction = 'queued_pending_deposit'
  } else if (apiRes.status === 'unmatched') {
    nextStatus = 'pending_ib'
    errorCode = 'ib_unmatched'
    nextCheckAt = computeNextCheckAt(attempts, accountRow.created_at, now)
    auditAction = 'queued_pending_ib'
  } else {
    nextStatus = 'pending_verification'
    errorCode = apiRes.reason || 'api_unavailable'
    nextCheckAt = computeNextCheckAt(attempts, accountRow.created_at, now)
    auditAction = 'queued_api_fallback'
  }

  const updated = await repo.updateCopierAccount(accountRow.id, {
    aff_client: affClient || (!ibVerified ? accountRow.aff_client : null),
    ib_verified: ibVerified,
    ib_verified_at: ibVerifiedAt,
    api_deposit_usd: apiDepositUsd,
    postback_deposit_usd: postbackDepositUsd,
    min_deposit_verified: minDepositVerified,
    status: nextStatus,
    license_key_hash: licenseKeyHash,
    key_hint: keyHint,
    key_issued_at: keyIssuedAt,
    verify_attempts: attempts,
    last_checked_at: nowIso,
    next_check_at: nextStatus === 'active' ? null : nextCheckAt,
    last_verify_error: errorCode,
    updated_at: nowIso,
  }, accountRow)
  if (!updated) {
    const latest = await repo.getCopierAccountById(accountRow.id)
    if (!latest) throw Error('account no longer available')
    return { account: latest, outcome: latest.status, plaintextLicenseKey: null }
  }

  await repo.logAudit({
    copierAccountId: accountRow.id,
    actor,
    action: auditAction,
    evidenceJson: {
      ib_verified: ibVerified,
      api_status: apiRes.status,
      report_type: apiRes.reportType || 'unknown',
      api_deposit_usd: apiDepositUsd,
      postback_deposit_usd: postbackDepositUsd,
      client_only: clientOnly,
      min_required_usd: minDeposit,
      attempt: attempts,
      error: errorCode,
    },
    nowIso,
  })

  // Notifications on meaningful transitions
  const wasActive = accountRow.status === 'active'
  if (!wasActive && nextStatus === 'active') {
    await notifyAdminTelegram(
      cfg,
      `✅ [AI Arena Auto-Approve]\nบัญชี: ${maskLogin(updated.exness_login)} (${updated.service_path})\nสมาชิก: ${maskEmail(member?.email)}\nIB: OK · Deposit: $${bestDepositUsd.toFixed(2)}\nผู้ตัดสิน: ${actor}`,
      send,
    )
    if (member?.email && !issueKeyNow) {
      await sendApprovalNotice({ cfg, to: member.email, loginMasked: maskLogin(updated.exness_login), servicePath: updated.service_path, send })
    }
  } else if (attempts === 1 && nextStatus !== 'active') {
    await notifyAdminTelegram(
      cfg,
      `⏳ [AI Arena Fallback Queue]\nบัญชี: ${maskLogin(updated.exness_login)} (${updated.service_path})\nสมาชิก: ${maskEmail(member?.email)}\nสถานะ: ${nextStatus}\nIB: ${ibVerified ? 'OK' : 'WAIT'} · API Dep: $${apiDepositUsd.toFixed(2)} · PB Dep: $${postbackDepositUsd.toFixed(2)}\nเหตุผล: ${errorCode}\nตรวจอนุมัติได้ที่ ${cfg.publicBaseUrl}/review.html`,
      send,
    )
  } else if (attempts === 4 && nextStatus !== 'active') {
    await notifyAdminTelegram(
      cfg,
      `⚠️ [AI Arena Retry x4]\nบัญชี ${maskLogin(updated.exness_login)} ยังไม่ผ่านอัตโนมัติ (${nextStatus} / ${errorCode}) กรุณาตรวจใน /review.html`,
      send,
    )
  }

  return {
    account: updated,
    outcome: nextStatus === 'active' ? 'active' : errorCode || nextStatus,
    bestDepositUsd,
    plaintextLicenseKey,
  }
}
