// Separate from entry risk. The MT5 reader reconciles the full, dedicated
// account ledger in USC before attesting to the cash flows and net result.
const fields = ['first_fill_ms', 'checked_ms', 'balance_cents', 'equity_cents', 'net_pnl_cents', 'open_count']
export const maxAgeMs = 120_000

export function validBasis(b, now) {
  return b != null && typeof b === 'object' && !Array.isArray(b) &&
    Object.keys(b).length === fields.length && fields.every(k => Number.isSafeInteger(b[k])) &&
    b.first_fill_ms > 0 && b.first_fill_ms <= b.checked_ms && b.checked_ms <= now &&
    now - b.checked_ms < maxAgeMs && b.open_count >= 0 &&
    Math.abs(b.balance_cents) < 1e14 && b.equity_cents > 0 && b.equity_cents < 1e14 &&
    (b.open_count !== 0 || b.balance_cents === b.equity_cents) &&
    Number.isSafeInteger(b.net_pnl_cents * 1000)
}

export function performanceFor(m, b, now) {
  if (!validBasis(b, now) || m?.performance_basis_ready !== true || m.account_type !== 'cent' ||
      m.currency !== 'USC' || m.copier_mode !== 'LIVE' || m.entry_guard_ready !== true ||
      !Number.isFinite(m.balance_usd) ||
      !Number.isFinite(m.equity_usd) || m.equity_usd <= 0 ||
      Math.round(m.balance_usd * 100) !== b.balance_cents || m.open_positions_count !== b.open_count) return null
  if (b.open_count === 0 && Math.round(m.equity_usd * 100) !== b.equity_cents) return null
  const stamp = Date.parse(m.updated_utc)
  if (!Number.isFinite(stamp) || stamp < b.first_fill_ms || stamp > now || now - stamp >= maxAgeMs) return null
  // Keep the result from the reconciled MT5 snapshot, including floating P&L.
  // The current chart can tick separately. Never add the daily result again.
  return {
    source: 'mt5_history', history_complete: true, cash_flows_reconciled: true,
    first_fill_utc: new Date(b.first_fill_ms).toISOString(),
    checked_utc: new Date(b.checked_ms).toISOString(),
    cumulative_pnl_usd: b.net_pnl_cents / 100,
  }
}
