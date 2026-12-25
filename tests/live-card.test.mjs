import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { youtube } from '../public/js/core.mjs'

const page = readFileSync('public/index.html', 'utf8')
const feed = page.slice(page.indexOf('id="live-feed"'), page.indexOf('id="standings"'))

test('The cover uses the existing hero asset and the page loads no initial player', () => {
  const poster = page.match(/<img class="cast"[^>]*src="([^"]+)"/)[1]
  const cover = feed.match(/<button[^>]*class="liveCover watch"[^>]*>[\s\S]*?<\/button>/)[0]
  assert.match(cover, /aria-controls="video"/)
  assert.ok(cover.includes('src="' + poster + '"'))
  assert.match(cover, /loading="lazy"/)
  assert.doesNotMatch(page, /<(?:iframe|video)\b|<(?:img|script|link)\b[^>]*(?:youtube|ytimg)\./i)
  assert.match(feed, /<details class="masterDetails">\s*<summary>Master Live Relay Summary<\/summary>[\s\S]*?id="statSignals"[\s\S]*?<\/details>/)
  assert.match(feed, /Latest AI Decisions &amp; Trades[\s\S]*?id="killFeedBody"/)
})

test('The live card, dialog and no-script fallback all link to the same broadcast', () => {
  const live = new URL(youtube.liveUrl)
  assert.equal(live.origin,'https://www.youtube.com')
  assert.match(live.searchParams.get('v'), /^[a-zA-Z0-9_-]{11}$/)
  for (const region of [feed, page.match(/<dialog id="video"[\s\S]*?<\/dialog>/)[0], page.match(/<noscript>[\s\S]*?<\/noscript>/)[0]]) {
    const href = region.match(/href="(https:\/\/www\.youtube\.com\/watch[^"]+)"/)[1]
    assert.equal(href, youtube.liveUrl)
  }
})
