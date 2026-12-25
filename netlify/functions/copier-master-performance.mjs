import { getConfig } from '../lib/env.mjs'
import { getRepo } from '../lib/db.mjs'
import { errJson, hmacHex, json, readBodyLimited, safeEqual } from '../lib/http.mjs'
import { validBasis } from '../lib/master-performance.mjs'

// No account identifiers or broker statements. Never creates signals, fills,
// heartbeats or member permissions. Signatures are scoped to this route.
export async function handlePerformance(req, { repo = getRepo(), env, now = Date.now() } = {}) {
  if (req.method !== 'POST') return errJson('Method not allowed', 405, 'method_not_allowed')
  const cfg = getConfig(env)
  if (!cfg.ingestReady) return errJson('Not configured', 503, 'not_configured')
  const version = req.headers.get('x-master-performance-version') ?? '1'
  if (!['1','2'].includes(version)) return errJson('Invalid version', 400, 'invalid_version')
  const withCurve = version === '2'
  let raw
  try { raw = await readBodyLimited(req, withCurve ? 8192 : 1024) }
  catch (e) { return errJson('Invalid body', e.status === 413 ? 413 : 400, 'invalid_body') }
  if (!safeEqual(req.headers.get('x-master-performance-signature'),
    hmacHex(cfg.ingestSecret, `arena-master-performance-v${version}\n` + raw))) {
    return errJson('Unauthorized', 401, 'unauthorized')
  }
  let b
  try { b = JSON.parse(raw) } catch { return errJson('Invalid JSON', 400, 'invalid_body') }
  if (!validBasis(b, now, withCurve)) return errJson('Invalid summary', 400, 'invalid_summary')
  await repo.savePerformanceBasis(b, new Date(now).toISOString())
  return json({ ok: true })
}

export default async function copierMasterPerformance(req) {
  try { return await handlePerformance(req) }
  catch { return errJson('Unavailable', 503, 'unavailable') }
}

export const config = { path: '/api/copier/master-performance' }
