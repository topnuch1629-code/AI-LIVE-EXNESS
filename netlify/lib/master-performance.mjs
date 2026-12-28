import { validCheckpoints } from '../../public/js/master-curve.mjs'

// Separate from entry risk. The MT5 reader reconciles the full, dedicated
// account ledger in USC before attesting to the cash flows and net result.
const fields = ['first_fill_ms', 'checked_ms', 'balance_cents', 'equity_cents', 'net_pnl_cents', 'open_count']
export const maxAgeMs = 120_000

function reconciledCurve(b) {
  if (!validCheckpoints(b.booked_cents, b.checked_ms - b.first_fill_ms)) return false
  // The native amounts are rounded separately to cents after reconciliation.
  const estimated = b.net_pnl_cents - (b.equity_cents - b.balance_cents)
  return Math.abs(b.booked_cents.at(-1) - estimated) <= (b.open_count ? 2 : 0)
}

export function validBasis(b, now, withCurve = false) {
  return b != null && typeof b === 'object' && !Array.isArray(b) &&
    Object.keys(b).length === fields.length + Number(withCurve) && fields.every(k => Number.isSafeInteger(b[k])) &&
    b.first_fill_ms > 0 && b.first_fill_ms <= b.checked_ms && b.checked_ms <= now &&
    now - b.checked_ms < maxAgeMs && b.open_count >= 0 &&
    Math.abs(b.balance_cents) < 1e14 && b.equity_cents > 0 && b.equity_cents < 1e14 &&
    (b.open_count !== 0 || b.balance_cents === b.equity_cents) &&
    Number.isSafeInteger(b.net_pnl_cents * 1000) && (!withCurve || reconciledCurve(b))
}

export function performanceFor(m, b, now) {
  const withCurve = b != null && Object.hasOwn(b, 'booked_cents')
  if (!validBasis(b, now, withCurve) || m?.performance_basis_ready !== true || m.account_type !== 'cent' ||
      m.currency !== 'USC' || m.copier_mode !== 'LIVE' || m.entry_guard_ready !== true ||
      !Number.isFinite(m.balance_usd) ||
      !Number.isFinite(m.equity_usd) || m.equity_usd <= 0 ||
      Math.round(m.balance_usd * 100) !== b.balance_cents || m.open_positions_count !== b.open_count) return null
  if (b.open_count === 0 && Math.round(m.equity_usd * 100) !== b.equity_cents) return null
  const stamp = Date.parse(m.updated_utc)
  if (!Number.isFinite(stamp) || stamp < b.first_fill_ms || stamp > now || now - stamp >= maxAgeMs) return null
  // Keep the result from the reconciled MT5 snapshot, including floating P&L.
  // The chart endpoint and headline come from this exact snapshot.
  // Deposits less withdrawals, at report precision. Keep both parts of
  // the calculation on the same signed snapshot, even while equity moves.
  const funding = withCurve ? b.balance_cents - b.booked_cents.at(-1) : b.equity_cents - b.net_pnl_cents
  return {
    source: 'mt5_history', history_complete: true, cash_flows_reconciled: true,
    first_fill_utc: new Date(b.first_fill_ms).toISOString(),
    checked_utc: new Date(b.checked_ms).toISOString(),
    cumulative_pnl_usd: b.net_pnl_cents / 100,
    ...(funding > 0 ? { cumulative_pnl_pct: b.net_pnl_cents * 100 / funding } : {}),
    ...(withCurve ? { booked_cents: b.booked_cents } : {}),
  }
}

// Display only. Validate the two clocks as of the original observation,
// never extend the trading heartbeat or the live performance window.
export function archivedPerformance(m, b, now) {
  const at = Math.max(Date.parse(m?.updated_utc), b?.checked_ms)
  if (!Number.isSafeInteger(at) || at > now) return null
  const verified = performanceFor(m, b, at)
  return verified && { ...verified, equity_usd: b.equity_cents / 100 }
}
