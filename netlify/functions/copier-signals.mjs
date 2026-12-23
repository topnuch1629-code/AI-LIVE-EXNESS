import { sourceReady, eligibleOpen } from '../lib/member-signals.mjs'
import { canUseEa } from '../lib/access.mjs'
import { getRepo } from '../lib/db.mjs'
import { ACCOUNT_RE, PRIVATE_HEADERS, errJson, json, sha256Hex } from '../lib/http.mjs'
import { formatSignalForEa } from '../lib/signal-format.mjs'

export async function handleSignals(req, { repo = getRepo(), now = Date.now() } = {}) {
  if (req.method !== 'GET') return errJson('Method not allowed', 405, 'method_not_allowed')

  const licenseKey = (req.headers.get('x-license-key') || '').trim()
  if (licenseKey.length < 8) return errJson('Missing license key', 401, 'missing_key')

  const url = new URL(req.url)
  const loginParam = (url.searchParams.get('login') || '').trim()
  const sinceRaw = url.searchParams.get('since') || '0'
  const sinceSeq = Number(sinceRaw)
  if (!ACCOUNT_RE.test(loginParam)) return errJson('Invalid login parameter', 400, 'invalid_login')
  if (!Number.isSafeInteger(sinceSeq) || sinceSeq < 0) return errJson('Invalid since parameter', 400, 'invalid_since')

  const keyHash = sha256Hex(licenseKey)
  const row = await repo.getCopierAccountByKeyHash(keyHash)
  if (!row) return errJson('Invalid license key', 401, 'invalid_key')

  // Strict account lock + status + expiry checks
  if (row.status !== 'active') return errJson('Account not active', 403, 'inactive')
  if (row.expires_at && Date.parse(row.expires_at) <= now) {
    return errJson('License expired', 403, 'expired')
  }
  if (String(row.exness_login) !== String(loginParam)) {
    return errJson('License key is locked to another account', 403, 'login_mismatch')
  }

  if (!canUseEa(row, now) || !Number.isFinite(Date.parse(row.key_issued_at))) {
    return errJson('EA access is unavailable', 403, 'ea_unavailable')
  }
  const eaVersion = (req.headers.get('x-ea-version') || '').trim().slice(0, 24) || null
  const seen = await repo.touchEaLastSeen(row.id, new Date(now).toISOString(), eaVersion, row.last_seen_at, keyHash)
  if (seen === null) return errJson('Account changed', 403, 'inactive')

  // Only new opens need fresh member consent and a healthy LIVE source.
  // Never block exits or position maintenance just because the member paused new entries.
  const started = row.signal_started_at ? new Date(row.signal_started_at).getTime() : NaN
  const master = Number.isFinite(started) ? await repo.getLatestTelemetry().catch(() => null) : null
  const live = sourceReady(master, now)
  const openAfter = live
    ? new Date(Math.max(started + 1, Date.parse(row.key_issued_at), now - 60_000))
    : new Date(now + 1)
  const rows = []
  let cursor = sinceSeq
  // A page of suppressed entries must not hide the next CLOSE.
  while (!rows.length) {
    const events = await repo.listSignalsSince(cursor, 50, openAfter.toISOString(), new Date(now).toISOString())
    rows.push(...events.filter(ev => ev.event !== 'OPEN' || (live && eligibleOpen(ev, master))))
    if (events.length < 50 || !(events.at(-1).seq_id > cursor)) break
    cursor = events.at(-1).seq_id
  }
  if (rows.some(ev => ev.event === 'OPEN')) {
    const latest = await repo.getCopierAccountByKeyHash(keyHash)
    if (!canUseEa(latest, now) || latest.signal_revision !== row.signal_revision || !latest.signal_started_at) {
      return errJson('Account changed', 403, 'inactive')
    }
  }
  if (!rows.length) {
    return new Response(null, { status: 204, headers: PRIVATE_HEADERS })
  }

  const formatted = rows.map(formatSignalForEa)
  return json({ signals: formatted }, 200)
}

export default async function copierSignals(req) {
  try {
    return await handleSignals(req)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = { path: '/api/copier/signals' }
