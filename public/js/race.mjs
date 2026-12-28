import { cash } from './core.mjs'
import { columns, historyWindow, sample } from './race-data.mjs?v=2.21.0'
import { t } from './language.mjs?v=2.22.0'

const clock = ms => new Date(ms).toISOString().slice(11, 16)

// The tape is decorative. Only use projected public numbers, allowlisted
// actions and actual observation times, never raw prompts, text or trade IDs.
export function tapeText(row, points) {
  const col = columns.indexOf(row.id) + 1
  const action = /^(HOLD|BUY|SELL|WAIT|CLOSE|MODIFY|REDUCE|FLAT)$/.test(row.action) ? row.action : '—'
  const lines = points.slice(-5).flatMap(p => [
    '> ' + clock(p[0]) + ' UTC  net = ' + (p[col] / 100).toFixed(2),
    '  rank(net) → ' + (1 + p.slice(1).filter(n => n > p[col]).length) + ' / 4',
  ])
  if (Number.isFinite(row.gross) && Number.isFinite(row.cost)) {
    lines.push('> gross.usd(' + row.gross.toFixed(2) + ')', '  api.cost = ' + row.cost.toFixed(4),
      '  net = gross - api.cost', '> ' + row.id + '.action(' + action + ')')
  } else {
    lines.push('> sort(net, DESC)', '  team = ' + row.id, '  net.usd = ' + row.net.toFixed(2))
  }
  return lines.concat(lines).join('\n')
}

export function watchTapes(list) {
  let inView = true
  const sync = () => list.classList.toggle('rolling', inView && !document.hidden)
  document.addEventListener('visibilitychange', sync)
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      sync()
    }).observe(list)
  } else sync()
}

export function renderRace(data) {
  const $ = selector => document.querySelector(selector)
  const leader = $('#raceLeader'), gap = $('.raceGap')
  $('#raceFallback').hidden = !!data
  if (!data) {
    gap.hidden = true
    leader.replaceChildren()
    return
  }
  const [first, second] = data.rows
  const diff = Math.round(first.net * 100) - Math.round(second.net * 100)
  gap.hidden = !diff
  gap.querySelector('b').textContent = cash(diff / 100, false)
  if (diff) {
    const title = t('{first} leads {second}').replace('{first}', first.id).replace('{second}', second.id)
    const highlight = document.createElement('em')
    highlight.textContent = title.slice(first.id.length)
    leader.replaceChildren(first.id, highlight)
  } else leader.textContent = t('Tied for first')

  const points = historyWindow(data.hourly, data.stamp)
  points.push(sample(data))
  return points
}
