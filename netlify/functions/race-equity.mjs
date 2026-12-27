import { equityKey, equityStore } from '../lib/equity-history.mjs'
import { validEquity } from '../../public/js/equity-history.mjs'

// Keep the multi-day series out of the 30-second scores response.
export async function readEquity(request, store = equityStore(), now = Date.now()) {
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  const points = await store.get(equityKey, { type: 'json' })
  if (!validEquity(points, now + 20000)) throw Error('Equity unavailable')
  return Response.json({ points }, { headers: {
    'Cache-Control': 'public, max-age=180',
    'Netlify-CDN-Cache-Control': 'public, s-maxage=300',
    'X-Content-Type-Options': 'nosniff',
  } })
}

export default async function history(request) {
  try { return await readEquity(request) }
  catch { return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }) }
}

export const config = { path: '/api/race-equity' }
