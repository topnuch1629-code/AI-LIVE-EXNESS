import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { youtube } from '../public/js/core.mjs'

const page = readFileSync('public/index.html', 'utf8')
const feed = page.slice(page.indexOf('id="live-feed"'), page.indexOf('id="standings"'))
const preview = page.match(/<dialog id="video"[\s\S]*?<\/dialog>/)[0]

test('Inline and expanded covers share the local hero without embedding the restricted player', () => {
  const poster = page.match(/<img class="cast"[^>]*src="([^"]+)"/)[1]
  for (const region of [feed,preview]) {
    const cover = region.match(/<a class="liveCover watch"[^>]*>[\s\S]*?<\/a>/)[0]
    assert.ok(cover.includes('src="' + poster + '"'))
    assert.match(cover, /loading="lazy"/)
  }
  assert.doesNotMatch(page, /<(?:iframe|video)\b|<(?:img|script|link)\b[^>]*(?:youtube|ytimg)\./i)
  assert.doesNotMatch(readFileSync('public/js/app.mjs','utf8'), /youtube(-nocookie)?\.com\/embed\//)
  assert.match(feed, /<\/a>\s*<button[^>]*class="liveExpand"[^>]*aria-controls="video"[^>]*aria-label="Expand live preview"/)
  assert.match(preview, /aria-label="Close preview" data-close/)
  assert.match(feed, /<details class="masterDetails">\s*<summary>Master Live Relay Summary<\/summary>[\s\S]*?id="statSignals"[\s\S]*?<\/details>/)
  assert.match(feed, /Latest AI Decisions &amp; Trades[\s\S]*?id="killFeedBody"/)
})

test('Header, card, standings, preview and no-script links lead directly to the same broadcast', () => {
  const live = new URL(youtube.liveUrl)
  assert.equal(live.origin,'https://www.youtube.com')
  assert.equal(live.pathname,'/watch')
  assert.match(live.searchParams.get('v'), /^[a-zA-Z0-9_-]{11}$/)
  const watch = [...page.matchAll(/<a [^>]*class="[^"]*\bwatch"[^>]*>/g)]
  assert.equal(watch.length,4)
  for (const [tag] of watch) {
    assert.ok(tag.includes('href="' + youtube.liveUrl + '"'))
    assert.match(tag, /target="_blank" rel="noopener"/)
    assert.doesNotMatch(tag, /aria-haspopup/)
  }
  for (const region of [feed.match(/<div class="liveLinks">[\s\S]*?<\/div>/)[0], page.match(/<noscript>[\s\S]*?<\/noscript>/)[0]]) {
    assert.ok(region.includes('href="' + youtube.liveUrl + '"'))
  }
})
