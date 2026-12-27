import { arenaSnapshot } from '../../public/js/core.mjs'
import { cachedHistory } from '../lib/race.mjs'
import { readScores } from '../lib/score-source.mjs'

const readHistory = cachedHistory()

export default async function scores(request, context) {
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  try {
    const [raw, hourly] = await Promise.all([readScores(), readHistory()])
    const data = arenaSnapshot(raw)
    data.hourly = hourly
    // Preserve /api/follow background replay snapshot capture without blocking /api/scores
    if (typeof context?.waitUntil === 'function') {
      try {
        context.waitUntil(
          import('../lib/replay.mjs')
            .then(({ capture }) => capture(raw, data.stamp))
            .catch(() => console.warn('Replay snapshot unavailable')),
        )
      } catch { /* Optional background task unavailable */ }
    }
    return Response.json(data, {
      headers: {
        'Cache-Control': 'public, max-age=15, stale-while-revalidate=30',
        'Netlify-CDN-Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return Response.json({ offline: true }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}

export const config = { path: '/api/scores' }
