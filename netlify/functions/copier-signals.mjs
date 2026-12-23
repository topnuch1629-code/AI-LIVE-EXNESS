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
  if (!Number.isInteger(sinceSeq) || sinceSeq < 0) return errJson('Invalid since parameter', 400, 'invalid_since')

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

  const eaVersion = (req.headers.get('x-ea-version') || '').trim().slice(0, 24) || null
  await repo.touchEaLastSeen(row.id, new Date(now).toISOString(), eaVersion, row.last_seen_at)

  const rows = await repo.listSignalsSince(sinceSeq, 50)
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
