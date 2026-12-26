import { getStore } from '@netlify/blobs'
import { youtube } from '../../public/js/core.mjs'
import { highlights } from '../../public/js/highlights.mjs'

const channel = youtube.channelId
const feed = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + channel
export const clipStore = () => getStore({ name: 'arena-english-shorts-v1', consistency: 'strong' })
export const catalogKey = 'catalog'
const revision = 2
const archive = new Map(highlights.map(c => [c.episode, c.id]))
const lastReviewed = Math.max(...archive.keys())
const english = /^en(?:-[a-z0-9]+)*$/i

// Some older Thai uploads carry English language tags. Pin the reviewed
// archive to exact cuts and reject conflicting language cues on new uploads.
export function acceptedEdition({ episode, id, title }) {
  if (episode <= lastReviewed) return archive.get(episode) === id
  return /[a-z]{2}/i.test(title) && !/\p{Script=Thai}|\b(?:TH|Thai)\b/iu.test(title)
}

// Only the channel feed's actual /shorts/ links qualify. A short duration,
// English title, subtitle track or #Shorts tag alone is not evidence.
export function shortIds(xml) {
  if (!xml.includes('<uri>https://www.youtube.com/channel/' + channel + '</uri>') ||
      !xml.includes('</feed>') || xml.length > 1_000_000) throw Error('feed-format')
  const ids = new Set()
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1]
    if (id && entry.includes('<yt:channelId>' + channel + '</yt:channelId>') &&
        entry.includes('href="https://www.youtube.com/shorts/' + id + '"')) ids.add(id)
  }
  return [...ids].slice(0, 25)
}

function clipFrom(item, now) {
  const { id, snippet: s, status, contentDetails } = item
  if (s?.channelId !== channel || typeof s.title !== 'string' || !english.test(s.defaultAudioLanguage || '') ||
      (s.defaultLanguage && !english.test(s.defaultLanguage)) ||
      /\p{Script=Thai}/u.test(s.description || '') ||
      s.liveBroadcastContent !== 'none' || status?.privacyStatus !== 'public' ||
      status.uploadStatus !== 'processed' || status.embeddable !== true ||
      contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') return
  const stamp = Date.parse(s.publishedAt)
  const match = /^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails?.duration)
  const seconds = match && (Number(match[1] || 0) * 60 + Number(match[2] || 0))
  if (!Number.isFinite(stamp) || stamp > now || !seconds || seconds > 180) return
  const episode = /\bEP(?:ISODE)?\s*[.#-]?\s*0*([1-9]\d{0,4})\b/i.exec(s.title)
  if (!episode || !acceptedEdition({ episode: Number(episode[1]), id, title: s.title })) return
  const text = s.title.replace(episode[0], '').replace(/#shorts?\b/ig, '')
    .replace(/^[\s|:—–.-]+|[\s|:—–.-]+$/g, '').replace(/\s+/g, ' ')
  const title = text.length > 49 ? Array.from(text).slice(0, 46).join('').trimEnd() + '…' : text
  return { id, episode: Number(episode[1]), published: new Date(stamp).toISOString().slice(0, 10),
    title: title || 'AI Trading Arena', duration: Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'), stamp }
}

export async function syncShorts({ store = clipStore(), key = process.env.ARENA_YOUTUBE_PUBLIC_KEY,
  send = fetch, now = Date.now() } = {}) {
  if (!key) throw Error('missing-key')
  const old = await store.get(catalogKey, { type: 'json' })
  const feedResponse = await send(feed, { redirect: 'error', signal: AbortSignal.timeout(5500) })
  if (!feedResponse.ok) throw Error('feed-unavailable')
  const recent = shortIds(await feedResponse.text())
  // Compare feed IDs every ten minutes. Recheck even unchanged videos hourly
  // to catch edits to language, privacy, embedding or availability.
  if (old?.revision === revision && now >= old.verifiedAt && now - old.verifiedAt < 3600000 &&
      JSON.stringify(recent) === JSON.stringify(old.recent)) {
    return { count: old.clips.length, refreshed: false }
  }
  // Revalidate the archive too. Never re-publish a removed item from the seed.
  const ids = [...new Set([...recent, ...(old?.clips ?? highlights).map(clip => clip.id)])]
  if (!ids.length) return { count: 0, refreshed: false }
  const url = new URL('https://youtube.googleapis.com/youtube/v3/videos')
  url.searchParams.set('id', ids.join(','))
  url.searchParams.set('part', 'snippet,status,contentDetails')
  url.searchParams.set('fields', 'items(id,snippet(channelId,title,description,publishedAt,defaultLanguage,defaultAudioLanguage,liveBroadcastContent),status(privacyStatus,uploadStatus,embeddable),contentDetails(duration,contentRating))')
  const response = await send(url, { headers: { 'x-goog-api-key': key }, redirect: 'error',
    signal: AbortSignal.timeout(5500) })
  if (!response.ok) throw Error('metadata-unavailable')
  const { items } = await response.json()
  if (!Array.isArray(items)) throw Error('metadata-format')
  const valid = items.filter(item => ids.includes(item.id)).map(item => clipFrom(item, now))
    .filter(clip => clip && acceptedEdition(clip)).sort((a,b) => b.stamp - a.stamp)
  const clips = []
  for (const { stamp, ...clip } of valid) {
    if (!clips.some(c => c.episode === clip.episode || c.id === clip.id)) clips.push(clip)
    if (clips.length === 20) break
  }
  await store.setJSON(catalogKey, { revision, recent, verifiedAt: now, clips })
  return { count: clips.length, refreshed: true }
}
