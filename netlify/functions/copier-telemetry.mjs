import { performanceFor } from '../lib/master-performance.mjs'
import { getConfig } from '../lib/env.mjs'
import { getRepo } from '../lib/db.mjs'
import { bearerToken, errJson, json, readJsonLimited, safeEqual } from '../lib/http.mjs'
import { sanitizeTelemetryPayload } from '../lib/signal-format.mjs'

export async function handleTelemetry(req, { repo = getRepo(), env, now = Date.now() } = {}) {
  const cfg = getConfig(env)

  if (req.method === 'GET') {
    const [latest, history, stats, basis] = await Promise.all([
      repo.getLatestTelemetry(),
      repo.getTelemetryHistory(90),
      repo.getPublicStats(now),
      // A performance feed outage must not take down the dashboard.
      Promise.resolve().then(() => repo.getPerformanceBasis?.()).catch(() => null),
    ])
    const age = now - Date.parse(latest?.updated_utc)
    const performance = performanceFor(latest, basis, now)
    let previous = null
    if (!performance && Number.isSafeInteger(basis?.first_fill_ms) &&
        latest?.account_type === 'cent' && latest.currency === 'USC' && latest.copier_mode === 'LIVE') {
      try {
        previous = await repo.getLastVerifiedPerformance?.(basis.first_fill_ms, now)
      } catch { /* Independent history must not block account telemetry. */ }
    }
    return Response.json(
      {
        ok: true,
        online: age >= -30_000 && age < 180_000,
        telemetry: latest && { ...latest, performance_basis_ready: undefined },
        performance,
        ...(previous ? { last_verified_performance: previous } : {}),
        history,
        stats,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=10',
          'Netlify-CDN-Cache-Control': 'public, s-maxage=10, stale-while-revalidate=20',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    )
  }

  if (req.method !== 'POST') return errJson('Method not allowed', 405, 'method_not_allowed')
  if (!cfg.ingestReady) return errJson('Ingest secret not configured', 503, 'not_configured')
  const tok = bearerToken(req)
  if (!safeEqual(tok, cfg.ingestSecret)) return errJson('Unauthorized', 401, 'unauthorized')

  let body
  try {
    body = await readJsonLimited(req, 16384)
  } catch (err) {
    return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid JSON', err?.status || 400, 'bad_json')
  }

  const parsed = sanitizeTelemetryPayload(body, now)
  if (!parsed.ok) return errJson(`Invalid telemetry: ${parsed.error}`, 400, parsed.error)

  await repo.saveTelemetry(parsed.telemetry, new Date(now).toISOString())
  return json({ ok: true, updated_utc: parsed.telemetry.updated_utc }, 200)
}

export default async function copierTelemetry(req) {
  try {
    return await handleTelemetry(req)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = { path: '/api/copier/master-telemetry' }
