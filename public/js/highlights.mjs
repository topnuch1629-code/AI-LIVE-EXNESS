// Only include AI Trading Arena episodes reviewed for English narration.
export const highlights = [
  { episode: 11, published: '2026-12-25', id: 'lduHpJJHLm4', duration: '2:40', title: 'Grok takes third by $0.78' },
  { episode: 10, published: '2026-12-25', id: 'VHuK7IUGv_c', duration: '2:56', title: 'Four teams face the press' },
  { episode: 9, published: '2026-12-24', id: 'UsvDD8Lt_dk', duration: '2:21', title: 'Which AI would you back?' },
  { episode: 8, published: '2026-12-24', id: 'S7z5g7rlxHw', duration: '1:01', title: 'Only $57.93 apart' },
  { episode: 7, published: '2026-12-24', id: 'zzSmEsT8TtE', duration: '2:39', title: 'Gemini’s first seven results' },
]

export function installHighlights(root, stopInlineLive) {
  const section = root.querySelector('#highlights')
  const rail = section.querySelector('#clipRail')
  const nav = section.querySelector('.clipNav')
  const [back, forward] = nav.querySelectorAll('button')
  const dialog = root.querySelector('#highlightPlayer')
  const title = dialog.querySelector('#clipTitle')
  const player = dialog.querySelector('#clipFrame')
  const link = dialog.querySelector('a')
  const [previous, next] = dialog.querySelectorAll('.clipNav button')

  // Build once, before startLanguage collects the text nodes. Score refreshes
  // and locale changes leave the current scroll position and player intact.
  const cards = highlights.map(({ episode, published, duration, title }, index) => {
    const card = root.createElement('button')
    card.type = 'button'
    card.className = 'clipCard'
    card.dataset.episode = episode
    card.setAttribute('aria-haspopup', 'dialog')
    card.setAttribute('aria-controls', dialog.id)
    card.innerHTML = `
      <img src="/assets/highlights/ep-${episode}.webp" width="480" height="854"
           decoding="async" loading="lazy" fetchpriority="low" alt="">
      <b class="clipEpisode" translate="no">EP ${String(episode).padStart(2, '0')}</b>
      <span class="clipMeta" translate="no">
        <span class="clipPlay" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M6 3.8a1 1 0 0 1 1.5-.87l14 8.2a1 1 0 0 1 0 1.74l-14 8.2A1 1 0 0 1 6 20.2z"/></svg></span>
        <span>${duration}</span>
      </span>
      <strong></strong>
      <small class="clipDate"><span>Published</span> <time datetime="${published}">${published}</time></small>`
    card.querySelector('strong').textContent = title
    card.onclick = () => {
      stopInlineLive()
      play(index)
      dialog.showModal()
    }
    rail.append(card)
    return card
  })

  function updateNav() {
    const end = rail.scrollWidth - rail.clientWidth
    nav.hidden = end <= 1
    back.disabled = rail.scrollLeft <= 1
    forward.disabled = rail.scrollLeft >= end - 1
  }
  function move(direction) {
    if (cards.length < 2) return
    const stride = cards[1].offsetLeft - cards[0].offsetLeft
    rail.scrollBy({ left: direction * stride })
  }
  back.onclick = () => move(-1)
  forward.onclick = () => move(1)
  rail.addEventListener('scroll', updateNav, { passive: true })
  section.hidden = false
  if (root.defaultView.ResizeObserver) new root.defaultView.ResizeObserver(updateNav).observe(rail)
  else root.defaultView.addEventListener('resize', updateNav)
  updateNav()

  let active
  function play(index) {
    active = index
    const clip = highlights[index]
    const frame = root.createElement('iframe')
    frame.title = title.textContent = 'EP ' + clip.episode + ' · ' + cards[index].querySelector('strong').textContent
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    frame.src = 'https://www.youtube.com/embed/' + clip.id + '?autoplay=1&playsinline=1&rel=0'
    link.href = 'https://www.youtube.com/shorts/' + clip.id
    player.replaceChildren(frame)
  }
  previous.onclick = () => play((active + cards.length - 1) % cards.length)
  next.onclick = () => play((active + 1) % cards.length)
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'ArrowLeft') previous.click()
    if (event.key === 'ArrowRight') next.click()
  })
  dialog.addEventListener('close', () => {
    if (!dialog.open) player.replaceChildren()
  })
}
