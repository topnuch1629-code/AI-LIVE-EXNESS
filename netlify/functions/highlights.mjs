import { acceptedEdition, clipStore, catalogKey } from '../lib/english-shorts.mjs'

// This read path has no access to user input as a destination or an upstream
// API query. A viewer can only request a cover for an already approved clip.
export async function readHighlights(request, { store = clipStore(), send = fetch } = {}) {
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  const catalog = await store.get(catalogKey, { type: 'json' })
  if (!catalog) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  const clips = catalog.clips.filter(acceptedEdition)
  const cover = new URL(request.url).searchParams.get('cover')
  if (cover !== null) {
    if (!/^[\w-]{11}$/.test(cover) || !clips.some(c => c.id === cover)) {
      return new Response(null, { status: 404 })
    }
    const result = await send('https://i.ytimg.com/vi/' + cover + '/hqdefault.jpg',
      { redirect: 'error', signal: AbortSignal.timeout(4500) })
    if (!result.ok || !result.headers.get('content-type')?.startsWith('image/jpeg')) {
      return new Response(null, { status: 404 })
    }
    return new Response(result.body, { headers: {
      'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=3600', 'Netlify-CDN-Cache-Control': 'public, s-maxage=86400',
      'Netlify-Vary': 'query=cover',
    } })
  }
  return Response.json({ clips, verifiedAt: catalog.verifiedAt }, { headers: {
    'Cache-Control': 'public, max-age=30', 'Netlify-CDN-Cache-Control': 'public, s-maxage=60',
    'Netlify-Vary': 'query=cover',
  } })
}

export default async function highlights(request) {
  try { return await readHighlights(request) }
  catch { return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }) }
}

export const config = { path: '/api/highlights' }
