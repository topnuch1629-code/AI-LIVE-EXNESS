import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { youtube } from '../public/js/core.mjs'
import { installLivePlayer } from '../public/js/live-player.mjs'

const page = readFileSync('public/index.html', 'utf8')
const feed = page.slice(page.indexOf('id="live-feed"'), page.indexOf('id="standings"'))
const dialog = page.match(/<dialog id="video"[\s\S]*?<\/dialog>/)[0]

test('No embedded resources are loaded with the local cover, and the two feeds remain distinct', () => {
  const poster = page.match(/<img class="cast"[^>]*src="([^"]+)"/)[1]
  const cover = feed.match(/<button class="liveCover"[^>]*>[\s\S]*?<\/button>/)[0]
  assert.ok(cover.includes('src="' + poster + '"'))
  assert.match(cover, /loading="lazy"/)
  assert.match(cover, /aria-controls="inlineLive"/)
  assert.doesNotMatch(page, /<(?:iframe|video)\b|<(?:img|script|link)\b[^>]*(?:youtube|ytimg)\./i)
  assert.match(feed, /<details class="masterDetails">\s*<summary>Master Live Relay Summary<\/summary>[\s\S]*?id="statSignals"[\s\S]*?<\/details>/)
  assert.match(feed, /Latest AI Decisions &amp; Trades[\s\S]*?id="killFeedBody"/)
})

test('All entry points offer in-page playback with matching YouTube fallbacks', () => {
  const live = new URL(youtube.liveUrl)
  assert.equal(live.origin,'https://www.youtube.com')
  assert.equal(live.pathname,'/watch')
  assert.match(live.searchParams.get('v'), /^[a-zA-Z0-9_-]{11}$/)
  const openers = [...page.matchAll(/<button [^>]*class="[^"]*\bwatch"[^>]*>/g)]
  assert.equal(openers.length,3)
  for (const [tag] of openers) assert.match(tag, /aria-haspopup="dialog" aria-controls="video"/)
  for (const area of [feed,dialog,page.match(/<noscript>[\s\S]*?<\/noscript>/)[0]]) {
    assert.ok(area.includes('href="' + youtube.liveUrl + '"'))
  }
  assert.match(dialog, /aria-label="Close player" data-close/)
  assert.match(feed, /class="footlink liveStop" hidden/)
})

function setup() {
  const nodes = new Map()
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, {
      children: [],
      replaceChildren(...items) { this.children = items },
      focus() { this.focused = true },
      getAttribute(name) { return name === 'aria-label' ? 'ดูไลฟ์สด' : null },
      showModal() { this.open = true },
      addEventListener(name, callback) { this[name] = callback },
    })
    return nodes.get(key)
  }
  const buttons = [get('.topWatch'),get('.liveExpand'),get('.reportfoot .watch')]
  const stop = installLivePlayer({
    querySelector: get, querySelectorAll: key => key === '.watch' ? buttons : [],
    createElement: tag => ({tag, focus(){}}),
  })
  return {get,buttons,stop}
}

test('Card plays in place only after a click and limits the cross-origin referrer to the site origin', () => {
  const {get,stop} = setup()
  const inline = get('#inlineLive')
  assert.equal(inline.children.length,0)
  assert.equal(get('#expandedLive').children.length,0)
  get('.liveCover').onclick()
  const [player] = inline.children
  assert.equal(player.tag, 'iframe')
  const url = new URL(player.src)
  assert.equal(url.origin,'https://www.youtube.com')
  assert.equal(url.pathname,'/embed/' + new URL(youtube.liveUrl).searchParams.get('v'))
  assert.equal(url.searchParams.get('autoplay'),'1')
  assert.equal(url.searchParams.get('playsinline'),'1')
  assert.equal(player.title,'ดูไลฟ์สด')
  assert.equal(player.allowFullscreen,true)
  assert.equal(player.referrerPolicy,'strict-origin-when-cross-origin')
  assert.ok(readFileSync('public/_headers','utf8').includes('frame-src ' + url.origin + '/embed/;'))
  assert.equal(get('.livePreview').hidden,true)
  assert.equal(get('.liveStop').hidden,false)
  get('.liveStop').onclick()
  assert.equal(inline.children.length,0)
  assert.equal(get('.liveCover').focused,true)
  assert.equal(get('.livePreview').hidden,false)
  get('.liveCover').onclick()
  stop()
  assert.equal(inline.children.length,0)
  assert.equal(get('.liveStop').hidden,true)
})

test('Switching to the large player stops inline playback and closing removes the iframe', () => {
  const {get,buttons} = setup()
  for (const button of buttons) {
    get('.liveCover').onclick()
    button.onclick()
    assert.equal(get('#video').open,true)
    assert.equal(get('#inlineLive').children.length,0)
    assert.equal(get('#expandedLive').children.length,1)
    get('#video').open = false
    get('#video').close()
    assert.equal(get('#expandedLive').children.length,0)
  }
})
