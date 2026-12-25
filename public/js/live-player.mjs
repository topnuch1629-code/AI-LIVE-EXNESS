import { youtube } from './core.mjs'

// Keep playback independent of periodic score and account updates.
export function installLivePlayer(root) {
  const preview = root.querySelector('.livePreview')
  const cover = root.querySelector('.liveCover')
  const inline = root.querySelector('#inlineLive')
  const channel = root.querySelector('.liveLinks strong')
  const stop = root.querySelector('.liveStop')
  const dialog = root.querySelector('#video')
  const expanded = root.querySelector('#expandedLive')

  function play(host) {
    const id = new URL(youtube.liveUrl).searchParams.get('v')
    const frame = root.createElement('iframe')
    frame.title = cover.getAttribute('aria-label')
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    frame.src = `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0`
    host.replaceChildren(frame)
    return frame
  }

  function showInline(playing) {
    preview.hidden = channel.hidden = playing
    inline.hidden = stop.hidden = !playing
    if (!playing) inline.replaceChildren()
  }

  cover.onclick = () => {
    showInline(true)
    play(inline).focus({ preventScroll: true })
  }
  stop.onclick = () => {
    showInline(false)
    cover.focus({ preventScroll: true })
  }

  for (const button of root.querySelectorAll('.watch')) {
    button.onclick = () => {
      showInline(false)
      dialog.showModal()
      play(expanded)
    }
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) expanded.replaceChildren()
  })
  return () => showInline(false)
}
