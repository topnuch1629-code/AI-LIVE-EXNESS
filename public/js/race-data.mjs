// Wire format v1: UTC milliseconds and four net P&Ls in integer USD cents.
// The columns are fixed across changes of rank.
export const columns = ['Gemini', 'Claude', 'Grok', 'OpenAI']
export const hour = 3600000
export const slot = ms => Math.floor(ms / hour)

export function sample({ stamp, rows }) {
  return [stamp, ...columns.map(id => Math.round(rows.find(row => row.id === id).net * 100))]
}

export function historyWindow(input, end) {
  if (!Array.isArray(input) || input.length > 25) return []
  const points = []
  let previous = -1
  for (const point of input) {
    if (!Array.isArray(point) || point.length !== 5 || !point.every(Number.isSafeInteger) ||
        point.slice(1).some(value => Math.abs(value) >= 1e11) ||
        point[0] <= 0 || slot(point[0]) <= previous) return []
    previous = slot(point[0])
    if (point[0] >= end - 24 * hour && point[0] < end) points.push(point)
  }
  return points
}

// A fresh timestamp can accompany lost trade totals while API spend survives.
// Don't turn an all-team loss of history into a sudden change of leader.
export function missingTotals(data) {
  return Array.isArray(data?.rows) && data.rows.length === 4 && data.rows.every(r =>
    r?.equity === 10000 && r.gross === 0 && r.wins === 0 && r.losses === 0 && r.cost > 0)
}

// Historical totals have neither decisions nor trade statistics. Never pass
// them to a live feed, trial, yesterday comparison or Master selection.
export function lastObserved(hourly, now = Date.now()) {
  const points = historyWindow(hourly, now + 1)
  if (!points.length) return null
  const [stamp, ...cents] = points.at(-1)
  const rows = columns.map((id, i) => ({ id, net: cents[i] / 100 }))
    .sort((a, b) => b.net - a.net)
    .map((row, i) => ({ ...row, rank: i + 1 }))
  return { stamp, rows, hourly: points }
}
