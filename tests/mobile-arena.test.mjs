import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readyScores, yesterdayRanks } from '../public/js/standings.mjs'
import { destination } from '../public/js/destination.mjs'
import { highlights } from '../public/js/highlights.mjs'
import { capitalSimulations } from '../public/js/master-results.mjs'
import { readCapitalPair, selectScale } from '../public/js/capital-pair.mjs'

const page = name => readFileSync('public/' + name + '.html','utf8')
const day = 86400000
const now = Date.parse('2026-12-25T00:01:00Z')
const snapshot = (stamp, ids = ['Claude','Grok','Gemini','OpenAI']) => ({
  stamp, rows: ids.map((id, i) => ({ id, rank: i + 1, gross: 4 - i, cost: 2, net: 2 - i })),
})

test('Display all four teams including losses only for a complete, current, ordered feed', () => {
  assert.ok(readyScores(snapshot(now), now))
  for (const stamp of [NaN, now + 20001, now - 120000]) assert.ok(!readyScores(snapshot(stamp), now))
  for (const patch of [{ id:'Grok' }, { id:'constructor' }, { rank:3 }, { net:NaN }, { net:-1 }]) {
    const data = snapshot(now)
    Object.assign(data.rows[0], patch)
    assert.ok(!readyScores(data, now))
  }
  assert.ok(!readyScores(snapshot(now, ['Claude','Grok']), now))
})

test('Yesterday means the last observed ranks from the previous UTC day, never an invented baseline', () => {
  let raw
  const browser = { localStorage: { getItem: () => raw, setItem: (_,value) => { raw = value } } }
  const previous = now - 70000
  assert.equal(yesterdayRanks(snapshot(previous - 1000), browser, previous), null)
  assert.equal(yesterdayRanks(snapshot(previous, ['Grok','Claude','Gemini','OpenAI']), browser, previous), null)
  assert.equal(yesterdayRanks(snapshot(previous), browser, now), null)
  const ranks = { Grok:1, Claude:2, Gemini:3, OpenAI:4 }
  assert.deepEqual(yesterdayRanks(snapshot(now), browser, now), ranks)
  assert.deepEqual(yesterdayRanks(snapshot(now + 10000), browser, now + 10000), ranks)
  assert.doesNotMatch(raw, /net|cost|gross/)
  assert.equal(yesterdayRanks(snapshot(now + 2*day), browser, now + 2*day), null)
  raw = '{'
  assert.equal(yesterdayRanks(snapshot(now), browser, now), null)
  assert.equal(yesterdayRanks(snapshot(now), {}, now), null)
})

test('Capital comparison starts at 100× and 1,000× and rejects malformed or duplicate choices', () => {
  const section = page('index').split('id="capitalSimulator"')[1].split('</section>')[0]
  const pressed = [...section.matchAll(/data-capital="(\d+)" aria-pressed="true"/g)].map(m => Number(m[1]))
  assert.deepEqual(pressed, [100, 1000])
  for (const saved of [undefined, null, '10', 'oops', '{}', '[1]', '[1,1]', '[1,2]', '["10",100]', '[1,10,100]']) {
    assert.deepEqual(readCapitalPair(saved), pressed)
  }
  assert.deepEqual(readCapitalPair('[1000,1]'), [1000, 1])
  assert.deepEqual(selectScale(pressed, 0), pressed)
  assert.deepEqual(selectScale(pressed, 1000), pressed)
})

test('Two distinct taps select any pair and scale dollars while keeping the actual basis and rates', () => {
  const result = { equity: 120.37, amount: -0.19, pct: -0.16, cumulative:{ amount:1.17, pct:0.98 } }
  const scales = [1, 10, 100, 1000]
  let pair = readCapitalPair(null)
  for (const first of scales) for (const second of scales) {
    if (first === second) continue
    pair = selectScale(selectScale(pair, first), second)
    assert.deepEqual(pair, [first, second])
    const { tiers, actualEquity, pct } = capitalSimulations(result, pair)
    assert.equal(tiers.length, 2)
    assert.equal(actualEquity, 120.37)
    assert.equal(pct, -0.16)
    for (const tier of tiers) {
      assert.equal(tier.equity, 12037 * tier.scale / 100)
      assert.equal(tier.cumulative.pct, 0.98)
      assert.equal(tier.amount, -19 * tier.scale / 100)
      assert.equal(tier.cumulative.amount, 117 * tier.scale / 100)
    }
  }
})

test('Member destinations are panel choices only', () => {
  for (const v of ['ea','trial','vps']) assert.equal(destination(v), v)
  for (const v of [undefined, ['ea'], 'https://example.invalid', '#vps-list', '__proto__', 'erase']) assert.equal(destination(v), '')
})

test('Competition, past rounds, real account and practice remain distinct across the public pages', () => {
  assert.match(page('index'), /quickLinks[^]*id="standings"[^]*id="masterProof"[^]*id="highlights"[^]*id="capitalSimulator"[^]*id="demoOpen"[^]*id="arena-ea"[^]*id="ea-guide"[^]*id="exness-copy"/)
  assert.equal((page('index').match(/type="image\/avif"/g) || []).length, 2)
  for (const clip of highlights) {
    assert.equal(clip.published, clip.episode >= 12 ? '2026-12-26' : clip.episode >= 10 ? '2026-12-25' : '2026-12-24')
  }
  for (const prefix of ['','th/']) {
    const replay = page(prefix + 'replay')
    const guide = page(prefix + 'guide')
    const method = page(prefix + 'methodology')
    assert.doesNotMatch(replay + guide + method, /AI Arena Trades|<em>Trades|ติดตามทีม AI ทั้ง 4 ทีมฟรี|homepage spotlight only|หน้าแรกจะแสดงเฉพาะทีม/)
    assert.match(replay, /one team for 30 days|1 ทีมฟรี 30 วัน/)
    assert.match(method, /all four teams, including losses|ทั้ง 4 ทีม รวมทีมที่ขาดทุน/)
    assert.match(guide, /<h1>.*(Legacy|รุ่นเดิม).*<\/h1>/)
    assert.match(guide, /#ea-guide/)
  }
})
