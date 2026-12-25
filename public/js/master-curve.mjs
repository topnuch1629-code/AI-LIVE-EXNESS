// Shared wire format. Each checkpoint is booked cumulative P&L in USD cents.
// The final interval can be shorter. Never rebase a long series to a recent window.
export function checkpointStep(duration) {
  const hour = 3_600_000
  return Math.max(1, Math.ceil(duration / (360 * hour))) * hour
}

export function validCheckpoints(values, duration) {
  if (!Number.isSafeInteger(duration) || duration <= 0 || !Array.isArray(values) ||
      values.length !== Math.ceil(duration / checkpointStep(duration)) + 1) return false
  for (const cents of values) {
    if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(cents * 1000)) return false
  }
  return true
}

export function masterCurve(performance, result) {
  const current = result?.cumulative
  if (!current || performance?.first_fill_utc !== new Date(current.since).toISOString() ||
      performance.checked_utc !== new Date(current.checked).toISOString() ||
      performance.cumulative_pnl_usd !== current.amount) return null
  const duration = current.checked - current.since
  const values = performance.booked_cents
  if (!validCheckpoints(values, duration) ||
      (result.positions === 0 && values.at(-1) / 100 !== current.amount)) return null
  const step = checkpointStep(duration)
  return {
    booked: values.map((cents, i) => ({
      time: current.since + Math.min(duration, i * step), value: cents / 100,
    })),
    latest: { time: current.checked, value: current.amount },
  }
}
