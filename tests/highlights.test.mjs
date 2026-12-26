import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { highlights, installHighlights } from '../public/js/highlights.mjs'
import { languages } from '../public/js/locale-config.mjs'

test('English editions use unique video IDs, local posters and translated headlines', async () => {
  const approved = new Map([
    [14, 'xly6wFFbl_U'], [13, 'w_ZFeL45iPA'], [12, 'k4zU0Gn-kgU'],
    [11, 'lduHpJJHLm4'], [10, 'VHuK7IUGv_c'], [9, 'UsvDD8Lt_dk'],
    [8, 'S7z5g7rlxHw'], [7, 'zzSmEsT8TtE'],
  ])
  assert.deepEqual(highlights.map(clip => [clip.episode, clip.id]), [...approved])
  assert.equal(new Set(highlights.map(clip => clip.id)).size, highlights.length)
  for (const clip of highlights) {
    assert.match(clip.duration, /^\d:[0-5]\d$/)
    assert.ok(statSync('public/assets/highlights/ep-' + clip.episode + '.webp').size < 75000)
  }
  for (const code of Object.keys(languages).filter(code => code !== 'en')) {
    const dict = (await import('../public/js/locales/' + code + '.mjs')).default
    for (const { title } of highlights) assert.ok(dict[title], code + ' ' + title)
  }
  const page = readFileSync('public/index.html', 'utf8')
  assert.match(page, /id="standings"[\s\S]+id="highlights"[\s\S]+id="systems"/)
  assert.match(page, /<dialog id="highlightPlayer"[\s\S]+aria-label="Close player" data-close/)
})

test('No player until activation, one clip at a time, matching fallback, media released on close', () => {
  const nodes = new Map()
  const cards = []
  let stopped = 0
  let frames = 0
  function get(key) {
    if (!nodes.has(key)) nodes.set(key, {
      querySelector: sel => get(sel === 'strong' ? key + 'Title' : sel),
      querySelectorAll: sel => [get(sel + 'Prev'), get(sel + 'Next')],
      addEventListener(type, handler) { this[type] = handler },
      setAttribute(name, value) { this[name] = value },
      replaceChildren(...children) { this.children = children },
      showModal() { this.open = true },
      append(child) { cards.push(child) },
      click() { this.onclick() },
      dataset: {},
    })
    return nodes.get(key)
  }
  const root = {
    querySelector: get,
    defaultView: { addEventListener() {} },
    createElement(tag) {
      if (tag === 'iframe') return { count: ++frames }
      return get('card' + cards.length)
    },
  }
  const dialog = get('#highlightPlayer')
  const host = get('#clipFrame')
  const verify = i => {
    const { id, title, episode } = highlights[i]
    assert.equal(host.children.length, 1)
    assert.equal(host.children[0].title, 'EP ' + episode + ' · ' + title)
    assert.equal(get('#clipTitle').textContent, host.children[0].title)
    assert.equal(new URL(host.children[0].src).pathname, '/embed/' + id)
    assert.equal(new URL(host.children[0].src).origin, 'https://www.youtube.com')
    assert.equal(get('a').href, 'https://www.youtube.com/shorts/' + id)
  }
  const rail = get('#clipRail')
  Object.assign(rail, { scrollWidth: 900, clientWidth: 360, scrollLeft: 0 })
  installHighlights(root, () => { stopped++ })
  assert.equal(frames, 0)
  assert.equal(cards.length, highlights.length)
  assert.equal(get('.clipNav').hidden, false)
  assert.equal(get('buttonPrev').disabled, true)
  assert.equal(get('buttonNext').disabled, false)
  rail.scrollLeft = 540
  rail.scroll()
  assert.equal(get('buttonPrev').disabled, false)
  assert.equal(get('buttonNext').disabled, true)
  rail.clientWidth = rail.scrollWidth
  rail.scroll()
  assert.equal(get('.clipNav').hidden, true)
  for (const [i, card] of cards.entries()) {
    assert.match(card.innerHTML, /loading="lazy"/)
    assert.doesNotMatch(card.innerHTML, /https?:|iframe/)
    card.click()
    assert.ok(dialog.open)
    assert.equal(stopped, i + 1)
    verify(i)
    dialog.keydown({ key: 'ArrowRight' })
    verify((i + 1) % highlights.length)
    dialog.keydown({ key: 'ArrowLeft' })
    verify(i)
    dialog.open = false
    dialog.close()
    assert.equal(host.children.length, 0)
  }
})

test('visible tabs read the cache once per six-hour sync window, after the CDN delay', async t => {
  const node = {
    querySelector: () => node, querySelectorAll: () => [{}, {}], dataset: {},
    append() {}, setAttribute() {}, addEventListener() {},
  }
  const root = { querySelector: () => node, defaultView: node, createElement: () => node }
  const { refresh } = installHighlights(root, () => {})
  const midnight = Date.parse('2026-12-29T00:00:00Z')
  let minutes = 45
  t.mock.method(Date, 'now', () => midnight + minutes * 60000)
  const reads = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  await refresh()
  assert.equal(reads.mock.calls[0].arguments[0], '/api/highlights')
  for (minutes = 55; minutes < 362; minutes++) await refresh()
  assert.equal(reads.mock.callCount(), 1)
  await refresh()
  assert.equal(reads.mock.callCount(), 2)
  root.hidden = true
  minutes = 12 * 60 + 2
  await refresh()
  assert.equal(reads.mock.callCount(), 2)
  root.hidden = false
  await refresh()
  await refresh()
  assert.equal(reads.mock.callCount(), 3)
})
