import { syncShorts } from '../lib/english-shorts.mjs'

export default async function sync() {
  try {
    console.log('Shorts sync', await syncShorts())
  } catch (error) {
    const known = ['missing-key','feed-format','feed-unavailable','metadata-format','metadata-unavailable']
    console.warn('Shorts sync retained previous list', known.includes(error.message) ? error.message : 'unavailable')
    return new Response(null, { status: 503 })
  }
}

export const config = { schedule: '*/10 * * * *' }
