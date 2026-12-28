import { teams } from './core.mjs'

// A responding endpoint can carry a delayed snapshot or a rehearsal.
// Never turn either into a real-account performance claim.
export const freshnessMs = 120_000

function utcMillis(value) {
  if (typeof value !== 'string') return NaN
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN
}

function inception(p, stamp, now) {
  // Only a broker-reconciled, complete history may supply inception P&L.
  // Never derive it from a daily change, equity alone or the recent graph.
  if (p?.source !== 'mt5_history' || p.history_complete !== true || p.cash_flows_reconciled !== true) return null
  const since = utcMillis(p.first_fill_utc)
  const checked = utcMillis(p.checked_utc)
  const amount = p.cumulative_pnl_usd
  if (!(since > 0 && since <= stamp && since <= checked && checked <= now && now - checked < freshnessMs)
      || !Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100) * 1000)
      || Math.round(amount * 100) / 100 !== amount) return null
  const pct = p.cumulative_pnl_pct
  const hasRate = Number.isFinite(pct) && pct > -100 && Math.sign(pct) === Math.sign(amount)
  return { amount, since, checked, ...(hasRate ? { pct } : {}) }
}

export function liveResult(payload, now = Date.now()) {
  const m = payload?.telemetry
  const stamp = Date.parse(m?.updated_utc)
  if (payload?.ok !== true || payload.online !== true || m?.account_type !== 'cent' ||
      m.copier_mode !== 'LIVE' || m.entry_guard_ready !== true ||
      !Number.isFinite(stamp) || stamp > now || now - stamp >= freshnessMs ||
      !Number.isFinite(m.equity_usd) || m.equity_usd <= 0 || !Number.isFinite(m.daily_pnl_pct)) return null

  const usd = m.daily_pnl_usd
  const pct = m.daily_pnl_pct
  const pair = Array.isArray(m.active_top2) ? m.active_top2 : []
  return {
    stamp, pct, equity: m.equity_usd,
    cumulative: inception(payload.performance, stamp, now),
    // The ingestion layer defaults missing amounts to zero. Do not infer a
    // dollar amount from a percentage or interpret a fallback as a gain.
    amount: Number.isFinite(usd) && usd !== 0 && (pct === 0 || Math.sign(usd) === Math.sign(pct)) ? usd : null,
    positions: Number.isSafeInteger(m.open_positions_count) && m.open_positions_count >= 0 ? m.open_positions_count : null,
    pair: pair.length === 2 && pair[0] !== pair[1] && pair.every(x => typeof x === 'string' && Object.hasOwn(teams, x)) ? pair : [],
  }
}

// Show only one continuous run of readings, respecting actual time intervals.
export function equityWindow(history, result) {
  if (!result || !Array.isArray(history)) return []
  const points = [{ time: result.stamp, value: result.equity }]
  for (const item of history.slice(-90).reverse()) {
    const time = Date.parse(item?.updated_utc)
    if (time >= points.at(-1).time) continue
    if (item?.is_live !== true || !Number.isFinite(time) || points.at(-1).time - time >= freshnessMs ||
        !Number.isFinite(item.equity_usd) || item.equity_usd <= 0) break
    points.push({time, value:item.equity_usd})
  }
  return points.reverse()
}

export function plotEquity(points, width, height) {
  if (points.length < 2) return ''
  const min = Math.min(...points.map(p => p.value))
  const max = Math.max(...points.map(p => p.value))
  const span = Math.max(0.1, max - min)
  const duration = points.at(-1).time - points[0].time
  return points.map(({ time, value }) => {
    const x = (time - points[0].time) * width / duration
    const y = height * (0.5 - (value - (min + max) / 2) / span)
    return x.toFixed(2) + ',' + y.toFixed(2)
  }).join(' ')
}

// Display-only proportional scaling cards (e.g. 10x, 100x, 1,000x).
// Leaves the real Master Live result untouched and uses integer cents to avoid float drift.
export function capitalSimulations(result, scales = [10, 100, 1000]) {
  if (!Number.isFinite(result?.equity) || result.equity <= 0 || !Array.isArray(scales) || !scales.length) return null
  const eqCents = Math.round(result.equity * 100)
  if (!Number.isSafeInteger(eqCents) || eqCents < 1) return null
  const hasAmount = Number.isFinite(result.amount)
  const amtCents = hasAmount ? Math.round(result.amount * 100) : null
  if (hasAmount && !Number.isSafeInteger(amtCents)) return null

  const tiers = []
  for (const scale of scales) {
    if (!Number.isSafeInteger(scale) || scale < 1) return null
    const scaledEqCents = eqCents * scale
    if (!Number.isSafeInteger(scaledEqCents)) return null
    let amount = null
    if (amtCents !== null) {
      const scaledAmtCents = amtCents * scale
      if (!Number.isSafeInteger(scaledAmtCents)) return null
      amount = scaledAmtCents / 100
    }
    const tier = { scale, equity: scaledEqCents / 100, amount }
    if (result.cumulative) {
      const scaled = Math.round(result.cumulative.amount * 100) * scale
      if (!Number.isSafeInteger(scaled)) return null
      // P&L and net deposits scale together, so their ratio stays unchanged.
      tier.cumulative = { ...result.cumulative, amount: scaled / 100 }
    }
    tiers.push(tier)
  }

  return {
    actualEquity: eqCents / 100,
    pct: result.pct,
    positions: result.positions ?? null,
    pair: Array.isArray(result.pair) ? [...result.pair] : [],
    tiers,
  }
}

// Display-only archive. Keep the two values and the curve together and in
// memory only. A newly opened tab gets its verified fallback from the server.
export function createMasterDisplay() {
  let saved
  return (payload, now = Date.now()) => {
    const live = liveResult(payload, now)
    const m = payload?.telemetry
    if (m && (m.account_type !== 'cent' || m.copier_mode !== 'LIVE' || m.currency !== 'USC')) {
      saved = null
      return { live, result:live, performance:null, delayed:false }
    }
    const fresh = live?.cumulative
    const report = fresh ? payload.performance : payload?.last_verified_performance
    const checked = utcMillis(report?.checked_utc)
    const cumulative = fresh || (payload?.ok === true && m && checked <= now
      ? inception(report, checked, checked) : null)
    const equity = fresh ? live.equity : report?.equity_usd
    if (cumulative && Number.isFinite(equity) && equity > 0 &&
        (!saved || cumulative.checked >= saved.cumulative.checked)) {
      saved = { cumulative, performance:report, equity }
    }
    if (!saved || saved.cumulative.checked > now) {
      return { live, result:live, performance:null, delayed:false }
    }
    const delayed = !fresh || fresh.checked !== saved.cumulative.checked
    // When telemetry also stops, omit daily figures, positions and selected
    // teams. Only historical P&L and the corresponding equity may be shown.
    const result = { ...(live || { equity:saved.equity, positions:null, pair:[] }), cumulative:saved.cumulative }
    return { live, result, performance:saved.performance, delayed }
  }
}
