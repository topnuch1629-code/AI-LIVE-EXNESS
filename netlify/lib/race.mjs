import { getStore } from '@netlify/blobs'
import { historyWindow, missingTotals, sample, slot } from '../../public/js/race-data.mjs'
import { readyScores } from '../../public/js/standings.mjs'

const raceStore = () => getStore({ name: 'arena-race-v1', consistency: 'strong' })
const key = 'hourly'

export async function recordHour(data, store = raceStore(), now = Date.now()) {
  if (!readyScores(data, now) || missingTotals(data) || !Number.isSafeInteger(data.stamp)) return false
  const old = await store.getWithMetadata(key, { type: 'json' })
  if (old && (!Array.isArray(old.data) || slot(old.data.at(-1)?.[0]) >= slot(data.stamp))) return false
  const next = [...historyWindow(old?.data, data.stamp), sample(data)]
  if (!historyWindow(next, data.stamp + 1).length) return false
  const result = await store.setJSON(key, next, old ? { onlyIfMatch: old.etag } : { onlyIfNew: true })
  return result.modified
}

// Start in parallel with the existing upstream request. Timeouts or a missing
// store must never take down current scores or the separate member feed.
export function cachedHistory(read = () => raceStore().get(key, { type: 'json' })) {
  let last = [], until = 0
  return async (now = Date.now()) => {
    if (now >= until) {
      let timer
      try {
        const timeout = new Promise((_, fail) => { timer = setTimeout(fail, 900) })
        last = historyWindow(await Promise.race([read(), timeout]), now + 20001)
        until = now + 300000
      } catch {
        until = now + 30000
      } finally {
        clearTimeout(timer)
      }
    }
    return historyWindow(last, now + 20001)
  }
}
