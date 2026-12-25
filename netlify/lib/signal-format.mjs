// Formats Copier signals cleanly for AIArenaCopier.mq5's lightweight JSON parser.
// IMPORTANT: AIArenaCopier.mq5 uses FindJsonValuePos(json, key), which finds the FIRST
// occurrence of `"key":` in a serialized object string. Keep each signal object flat and
// avoid nested objects whose keys collide with top-level keys.

const ALLOWED_EVENTS = new Set(['OPEN', 'MODIFY', 'REDUCE', 'CLOSE', 'RANK_SWAP'])

const ORDERED_KEYS = [
  'seq_id',
  'signal_id',
  'event',
  'ts_utc',
  'provider',
  'provider_magic',
  'rank_snapshot',
  'demo_position_id',
  'symbol',
  'side',
  'demo_volume',
  'demo_contract_size',
  'demo_digits',
  'demo_equity_usd',
  'entry_price',
  'stop_loss',
  'take_profit',
  'close_volume_ratio',
  'sig_hmac_sha256',
]

function asNum(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function validateIncomingSignal(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'invalid_object' }
  const seqId = Number(raw.seq_id)
  if (!Number.isSafeInteger(seqId) || seqId <= 0) return { ok: false, error: 'invalid_seq_id' }
  const signalId = String(raw.signal_id || '').trim()
  if (!signalId || signalId.length > 200) return { ok: false, error: 'invalid_signal_id' }
  const event = String(raw.event || '').trim().toUpperCase()
  if (!ALLOWED_EVENTS.has(event)) return { ok: false, error: 'invalid_event' }
  const tsRaw = String(raw.ts_utc || '').trim()
  const tsMs = Date.parse(tsRaw)
  if (!Number.isFinite(tsMs)) return { ok: false, error: 'invalid_ts_utc' }

  const rankArr = Array.isArray(raw.rank_snapshot)
    ? raw.rank_snapshot.map((p) => String(p)).slice(0, 4)
    : []

  const clean = {
    seq_id: seqId,
    signal_id: signalId,
    event,
    ts_utc: new Date(tsMs).toISOString(),
    provider: raw.provider ? String(raw.provider).slice(0, 40) : '',
    provider_magic: asNum(raw.provider_magic),
    rank_snapshot: rankArr,
    demo_position_id: asNum(raw.demo_position_id),
    symbol: raw.symbol ? String(raw.symbol).slice(0, 32) : '',
    side: raw.side ? String(raw.side).toUpperCase().slice(0, 8) : '',
    demo_volume: asNum(raw.demo_volume),
    demo_contract_size: asNum(raw.demo_contract_size),
    demo_digits: asNum(raw.demo_digits),
    demo_equity_usd: asNum(raw.demo_equity_usd),
    entry_price: asNum(raw.entry_price),
    stop_loss: asNum(raw.stop_loss),
    take_profit: asNum(raw.take_profit),
    close_volume_ratio: asNum(raw.close_volume_ratio),
    sig_hmac_sha256: raw.sig_hmac_sha256 ? String(raw.sig_hmac_sha256).slice(0, 128) : '',
  }

  return { ok: true, signal: clean }
}

export function formatSignalForEa(stored) {
  const out = {}
  for (const k of ORDERED_KEYS) {
    out[k] = Object.hasOwn(stored, k) ? stored[k] : null
  }
  return out
}

export function sanitizeTelemetryPayload(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'invalid_object' }
  const tsRaw = String(raw.updated_utc || '').trim()
  const tsMs = Date.parse(tsRaw)
  if (!Number.isFinite(tsMs) || tsMs > now + 30_000) return { ok: false, error: 'invalid_updated_utc' }
  const updatedUtc = new Date(tsMs).toISOString()
  const teams = new Map(['Gemini', 'OpenAI', 'Claude', 'Grok'].map(name => [name.toLowerCase(), name]))
  const team = value => teams.get(String(value || '').trim().toLowerCase())

  const num = (v, fallback = 0) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : fallback
  }

  const rankings = Array.isArray(raw.rankings)
    ? raw.rankings.slice(0, 4).map((r, i) => ({
        rank: num(r?.rank, i + 1),
        provider: team(r?.provider),
        net_profit_after_api_usd: Math.round(num(r?.net_profit_after_api_usd) * 100) / 100,
        equity_usd: Math.round(num(r?.equity_usd) * 100) / 100,
        in_active_top2: Boolean(r?.in_active_top2),
      })).filter(r => r.provider)
    : []

  // Explicitly construct allowlist so NO account login, secret, or credential can ever leak publicly.
  return {
    ok: true,
    telemetry: {
      performance_basis_ready: Number.isFinite(raw.balance_usd) && Number.isSafeInteger(raw.open_positions_count) &&
        raw.open_positions_count >= 0 && Number.isFinite(raw.equity_usd),
      account_label: 'Master Live (Real Cent)',
      account_type: 'cent',
      currency: ['USC', 'CNT', 'USD'].includes(raw.currency) ? raw.currency : null,
      balance_usd: Math.round(num(raw.balance_usd) * 100) / 100,
      equity_usd: Math.round(num(raw.equity_usd) * 100) / 100,
      open_positions_count: Math.max(0, Math.round(num(raw.open_positions_count))),
      daily_pnl_usd: Math.round(num(raw.daily_pnl_usd) * 100) / 100,
      // Display fallbacks must not satisfy the trading risk checks.
      entry_guard_ready: Number.isFinite(raw.daily_pnl_pct) && Number.isFinite(raw.max_daily_loss_pct) &&
        raw.max_daily_loss_pct > 0 && Number.isFinite(raw.equity_usd) && raw.equity_usd > 0,
      daily_pnl_pct: Math.round(num(raw.daily_pnl_pct) * 100) / 100,
      max_daily_loss_pct: Math.round(num(raw.max_daily_loss_pct, 5) * 100) / 100,
      equity_multiplier: Math.round(num(raw.equity_multiplier, 1) * 100) / 100,
      copier_mode: raw.copier_mode === 'LIVE' ? 'LIVE' : 'DRY_RUN',
      active_top2: Array.isArray(raw.active_top2)
        ? [...new Set(raw.active_top2.map(team).filter(Boolean))].slice(0, 2)
        : [],
      rankings,
      updated_utc: updatedUtc,
    },
  }
}
