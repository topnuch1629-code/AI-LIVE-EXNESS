// Approval, EA entitlement and a recent connection are three separate facts.
export function isApproved(row, now) {
  return row?.status === 'active' && row.account_type === 'cent' && row.ib_verified === true &&
    row.min_deposit_verified === true && (!row.expires_at || Date.parse(row.expires_at) > now)
}

export function canUseEa(row, now) {
  return isApproved(row, now) && row.service_path === 'mt5_vps_ea'
}

export function serviceBlock(row, cfg) {
  if (row.account_type !== 'cent') return 'cent_required'
  if (row.service_path === 'exness_copy') return cfg.copyEnrollmentOpen ? null : 'strategy_unavailable'
  return row.service_path === 'mt5_vps_ea' ? null : 'invalid_service'
}

export function serializeAccount(row, now) {
  const ea = canUseEa(row, now)
  const seen = Date.parse(row.last_seen_at)
  return {
    id: row.id,
    exness_login: row.exness_login,
    account_type: row.account_type,
    service_path: row.service_path,
    ib_verified: Boolean(row.ib_verified),
    min_deposit_verified: Boolean(row.min_deposit_verified),
    status: row.status,
    approved: isApproved(row, now),
    ea_allowed: ea,
    signal_enabled: ea && !!row.signal_started_at,
    signal_revision: row.signal_revision ?? 0,
    has_license_key: ea && Boolean(row.license_key_hash),
    key_hint: ea ? row.key_hint || null : null,
    key_issued_at: ea ? row.key_issued_at || null : null,
    ea_connected: ea && !!row.license_key_hash && now >= seen && now - seen < 120_000 &&
      seen >= Date.parse(row.key_issued_at),
    last_seen_at: row.last_seen_at || null,
    ea_version: row.ea_version || null,
    vps_setup: ea ? row.vps_setup || null : null,
    verify_attempts: Number(row.verify_attempts || 0),
    last_checked_at: row.last_checked_at || null,
    next_check_at: row.next_check_at || null,
    last_verify_error: row.last_verify_error || null,
    updated_at: row.updated_at,
  }
}
