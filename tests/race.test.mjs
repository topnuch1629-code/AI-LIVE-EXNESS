import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { historyWindow, hour, lastObserved, missingTotals, sample } from '../public/js/race-data.mjs'
import { equityLayout, plotMarkup } from '../public/js/equity-plot.mjs'
import { equityPoint } from '../public/js/equity-history.mjs'
import { tapeText } from '../public/js/race.mjs'
import { cachedHistory, recordHour } from '../netlify/lib/race.mjs'
import { config } from '../netlify/functions/race-hourly.mjs'

const now = Date.parse('2026-11-15T12:05:00Z')
const data = (stamp = now) => ({
  stamp, rows: ['Claude','OpenAI','Grok','Gemini'].map((id, i) => ({
    id, rank: i + 1, gross: 2 - i, cost: .47, net: 1.53 - i,
    equity: 10002 - i, wins: 1, losses: 2, action: 'WAIT', rationale: 'excluded',
  })),
})
const point = [now, -147, 153, -47, 53]

test('One observation stores only four public net amounts and UTC, regardless of order', () => {
  assert.deepEqual(sample(data()), point)
  const reverse = data()
  reverse.rows.reverse()
  assert.deepEqual(sample(reverse), point)
  assert.deepEqual(lastObserved([point], now).rows.map(r => [r.rank, r.id, r.net]),
    data().rows.map(r => [r.rank, r.id, r.net]))
})

test('The rolling history drops expired or future samples and rejects malformed columns', () => {
  const before = sample(data(now - 24 * hour))
  assert.deepEqual(historyWindow([before, point], now), [before])
  assert.deepEqual(historyWindow([before, point], now + 1), [point])
  assert.equal(lastObserved([point], now + 25 * hour), null)
  for (const bad of [null, {}, [point,point], [point,before], [[now, 1, 2, 3]],
    [[now,0,1,2,3,'extra']], [point.map(x => String(x))], [[now, 1, 2, NaN, 4]],
    [Array(5).fill(1e12)], Array(26).fill(point)]) {
    assert.deepEqual(historyWindow(bad, now + 1), [])
  }
})

test('A simultaneous reset to starting capital with accumulated fees cannot replace the last rank', async () => {
  const empty = data()
  empty.rows.forEach(r => Object.assign(r, { equity:10000, wins:0, losses:0, gross:0, net:-r.cost }))
  assert.ok(missingTotals(empty))
  assert.equal(await recordHour(empty, {}, now), false)
  assert.equal(await recordHour(data(now - 120000), {}, now), false)
  assert.equal(await recordHour({ ...data(), rows:data().rows.slice(0,3) }, {}, now), false)
  assert.ok(!missingTotals(data()))
  assert.deepEqual(Object.keys(lastObserved([point], now).rows[0]).sort(), ['id','net','rank'])
})

test('Scheduled writes are once an hour, conditional, bounded and monotonic', async () => {
  assert.equal(config.schedule, '7 * * * *')
  let stored, writes = 0
  const store = {
    getWithMetadata: async () => stored,
    async setJSON(key, next, condition) {
      assert.equal(key, 'hourly')
      assert.deepEqual(condition, stored ? {onlyIfMatch:stored.etag} : {onlyIfNew:true})
      stored = { data:next, etag:String(++writes) }
      return { modified:true }
    },
  }
  for (let i = 0; i < 30; i++) {
    const ts = now + hour * i
    assert.equal(await recordHour(data(ts), store, ts), true)
    assert.equal(await recordHour(data(ts+60000), store, ts+60000), false)
    assert.equal(await recordHour(data(now), store, now), false)
  }
  assert.equal(writes, 30)
  assert.equal(stored.data.length, 25)
  assert.deepEqual(stored.data[0], sample(data(now + hour * 5)))
  assert.deepEqual(stored.data.at(-1), sample(data(now + hour * 29)))
})

test('One warm history read serves repeated views and faults cannot prevent fresh scores', async () => {
  let count = 0
  const read = cachedHistory(async () => {
    if (++count === 1) return [point]
    throw Error('offline')
  })
  assert.deepEqual(await read(now), [point])
  assert.deepEqual(await read(now+90000), [point])
  assert.equal(count, 1)
  assert.deepEqual(await read(now+360000), [point])
  assert.equal(count, 2)
  assert.deepEqual(await read(now+25*hour), [])
  assert.deepEqual(await cachedHistory(() => {throw Error()})(), [])
})

test('Four paths use actual time, missing hours break lines and overlapping traces stay visible', () => {
  const points = [-4,-3,-1,0].map(i => equityPoint(data(now + i * hour)))
  const layout = equityLayout(points)
  const markup = plotMarkup(layout, 'home')
  assert.equal(markup.match(/class="raceLine/g).length, 4)
  for (const { stroke, area } of layout.paths) {
    assert.equal(stroke.match(/M/g).length, 2)
    assert.equal(area.match(/Z/g).length, 2)
  }
  assert.match(markup, /L100\.0000 /)
  for (const value of [0, 1, -1]) {
    const single = plotMarkup(equityLayout([[now, ...Array(4).fill(1000000+value)]]), 'home')
    assert.doesNotMatch(single,/NaN|Infinity/)
    assert.match(single,/raceLine dashed/)
  }
})

test('Tapes loop exactly and use only actual amounts, ranks, clocks and known actions', () => {
  const row = {...data().rows[0], action:'<unknown>'}
  const tape = tapeText(row,[point])
  const lines = tape.split('\n')
  assert.deepEqual(lines.slice(0, lines.length/2),lines.slice(lines.length/2))
  assert.match(tape,/12:05 UTC  net = 1.53/)
  assert.doesNotMatch(tape,/unknown|excluded/)
  assert.doesNotMatch(tapeText(lastObserved([point],now).rows[0],[point]),/action|api.cost|undefined/)
})

test('The race is on the landing page and the tapes have no timers, network calls or player controls', () => {
  const source = readFileSync('public/js/race.mjs','utf8')
  const home = readFileSync('public/index.html','utf8')
  const css = readFileSync('public/arena.css','utf8')
  assert.match(home, /id="masterProof"[^]*id="standings"[^]*id="racePlot"[^]*id="teams"/)
  assert.doesNotMatch(home.split('id="standings"')[1].split('</section>')[0], /button|[Pp]ause/)
  assert.doesNotMatch(source,/requestAnimationFrame|setInterval|setTimeout|fetch\(/)
  assert.match(source, /IntersectionObserver/)
  assert.match(source, /!document.hidden/)
  assert.match(css, /prefers-reduced-motion:no-preference[^]*raceScroll[^}]*infinite/)
})
