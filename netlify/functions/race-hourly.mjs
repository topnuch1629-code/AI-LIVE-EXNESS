import { arenaSnapshot } from '../../public/js/core.mjs'
import { readScores } from '../lib/score-source.mjs'
import { recordHour } from '../lib/race.mjs'

// Keep the chart populated even when nobody has the homepage open.
export default async function hourly() {
  try {
    if (!await recordHour(arenaSnapshot(await readScores()))) console.warn('No new race sample')
  } catch {
    console.warn('Hourly race sample unavailable')
    return new Response(null, { status: 503 })
  }
}

export const config = { schedule: '7 * * * *' }
