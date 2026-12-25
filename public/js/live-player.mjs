import { youtube } from './core.mjs?v=2.14.0'

const origin = 'https://www.youtube.com'

// Let YouTube resolve the current broadcast when the viewer presses Play.
// Do not pin a watch ID or fetch channel metadata on each page view.
function watchChannel(root, host, title) {
  const win = root.defaultView
  const notice = host.nextElementSibling
  const retry = notice.querySelector('button')
  let frame, timer, pending = false, delay = 30000

  function cancelRetry() {
    win.clearTimeout(timer)
    pending = false
    notice.hidden = true
  }

  function load() {
    cancelRetry()
    host.classList.remove('playing')
    frame = root.createElement('iframe')
    frame.title = title
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    const url = new URL('/embed/live_stream', origin)
    url.search = new URLSearchParams({
      channel: youtube.channelId, autoplay: 1, playsinline: 1, rel: 0,
      enablejsapi: 1, origin: win.location.origin,
    })
    frame.src = url.href
    frame.addEventListener('load', subscribe)
    host.replaceChildren(frame)
  }

  // Listen only to the active YouTube frame. No third-party script runs in
  // the member portal and no message can specify a URL or channel to load.
  function subscribe(event) {
    if (event.target !== frame) return
    const send = data => frame.contentWindow.postMessage(JSON.stringify(data), origin)
    send({ event: 'listening', id: 1, channel: 'widget' })
    for (const name of ['onStateChange', 'onError']) {
      send({ event: 'command', func: 'addEventListener', args: [name] })
    }
  }

  function resume() {
    if (pending && !root.hidden) load()
  }

  function waitForStream() {
    host.classList.remove('playing')
    if (!notice.hidden) return
    notice.hidden = false
    timer = win.setTimeout(() => {
      pending = true
      resume()
    }, delay)
    delay = Math.min(120000, delay * 2)
  }

  function receive(message) {
    if (message.origin !== origin || !frame?.contentWindow || message.source !== frame.contentWindow) return
    let data
    try { data = JSON.parse(message.data) } catch { return }
    if (data?.event === 'onError') {
      // Missing or unavailable broadcast. Do not keep retrying client
      // configuration failures or autoplay restrictions.
      if ([100, 101, 150].includes(data.info)) waitForStream()
      return
    }
    if (data?.event !== 'onStateChange') return
    if (data.info === 0) return waitForStream()
    if ([1, 2, 3].includes(data.info)) {
      // Playing, paused and buffering must never trigger a reload.
      cancelRetry()
      host.classList.toggle('playing', data.info === 1)
      if (data.info === 1) delay = 30000
    }
  }

  retry.onclick = () => {
    load()
    frame.focus({ preventScroll: true })
  }
  win.addEventListener('message', receive)
  root.addEventListener('visibilitychange', resume)
  load()
  if (host.id === 'inlineLive') frame.focus({ preventScroll: true })
  return () => {
    cancelRetry()
    retry.onclick = null
    win.removeEventListener('message', receive)
    root.removeEventListener('visibilitychange', resume)
    host.classList.remove('playing')
    host.replaceChildren()
    frame = null
  }
}

// Keep playback independent of periodic score and account updates.
export function installLivePlayer(root) {
  const preview = root.querySelector('.livePreview')
  const cover = root.querySelector('.liveCover')
  const inline = root.querySelector('#inlineLive')
  const channel = root.querySelector('.liveLinks strong')
  const stop = root.querySelector('.liveStop')
  const dialog = root.querySelector('#video')
  const expanded = root.querySelector('#expandedLive')
  let stopInline, stopExpanded

  function showInline(playing) {
    stopInline?.()
    preview.hidden = channel.hidden = playing
    inline.hidden = stop.hidden = !playing
    stopInline = playing ? watchChannel(root, inline, cover.getAttribute('aria-label')) : null
  }

  cover.onclick = () => showInline(true)
  stop.onclick = () => {
    showInline(false)
    cover.focus({ preventScroll: true })
  }
  for (const button of root.querySelectorAll('.watch')) {
    button.onclick = () => {
      showInline(false)
      stopExpanded?.()
      dialog.showModal()
      stopExpanded = watchChannel(root, expanded, cover.getAttribute('aria-label'))
    }
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return
    stopExpanded?.()
    stopExpanded = null
  })
  return () => showInline(false)
}
