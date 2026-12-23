import { evaluateCopierAccount } from '../lib/auto-approve.mjs'
import { getRepo } from '../lib/db.mjs'
import { getConfig } from '../lib/env.mjs'
import { normalizePostback } from '../lib/exness.mjs'
import { errJson, json, readBodyLimited, safeEqual } from '../lib/http.mjs'

export async function handlePostback(req, { repo = getRepo(), env, send = fetch, now = Date.now() } = {}) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return errJson('Method not allowed', 405, 'method_not_allowed')
  }
  const cfg = getConfig(env)
  if (!cfg.postbackReady) return errJson('Postback token not configured', 503, 'not_configured')

  const url = new URL(req.url)
  const suppliedToken = (req.headers.get('x-postback-token') || url.searchParams.get('token') || '').trim()
  if (!safeEqual(suppliedToken, cfg.postbackToken)) {
    return errJson('Forbidden', 403, 'invalid_token')
  }

  const payload = {}
  for (const [k, v] of url.searchParams.entries()) {
    if (k !== 'token') payload[k] = v
  }
  if (req.method === 'POST') {
    const ct = (req.headers.get('content-type') || '').toLowerCase()
    try {
      const raw = await readBodyLimited(req, 16384)
      if (raw.trim()) {
        if (ct.includes('application/json')) {
          Object.assign(payload, JSON.parse(raw))
        } else if (ct.includes('application/x-www-form-urlencoded')) {
          for (const [k, v] of new URLSearchParams(raw).entries()) payload[k] = v
        }
      }
    } catch (err) {
      return errJson(err?.status === 413 ? 'Payload too large' : 'Invalid body', err?.status || 400, 'bad_body')
    }
  }

  const norm = normalizePostback(payload)
  if (!norm.ok) return errJson(norm.error, 400, norm.error)

  const nowIso = new Date(now).toISOString()
  const { inserted, event } = await repo.insertPostbackEvent(norm.event, nowIso)
  if (!inserted) {
    return json({ ok: true, duplicate: true, event_id: norm.event.event_id }, 200)
  }

  // Trigger immediate Layer-1 -> Layer-2/3 re-evaluation for any matching pending account
  let reevaluated = 0
  if (event.aff_client || event.click_id) {
    const pending = await repo.listPendingAccountsByPostback({
      affClient: event.aff_client,
      clickId: event.click_id,
    })
    for (const acc of pending.slice(0, 10)) {
      const member = await repo.getMemberById(acc.member_id)
      await evaluateCopierAccount({
        repo,
        cfg,
        accountRow: acc,
        member,
        actor: 'auto_postback',
        issueKeyNow: false,
        send,
        now,
      })
      reevaluated += 1
    }
  }

  return json({ ok: true, duplicate: false, event_id: event.event_id, reevaluated }, 200)
}

export default async function exnessPostback(req) {
  try {
    return await handlePostback(req)
  } catch {
    return errJson('Internal error', 503, 'unavailable')
  }
}

export const config = { path: '/api/exness/postback' }
