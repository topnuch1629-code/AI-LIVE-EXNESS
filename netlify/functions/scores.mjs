import { arenaSnapshot } from '../../public/js/core.mjs'

export default async function scores(request, context) {
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  try {
    const response = await fetch('https://ai-trading-arena-live.netlify.app/api/live-state', {
      signal: AbortSignal.timeout(5500),
      redirect: 'error',
    })
    if (!response.ok) throw Error('Upstream error')
    const raw = await response.json()
    const data = arenaSnapshot(raw)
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
