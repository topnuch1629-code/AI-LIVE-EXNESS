import { columns, slot } from './race-data.mjs?v=2.21.0'

// Same column order as the score tape but a separate series and unit:
// timestamp, Gemini equity, Claude equity, Grok equity, OpenAI equity (USD cents).
export function validEquity(rows, end) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100000) return false
  let previous = -1
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 5 || !row.every(Number.isSafeInteger) ||
        row[0] <= 0 || row[0] > end || slot(row[0]) <= previous ||
        row.slice(1).some(n => Math.abs(n) >= 1e11)) return false
    previous = slot(row[0])
  }
  return true
}

export function equityPoint({ stamp, rows }) {
  if (!Number.isSafeInteger(stamp) || !Array.isArray(rows) || rows.length !== 4) return null
  const point = [stamp]
  for (const id of columns) {
    const equity = rows.find(row => row?.id === id)?.equity
    if (!Number.isFinite(equity)) return null
    point.push(Math.round(equity * 100))
  }
  return validEquity([point], stamp) ? point : null
}

export function withLatest(history, live) {
  const last = live && equityPoint(live)
  return last && last[0] > (history.at(-1)?.[0] ?? 0) ? [...history, last] : history
}
