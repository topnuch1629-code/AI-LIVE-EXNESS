// Only include AI Trading Arena episodes reviewed for English narration.
export const highlights = [
  { episode: 14, published: '2026-12-26', id: 'xly6wFFbl_U', duration: '2:26', title: 'Inside Gemini’s two winning trades' },
  { episode: 13, published: '2026-12-26', id: 'w_ZFeL45iPA', duration: '1:46', title: 'Week 1 in 106 seconds' },
  { episode: 12, published: '2026-12-26', id: 'k4zU0Gn-kgU', duration: '2:17', title: 'How Gemini took the lead' },
  { episode: 11, published: '2026-12-25', id: 'lduHpJJHLm4', duration: '2:40', title: 'Grok takes third by $0.78' },
  { episode: 10, published: '2026-12-25', id: 'VHuK7IUGv_c', duration: '2:56', title: 'Four teams face the press' },
  { episode: 9, published: '2026-12-24', id: 'UsvDD8Lt_dk', duration: '2:21', title: 'Which AI would you back?' },
  { episode: 8, published: '2026-12-24', id: 'S7z5g7rlxHw', duration: '1:01', title: 'Only $57.93 apart' },
  { episode: 7, published: '2026-12-24', id: 'zzSmEsT8TtE', duration: '2:39', title: 'Gemini’s first seven results' },
]

// Keep editorial translations and original posters tied to exact video IDs.
const curated = new Map(highlights.map(clip => [clip.id, clip]))
export function checkedList(data) {
  if (!Array.isArray(data?.clips) || data.clips.length > 20 || !Number.isSafeInteger(data.verifiedAt)) return
  const seen = new Set()
  const episodes = new Set()
  const clips = []
  for (const clip of data.clips) {
    if (!clip || typeof clip.id !== 'string' || !/^[\w-]{11}$/.test(clip.id) ||
        !Number.isSafeInteger(clip.episode) || clip.episode < 1 || clip.episode > 99999 ||
        typeof clip.title !== 'string' || !clip.title.trim() || clip.title.length > 120 ||
        typeof clip.duration !== 'string' || !/^(?:[0-2]:[0-5]\d|3:00)$/.test(clip.duration) ||
        typeof clip.published !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(clip.published) ||
        !Number.isFinite(Date.parse(clip.published)) || seen.has(clip.id) || episodes.has(clip.episode)) return
    seen.add(clip.id)
    episodes.add(clip.episode)
    const local = curated.get(clip.id)
    clips.push(local?.episode === clip.episode ? local : clip)
  }
  return clips
}

export function installHighlights(root, stopInlineLive, translate = s => s, language = () => 'en') {
  const section = root.querySelector('#highlights')
  const rail = section.querySelector('#clipRail')
  const nav = section.querySelector('.clipNav')
  const [back, forward] = nav.querySelectorAll('button')
  const dialog = root.querySelector('#highlightPlayer')
  const title = dialog.querySelector('#clipTitle')
  const player = dialog.querySelector('#clipFrame')
  const link = dialog.querySelector('a')
  const [previous, next] = dialog.querySelectorAll('.clipNav button')

  let clips = highlights
  let pending
  // Read once on arrival, then follow the UTC sync windows. Allow the job
  // and the one-minute CDN cache to settle before reading the next list.
  const syncPeriod = 6 * 60 * 60 * 1000
  const cacheDelay = 2 * 60 * 1000
  let lastWindow
  let inFlight = false
  let cards = clips.map(makeCard)
  function makeCard({ id, episode, published, duration, title }, index) {
    const card = root.createElement('button')
    card.type = 'button'
    card.className = 'clipCard'
    card.dataset.episode = episode
    card.setAttribute('aria-haspopup', 'dialog')
    card.setAttribute('aria-controls', dialog.id)
    const local = curated.get(id)?.episode === episode
    const poster = local ? '/assets/highlights/ep-' + episode + '.webp' : '/api/highlights?cover=' + id
    if (!local) card.classList.add('autoClip')
    card.innerHTML = `
      <img src="${poster}" width="480" height="854"
           decoding="async" loading="lazy" fetchpriority="low" alt="">
      <b class="clipEpisode" translate="no">EP ${String(episode).padStart(2, '0')}</b>
      <span class="clipMeta" translate="no">
        <span class="clipPlay" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M6 3.8a1 1 0 0 1 1.5-.87l14 8.2a1 1 0 0 1 0 1.74l-14 8.2A1 1 0 0 1 6 20.2z"/></svg></span>
        <span>${duration}</span>
      </span>
      <strong></strong>
      <small class="clipDate"><span>Published</span> <time datetime="${published}">${published}</time></small>`
    card.querySelector('strong').textContent = local ? translate(title) : title
    if (!local) card.querySelector('img').onerror = event => { event.target.hidden = true }
    card.onclick = () => {
      stopInlineLive()
      play(index)
      dialog.showModal()
    }
    rail.append(card)
    return card
  }

  function localize() {
    const date = new Intl.DateTimeFormat(language(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC', calendar: 'gregory' })
    cards.forEach((card, i) => {
      const clip = clips[i]
      if (curated.has(clip.id)) card.querySelector('strong').textContent = translate(clip.title)
      card.querySelector('.clipDate span').textContent = translate('Published')
      card.querySelector('time').textContent = date.format(new Date(clip.published))
    })
  }

  function apply(next) {
    // Never replace the active video or shuffle controls under a viewer.
    if (dialog.open || rail.contains(root.activeElement)) {
      pending = next
      return
    }
    const offset = rail.scrollLeft
    const anchor = offset > 1 ? cards.findIndex(c => c.offsetLeft >= cards[0].offsetLeft + offset - 2) : -1
    const prior = clips
    clips = next
    rail.replaceChildren()
    cards = clips.map(makeCard)
    section.hidden = cards.length === 0
    localize()
    if (anchor >= 0) {
      const index = clips.findIndex(c => c.id === prior[anchor]?.id)
      rail.scrollLeft = index >= 0 ? cards[index].offsetLeft - cards[0].offsetLeft : offset
    } else rail.scrollLeft = 0
    updateNav()
  }
  function flush() {
    if (!pending || dialog.open || rail.contains(root.activeElement)) return
    const next = pending
    pending = null
    apply(next)
  }
  async function refresh() {
    if (root.hidden || inFlight) return
    const currentWindow = Math.floor((Date.now() - cacheDelay) / syncPeriod)
    if (currentWindow === lastWindow) return
    lastWindow = currentWindow
    inFlight = true
    try {
      const response = await fetch('/api/highlights', { signal: AbortSignal.timeout(5500) })
      if (!response.ok || response.status === 204) return
      const next = checkedList(await response.json())
      if (!next) return
      pending = null
      if (JSON.stringify(next) !== JSON.stringify(clips)) apply(next)
    } catch { /* Keep the latest verified rail on a timeout or invalid reply. */ }
    finally { inFlight = false }
  }
  rail.addEventListener('focusout', () => queueMicrotask(flush))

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
    const clip = clips[index]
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
    if (!clips.length || event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'ArrowLeft') previous.click()
    if (event.key === 'ArrowRight') next.click()
  })
  dialog.addEventListener('close', () => {
    if (!dialog.open) player.replaceChildren()
    flush()
  })
  return { refresh, localize }
}
