import { getStore } from '@netlify/blobs'
import { equityPoint, validEquity } from '../../public/js/equity-history.mjs'
import { missingTotals, slot } from '../../public/js/race-data.mjs'
import { readyScores } from '../../public/js/standings.mjs'

export const equityStore = () => getStore({ name: 'arena-race-v1', consistency: 'strong' })
export const equityKey = 'equity-hourly-v1'

// The first record is deliberately pinned by the validated historical import.
// Never replace a missing or damaged archive with a one-hour chart.
export async function appendEquity(data, store = equityStore(), now = Date.now()) {
  if (!readyScores(data, now) || missingTotals(data)) return false
  const point = equityPoint(data)
  if (!point) return false
  const old = await store.getWithMetadata(equityKey, { type: 'json' })
  if (!old?.etag || !validEquity(old.data, now + 20000)) throw Error('Equity archive unavailable')
  if (slot(point[0]) <= slot(old.data.at(-1)[0])) return false
  const next = [...old.data, point]
  if (!validEquity(next, now + 20000)) throw Error('Invalid archive update')
  const saved = await store.setJSON(equityKey, next, { onlyIfMatch: old.etag })
  return saved.modified
}
