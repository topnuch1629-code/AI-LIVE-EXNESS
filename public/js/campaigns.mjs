// Public channel tags only. The partner code and per-click ID come from the server.
export const campaignIds = Object.freeze({
  'yt-live': '46088',
  'yt-shorts': '46089',
  facebook: '46090',
  tiktok: '46091',
  instagram: '46092',
  line: '46093',
  website: '46094',
})

export function campaignSource(value) {
  if (typeof value !== 'string' || value.length > 40) return ''
  const source = value.trim().toLowerCase()
  if (source === 'yt-desc') return 'yt-live' // Existing channel and live descriptions.
  return Object.hasOwn(campaignIds, source) ? source : ''
}

// A tagged visit wins in its own tab. The guide, replay and language controls
// are internal navigation, not new acquisition channels.
export function landingSource(search, browser) {
  const tags = new URLSearchParams(search).getAll('utm_source')
  const tag = tags.length === 1 ? tags[0] : ''
  const key = 'arena.referral.source'
  let source = campaignSource(tag)
  if (tags.length && !source && !['guide', 'replay'].includes(tag)) source = 'website'
  try {
    if (source) browser.sessionStorage.setItem(key, source)
    else source = campaignSource(browser.sessionStorage.getItem(key))
  } catch { /* Storage can be unavailable in embedded browsers. */ }
  return source || 'website'
}
