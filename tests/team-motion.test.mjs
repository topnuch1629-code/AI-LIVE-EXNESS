import test from 'node:test'
import assert from 'node:assert/strict'
import { createCycle } from '../public/js/team-motion.mjs'

const ids = ['Gemini', 'Claude', 'OpenAI', 'Grok']

test('each round changes one logo at a time and covers all four teams without losing a style', () => {
  let seed = 123
  const seeded = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (const random of [seeded, () => 0, () => 1 - Number.EPSILON]) {
    const { current, advance } = createCycle(ids, random)
    const styles = new Set(['coin', 'orbit', 'radar'])
    assert.deepEqual(new Set(current.values()), styles)
    let last
    for (let i = 0; i < 250; i++) {
      const round = new Set()
      for (let j = 0; j < ids.length; j++) {
        const before = new Map(current)
        const id = advance()
        assert.notEqual(id, last)
        assert.deepEqual(ids.filter(team => before.get(team) !== current.get(team)), [id])
        assert.deepEqual(new Set(current.values()), styles)
        round.add(id)
        last = id
      }
      assert.deepEqual(round, new Set(ids))
    }
  }
})
