import test from 'node:test'
import assert from 'node:assert/strict'
import { arenaSnapshot } from '../public/js/core.mjs'
import { createTrial, readSnapshot, trialResult } from '../public/js/trial.mjs'

const now = Date.now()
function contest() {
  return arenaSnapshot({
    updated_at_utc: new Date(now).toISOString(),
    bots: ['Claude','OpenAI','Gemini','Grok'].map((id, i) => ({
      id, balance: 10000, floating: [125.50, -123.50, 1, 0][i], apiTotal: 1,
    })),
  })
}

test('Virtual $100 uses the selected demo net after API costs, including flat and negative outcomes', () => {
  const scores = contest()
  for (const [id, pnl, balance] of [
    ['Claude', 1.25, 101.25], ['OpenAI', -1.25, 98.75], ['Gemini', 0, 100], ['Grok', -0.01, 99.99],
  ]) {
    const result = trialResult(scores, id, now)
    assert.equal(result.pnl, pnl)
    assert.equal(result.balance, balance)
  }
  assert.equal(trialResult(scores, 'OpenAI', now).id, scores.rows[3].id)
})

test('Stale, future, missing, malformed or duplicate results cannot generate a trial value', () => {
  const s = contest()
  for (const input of [
    null, {}, { ...s, stamp: now - 120000 }, { ...s, stamp: now + 20001 },
    { ...s, rows: s.rows.slice(0,3) }, { ...s, rows: s.rows.map(() => s.rows[0]) },
    ...[null, undefined, '9', Infinity, NaN, 1e50].map(net => ({
      ...s, rows: s.rows.map((r,i) => i === 1 ? { ...r, net } : r),
    })),
  ]) assert.equal(trialResult(input, 'Claude', now), null)
  assert.equal(trialResult(s, 'constructor', now), null)
})

test('Only valid team, result and time can return from optional browser storage', () => {
  const entry = { id: 'Grok', net: -20, stamp: now - 600000 }
  assert.deepEqual(readSnapshot(JSON.stringify({ ...entry, extra: 'ignored' }), now), entry)
  for (const invalid of ['{', '[]', null, ...[{ stamp: now+30000 },{ net: '0' },{ id: 'toString' }].map(v =>
    JSON.stringify({ ...entry, ...v }))]) assert.equal(readSnapshot(invalid, now), null)
})

test('Selecting a team never writes. Member can save, compare, clear, and sign out without residual figures', t => {
  const elements = new Map()
  const element = () => ({ children: [], dataset: {}, setAttribute() {}, append(child) { this.children.push(child) } })
  const get = id => {
    if (!elements.has(id)) elements.set(id, element())
    return elements.get(id)
  }
  const saved = new Map()
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value: {
    getItem: k => saved.get(k), setItem: (k,v) => saved.set(k,v), removeItem: k => saved.delete(k),
  } })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else delete globalThis.localStorage
  })
  const root = { querySelector: get, createElement: element }
  const { render: paint, rememberPick } = createTrial(root)
  t.after(() => paint(null, null))
  const s = contest()
  const member = { authenticated: true, member: { id: 'private' } }
  paint(s, null)
  get('#trialPicks').children[1].onclick()
  assert.equal(get('#trialPnl').textContent, '-$1.25')
  get('#trialSave').onclick()
  assert.equal(saved.size, 0)
  rememberPick()
  const pending = JSON.parse([...saved.values()][0])
  assert.deepEqual(Object.keys(pending), ['id', 'until'])
  const second = new Map()
  const querySelector = id => {
    if (!second.has(id)) second.set(id, element())
    return second.get(id)
  }
  const newTab = createTrial({ querySelector, createElement: element })
  newTab.render(s, member)
  assert.equal(querySelector('#trialTeam').textContent, 'OpenAI')
  newTab.render(null, null)
  paint(s, member)
  assert.equal(saved.size, 0)
  get('#trialSave').onclick()
  assert.deepEqual(JSON.parse([...saved.values()][0]), {id:'OpenAI',net:-124.5,stamp:now})
  get('#trialPicks').children[2].onclick()
  assert.match(get('#trialSelection').textContent, /Gemini/)
  assert.match(get('#trialSaved').textContent, /OpenAI/)
  paint(null, member)
  assert.equal(get('#trialSave').disabled, true)
  assert.equal(get('#trialPnl').textContent, '')
  get('#trialSave').onclick()
  assert.equal(saved.size, 1)
  paint(s, null)
  assert.equal(get('#trialSaved').textContent, '')
  assert.equal(get('#myTrial').hidden, true)
  paint(s, member)
  assert.equal(get('#trialTeam').textContent, 'OpenAI')
  get('#trialClear').onclick()
  assert.equal(saved.size, 0)
  globalThis.localStorage.setItem = () => { throw Error() }
  get('#trialSave').onclick()
  assert.match(get('#trialSaved').textContent, /storage is unavailable/)
})
