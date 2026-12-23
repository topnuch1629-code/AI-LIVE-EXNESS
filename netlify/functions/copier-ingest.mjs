import { getConfig } from '../lib/env.mjs'
import { getRepo } from '../lib/db.mjs'
import { bearerToken, errJson, json, readJsonLimited, safeEqual } from '../lib/http.mjs'
import { validateIncomingSignal } from '../lib/signal-format.mjs'

export async function handleIngest(req, { repo = getRepo(), env, now = Date.now() } = {}) {
  if (req.method !== 'POST') return errJson('Method not allowed', 405, 'method_not_allowed')
  const cfg = getConfig(env)
  if (!cfg.ingestReady) return errJson('Ingest secret not configured', 503, 'not_configured')
  const tok = bearerToken(req)
  if (!safeEqual(tok, cfg.ingestSecret)) return errJson('Unauthorized', 401, 'unauthorized')

  let body
  try {
    body = await readJsonLimited(req, 32768)
  } catch (err) {
    return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid JSON', err?.status || 400, 'bad_json')
  }

  const parsed = validateIncomingSignal(body)
  if (!parsed.ok) return errJson(`Invalid signal: ${parsed.error}`, 400, parsed.error)

  const res = await repo.insertSignal(parsed.signal, new Date(now).toISOString())
  if (res.conflict) return errJson('Signal identity conflict', 409, 'signal_conflict')
  return json({ ok: true, seq_id: parsed.signal.seq_id, duplicate: !res.inserted }, 200)
}

export default async function copierIngest(req) {
  try {
    return await handleIngest(req)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = { path: '/api/copier/ingest' }
