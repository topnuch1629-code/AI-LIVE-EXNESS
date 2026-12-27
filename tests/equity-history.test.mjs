import test from 'node:test'
import assert from 'node:assert/strict'
import { arenaSnapshot } from '../public/js/core.mjs'
import { hour, columns } from '../public/js/race-data.mjs'
import { validEquity, equityPoint, withLatest } from '../public/js/equity-history.mjs'
import { equityLayout, nearest, plotMarkup, simplify } from '../public/js/equity-plot.mjs'
import { equityKey, appendEquity } from '../netlify/lib/equity-history.mjs'
import { readEquity } from '../netlify/functions/race-equity.mjs'

const now = Date.parse('2026-12-20T12:07:00Z')
const history = Array.from({ length: 120 }, (_, i) =>
  [now - (120 - i) * hour, 1000000 + i, 1000000 - i, 1000000, 1000000])
const live = () => arenaSnapshot({ updated_at_utc: new Date(now).toISOString(),
  bots: columns.map((id, i) => ({ id, balance:10000 + i, floating: i - 0.25,
    apiTotal: 1.26, wins: 2, losses: 1, history: [10000, 9999] })) })

test('Actual account equity includes floating P&L, independently of rank, API costs and chart fallbacks', () => {
  const scores = live()
  assert.equal(scores.rows[0].id, 'OpenAI')
  assert.deepEqual(equityPoint(scores), [now, 999975, 1000175, 1000375, 1000575])
  scores.rows[0].equity = null
  assert.equal(equityPoint(scores), null)
  assert.equal(withLatest(history, scores), history)
})

test('The full archive and the latest same-hour reading stay distinct, without duplicate or reversed time', () => {
  const points = withLatest(history, live())
  assert.equal(points.length, 121)
  assert.equal(points[0], history[0])
  assert.equal(withLatest(points, live()), points)
  const later = { ...live(), stamp: now + 30000 }
  assert.equal(withLatest(points, later).length, 122)
  assert.equal(validEquity(withLatest(points, later), later.stamp), false)
  assert.equal(validEquity(points, now), true)
  assert.equal(validEquity(points, now - 1), false)
  for (const bad of [null, [], history.toReversed(), [[now,1,2,3]], [[now,1,2,3,4,'extra']],
    [[now,1,2,3,Infinity]], [[now,1,2,3,'4']], [[now,1,2,3,0.5]], [[now,1,2,3,1e11]]]) {
    assert.equal(validEquity(bad, now), false)
  }
})

test('The scheduled write retains every prior day and checks the separate key and etag', async () => {
  const store = {
    getWithMetadata: async key => {
      assert.equal(key, 'equity-hourly-v1')
      return { data:history, etag:'previous' }
    },
    setJSON: async (key, rows, condition) => {
      assert.equal(key, equityKey)
      assert.deepEqual(condition, { onlyIfMatch:'previous' })
      assert.deepEqual(rows, [...history, equityPoint(live())])
      return { modified:true }
    },
  }
  assert.equal(await appendEquity(live(), store, now), true)
  assert.equal(await appendEquity(live(), store, now + hour), false)
  const reset = live()
  reset.rows.forEach(r => Object.assign(r, { equity:10000, gross:0, wins:0, losses:0, net:-r.cost }))
  assert.equal(await appendEquity(reset, store, now), false)
  store.getWithMetadata = async () => ({ data:withLatest(history, live()), etag:'new' })
  assert.equal(await appendEquity(live(), store, now), false)
  for (const old of [null, { data:history }, { data:[], etag:'bad' }]) {
    store.getWithMetadata = async () => old
    await assert.rejects(appendEquity(live(), store, now), /archive unavailable/)
  }
})

test('The public endpoint only serves validated aggregate data and allows a shared short cache', async () => {
  const store = { get:async key => key === equityKey ? history : null }
  const response = await readEquity({ method:'GET' }, store, now)
  assert.deepEqual(await response.json(), { points:history })
  assert.match(response.headers.get('Netlify-CDN-Cache-Control'), /s-maxage=300/)
  assert.equal((await readEquity({ method:'POST' }, {}, now)).status, 405)
  await assert.rejects(readEquity({ method:'GET' }, { get:async () => [[now,1,2,3,4,'private']] }, now))
})

test('Chart scale and cursor use time, selected team values and the entire period', () => {
  const points = [history[0], history[1], history[119]]
  const layout = equityLayout(points)
  assert.equal(layout.x(points[1][0]), '0.8403')
  assert.ok(layout.ticks.includes(1000000))
  assert.equal(nearest(points, now - 10 * hour), 2)
  assert.equal(nearest(points, now - 100 * hour), 1)
  assert.equal(nearest(points, 0), 0)
  const single = equityLayout(history, 'Claude')
  assert.equal(single.paths.length, 1)
  assert.equal(single.paths[0].col, 2)
  const svg = plotMarkup(single, 'detail')
  assert.match(svg, /Equity since the start/)
  assert.match(svg, /url\(#detailClaude\)/)
  assert.doesNotMatch(svg, /Gemini|24 hours|NaN/)
})

test('A long series keeps both spikes, first and final values within the SVG budget', () => {
  const records = Array.from({ length:10500 }, (_, i) => [i, 1000000])
  records[44][1] += 1000
  records[43][1] -= 1000
  const reduced = simplify(records, 1)
  assert.ok(reduced.length <= 960)
  assert.deepEqual(reduced.slice(0, 3), [records[0], records[43], records[44]])
  assert.equal(reduced.at(-1), records.at(-1))
  assert.ok(reduced.every((p, i) => !i || p[0] > reduced[i-1][0]))
})
