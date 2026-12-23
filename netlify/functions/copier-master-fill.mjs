import { getConfig } from '../lib/env.mjs'
import { getRepo } from '../lib/db.mjs'
import { errJson, hmacHex, json, readBodyLimited, safeEqual } from '../lib/http.mjs'
import { OPEN_TTL_MS } from '../lib/member-signals.mjs'

// This endpoint accepts a separate VPS witness statement. Hub ingest and
// heartbeat payloads have no right to confirm execution.
const fields = ['seq_id', 'signal_id', 'provider', 'demo_position_id', 'symbol', 'side',
  'entry_price', 'stop_loss', 'take_profit', 'demo_volume', 'demo_contract_size', 'demo_equity_usd']
const keys = [...fields, 'status', 'mode', 'ts_ms', 'filled_ms', 'fill_ref']

export async function handleMasterFill(req, {repo = getRepo(), env, now = Date.now()} = {}) {
  if (req.method !== 'POST') return errJson('Method not allowed', 405, 'method_not_allowed')
  const cfg = getConfig(env)
  if (!cfg.ingestReady) return errJson('Not configured', 503, 'not_configured')
  let raw
  try {
    raw = await readBodyLimited(req, 4096)
  } catch (err) {
    return errJson('Invalid body', err.status === 413 ? 413 : 400, 'invalid_body')
  }
  if (!safeEqual(req.headers.get('x-master-fill-signature'),
    hmacHex(cfg.ingestSecret, 'arena-master-fill-v1\n' + raw))) {
    return errJson('Unauthorized', 401, 'unauthorized')
  }
  let receipt
  try { receipt = JSON.parse(raw) } catch { return errJson('Invalid JSON', 400, 'bad_json') }
  if (!receipt || receipt.status !== 'FILLED' || receipt.mode !== 'LIVE' ||
      !keys.every(k => Object.hasOwn(receipt, k)) || Object.keys(receipt).length !== keys.length ||
      !Number.isSafeInteger(receipt.seq_id) || receipt.seq_id < 1 ||
      !Number.isSafeInteger(receipt.demo_position_id) || receipt.demo_position_id < 1 ||
      !['BUY','SELL'].includes(receipt.side) || !receipt.provider || !receipt.symbol ||
      typeof receipt.fill_ref !== 'string' || !/^[0-9a-f]{64}$/.test(receipt.fill_ref) ||
      !Number.isSafeInteger(receipt.ts_ms) || !Number.isSafeInteger(receipt.filled_ms) ||
      receipt.filled_ms < receipt.ts_ms || receipt.filled_ms > now) {
    return errJson('Invalid fill', 400, 'invalid_fill')
  }
  if (now - receipt.ts_ms > OPEN_TTL_MS) return errJson('Expired', 410, 'expired')
  const source = await repo.signalBySeq(receipt.seq_id)
  if (!source) return errJson('Waiting for ingest', 425, 'pending')
  if (source.event !== 'OPEN' || Date.parse(source.ts_utc) !== receipt.ts_ms ||
      !fields.every(k => source[k] === receipt[k])) {
    return errJson('Signal mismatch', 409, 'signal_mismatch')
  }
  // The event is immutable. Reject reusing a real fill under another source ID.
  const result = await repo.recordMasterFill(receipt.seq_id, receipt.fill_ref,
    new Date(receipt.filled_ms).toISOString(), new Date(now).toISOString())
  if (result.conflict) return errJson('Fill conflict', 409, 'fill_conflict')
  return json({ ok: true, duplicate: !result.inserted })
}

export default async function copierMasterFill(req) {
  try { return await handleMasterFill(req) }
  catch { return errJson('Unavailable', 503, 'unavailable') }
}

export const config = { path: '/api/copier/master-fill' }
