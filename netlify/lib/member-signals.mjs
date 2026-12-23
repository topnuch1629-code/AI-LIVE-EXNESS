export const OPEN_TTL_MS = 15_000

// Master connectivity alone must never opt a member in.
export function sourceReady(master, now) {
  const age = now - Date.parse(master?.updated_utc)
  return master?.copier_mode === 'LIVE' && master.entry_guard_ready === true && age >= 0 && age < 60_000 &&
    Array.isArray(master.active_top2) && master.active_top2.length === 2 && new Set(master.active_top2).size === 2 &&
    Number.isFinite(master.daily_pnl_pct) && master.max_daily_loss_pct > 0 &&
    master.daily_pnl_pct > -Math.min(5, master.max_daily_loss_pct)
}

export function eligibleOpen(event, master) {
  // Do not forward incomplete, off-team or unprotected entries. Exits stay separate.
  const positive = n => Number.isFinite(n) && n > 0
  if (event.master_filled !== true || !master?.active_top2?.includes(event.provider) || !event.symbol ||
      !Number.isSafeInteger(event.demo_position_id) || event.demo_position_id <= 0 ||
      ![event.entry_price, event.stop_loss, event.take_profit, event.demo_volume,
        event.demo_contract_size, event.demo_equity_usd].every(positive)) return false
  const { side, entry_price: price, stop_loss: stop, take_profit: target } = event
  return side === 'BUY' ? stop < price && price < target
    : side === 'SELL' && target < price && price < stop
}
