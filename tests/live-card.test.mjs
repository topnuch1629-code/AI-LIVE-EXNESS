import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { youtube } from '../public/js/core.mjs'
import { installLivePlayer } from '../public/js/live-player.mjs'

const page = readFileSync('public/index.html', 'utf8')
const feed = page.slice(page.indexOf('id="live-feed"'), page.indexOf('id="capitalSimulator"'))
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
  assert.equal(youtube.channelId, 'UC7IaMxOwBeU3-cH1epua3oQ')
  assert.equal(live.pathname,'/channel/' + youtube.channelId + '/live')
  assert.equal(live.search,'')
  assert.doesNotMatch(page, /youtube\.com\/watch\?v=/)
  for (const html of ['guide', 'methodology', 'replay', 'th/guide','th/methodology','th/replay']) {
    assert.ok(readFileSync('public/' + html + '.html','utf8').includes(youtube.liveUrl))
  }
  assert.match(readFileSync('public/js/follow.mjs','utf8'), /href=youtube\.liveUrl/)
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
  const timers = new Map()
  const messages = []
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, {
      id:key.slice(1), children:[], hidden:true,
      querySelector: name => get(key + ' ' + name),
      classList: {remove(){},toggle(){}},
      replaceChildren(...items) { this.children = items },
      focus() { this.focused = true },
      getAttribute(name) { return name === 'aria-label' ? 'ดูไลฟ์สด' : null },
      showModal() { this.open = true },
      addEventListener(name, callback) { this[name] = callback },
    })
    return nodes.get(key)
  }
  for (const sel of ['#inlineLive','#expandedLive']) get(sel).nextElementSibling = get(sel + ' notice')
  const buttons = [get('.topWatch'),get('.liveExpand'),get('.reportfoot .watch')]
  const win = Object.assign(new EventTarget(), {
    location:{origin:'https://ai-arena.live'},
    setTimeout(fn, ms) { timers.set(fn,ms); return fn },
    clearTimeout(id) { timers.delete(id) },
  })
  const root = Object.assign(new EventTarget(), {
    defaultView:win, hidden:false,
    querySelector:get, querySelectorAll:key=>key==='.watch' ? buttons : [],
    createElement:tag=>({
      tag, focus(){}, addEventListener(name,cb) { this[name] = cb },
      contentWindow:{postMessage(data,target) { messages.push([JSON.parse(data),target]) }},
    }),
  })
  const stop = installLivePlayer(root)
  function emit(frame, event, info, origin='https://www.youtube.com') {
    win.dispatchEvent(Object.assign(new Event('message'), {
      source:frame.contentWindow, origin, data:JSON.stringify({event,info}),
    }))
  }
  function tick(delay) {
    assert.deepEqual([...timers.values()],[delay])
    const [fn] = timers.keys()
    timers.delete(fn)
    fn()
  }
  return {get,buttons,stop,emit,tick,timers,root,messages}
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
  assert.equal(url.pathname,'/embed/live_stream')
  assert.equal(url.searchParams.get('channel'),youtube.channelId)
  assert.equal(url.searchParams.get('origin'),'https://ai-arena.live')
  assert.equal(url.searchParams.get('enablejsapi'),'1')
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

test('Live A ends, the channel is offline, then live B starts in the same slot without a fixed ID', () => {
  const {get,emit,tick,timers,messages} = setup()
  const host = get('#inlineLive')
  get('.liveCover').onclick()
  const [first] = host.children
  first.load({target:first})
  assert.deepEqual(messages.map(([m])=>m.args?.[0] || m.event),['listening','onStateChange','onError'])
  assert.ok(messages.every(([,origin])=>origin==='https://www.youtube.com'))
  emit(first,'onStateChange',1)
  emit(first,'onStateChange',0)
  emit(first,'onStateChange',0)
  assert.equal(host.nextElementSibling.hidden,false)
  tick(30000)
  const [waiting] = host.children
  assert.notEqual(waiting,first)
  emit(waiting,'onError',100)
  tick(60000)
  const [next] = host.children
  assert.notEqual(next,waiting)
  assert.equal(next.src,first.src)
  assert.equal(new URL(next.src).searchParams.get('channel'),youtube.channelId)
  emit(next,'onStateChange',1)
  emit(first,'onStateChange',0)
  assert.equal(timers.size,0)
  assert.equal(host.nextElementSibling.hidden,true)
  emit(next,'onStateChange',0)
  tick(30000)
})

test('Pause, buffering, autoplay restrictions and messages outside the actual player never restart it', () => {
  const {get,emit,timers} = setup()
  get('.liveCover').onclick()
  const [frame] = get('#inlineLive').children
  emit(frame,'onStateChange',0,'https://www.youtube.com.other.invalid')
  emit({contentWindow:{}},'onStateChange',0)
  emit(frame,'onError',153)
  emit(frame,'onAutoplayBlocked')
  assert.equal(timers.size,0)
  for (const state of [2,3,1]) {
    emit(frame,'onStateChange',0)
    emit(frame,'onStateChange',state)
    assert.equal(timers.size,0)
  }
})

test('Closed or hidden players do not poll and reopening the tab resumes only a due retry', () => {
  const {get,emit,tick,timers,root,buttons,stop} = setup()
  const host = get('#inlineLive')
  get('.liveCover').onclick()
  root.hidden = true
  emit(host.children[0],'onStateChange',0)
  const [first] = host.children
  tick(30000)
  assert.equal(first,host.children[0])
  root.hidden = false
  root.dispatchEvent(new Event('visibilitychange'))
  assert.notEqual(first,host.children[0])
  emit(host.children[0],'onError',100)
  stop()
  assert.equal(host.children.length,0)
  assert.equal(timers.size,0)
  buttons[0].onclick()
  const large = get('#expandedLive')
  for (const delay of [30000,60000,120000,120000]) {
    emit(large.children[0],'onError',100)
    tick(delay)
  }
  const [old] = large.children
  emit(old,'onError',150)
  large.nextElementSibling.querySelector('button').onclick()
  assert.notEqual(old,large.children[0])
  assert.equal(timers.size,0)
  emit(large.children[0],'onError',101)
  get('#video').open = false
  get('#video').close()
  assert.equal(timers.size,0)
  assert.equal(large.children.length,0)
})
