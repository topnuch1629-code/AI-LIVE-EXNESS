import { current, teams } from './core.mjs'

export function readyScores(data, now = Date.now()) {
  const rows = data?.rows
  return current(data?.stamp, now) && Array.isArray(rows) && rows.length === 4 &&
    rows.every((r, i) => typeof r?.id === 'string' && Object.hasOwn(teams, r.id) && r.rank === i + 1 &&
      [r.net, r.gross, r.cost].every(Number.isFinite) && (i === 0 || rows[i - 1].net >= r.net)) &&
    new Set(rows.map(r => r.id)).size === 4
}

const key = 'arena.ranks.v1'
const day = stamp => Math.floor(stamp / 86400000)

// Retain only the latest order of four public team names for each of two UTC days.
// Neither the position in a chart array nor today's first visit is a closing rank.
export function yesterdayRanks(data, browser, now = Date.now()) {
  if (!readyScores(data, now) || day(data.stamp) !== day(now)) return null
  try {
    const store = browser.localStorage
    let saved
    try { saved = JSON.parse(store.getItem(key)) } catch { /* Start with a clean sample. */ }
    const valid = (item, date) => Number.isSafeInteger(item?.stamp) && day(item.stamp) === date &&
      Array.isArray(item.ids) && item.ids.length === 4 && new Set(item.ids).size === 4 &&
      item.ids.every(id => typeof id === 'string' && Object.hasOwn(teams, id))
    const prior = [saved?.today, saved?.prior].find(item => valid(item, day(now) - 1))
    if (!valid(saved?.today, day(now)) || saved.today.stamp < data.stamp) {
      store.setItem(key, JSON.stringify({ today: { stamp: data.stamp, ids: data.rows.map(r => r.id) }, prior }))
    }
    return prior ? Object.fromEntries(prior.ids.map((id, i) => [id, i + 1])) : null
  } catch { return null }
}
