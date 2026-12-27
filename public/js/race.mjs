import { cash, escapeHtml, teams } from './core.mjs'
import { columns, historyWindow, hour, sample, slot } from './race-data.mjs?v=2.20.0'
import { t } from './language.mjs?v=2.20.0'

const clock = ms => new Date(ms).toISOString().slice(11, 16)
const day = 24 * hour

// Dates on the horizontal axis, never array indices. Break the line if an
// observation is missing. Today's live reading is the last point in every line.
export function plotMarkup(points, rows) {
  const end = points.at(-1)[0]
  const values = points.flatMap(p => p.slice(1))
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values)
  const target = Math.max(1, (hi - lo) / 4)
  const power = 10 ** Math.floor(Math.log10(target))
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= target)
  const bottom = Math.floor(lo / step) * step
  const top = hi === lo ? step : Math.ceil(hi / step) * step
  const y = v => (100 * (top - v) / (top - bottom)).toFixed(2)
  const x = ms => (100 - 100 * (end - ms) / day).toFixed(3)
  const format = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
  let grid = '', labels = '', lines = '', legend = ''
  for (let v = bottom; v <= top; v += step) {
    grid += `<path class="${v === 0 ? 'zero' : 'grid'}" d="M0 ${y(v)}H100"/>`
    labels += `<span class="raceTick" style="top:${y(v)}%">${format.format(v / 100)}</span>`
  }
  for (const i of [0, 25, 50, 75, 100]) {
    grid += `<path class="grid" d="M${i} 0V100"/>`
    labels += `<span class="raceTime" style="left:${i}%">${clock(end - (100 - i) * day / 100)}</span>`
  }
  for (const [index, { id }] of rows.entries()) {
    const col = columns.indexOf(id) + 1
    const color = teams[id].color
    // A short dash lets both colours through when two P&L traces overlap.
    const near = rows.slice(0, index).some(other => {
      const j = columns.indexOf(other.id) + 1
      return points.filter(p => Math.abs(p[j] - p[col]) < (top - bottom) * .015).length >= points.length / 3
    })
    const style = near ? ' dashed' : ''
    const path = points.map((point, i) => {
      const stamp = point[0]
      const gap = !i || slot(stamp) - slot(points[i-1][0]) > 1
      // A zero-length segment with round caps keeps isolated samples visible.
      return (gap ? 'M' : 'L') + x(stamp) + ' ' + y(point[col]) + (gap ? 'h0' : '')
    }).join('')
    lines += `<path class="raceLine${style}" stroke="${color}" d="${path}"/>`
    legend += `<span class="${style.trim()}" style="--ink:${color}">${id}</span>`
  }
  const title = escapeHtml(t('Net P&L · Last 24 hours'))
  const summary = rows.map(r => r.id + ' ' + cash(r.net)).join(', ')
  return `<div class="plotHeading"><strong>${title}</strong><small>USD · UTC</small></div>
    <div class="plotArea" role="img" aria-label="${title} · ${summary}">
      ${labels}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${grid}${lines}</svg>
    </div><div class="raceLegend">${legend}</div>`
}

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
  const plot = $('#racePlot'), leader = $('#raceLeader'), gap = $('.raceGap')
  $('#raceFallback').hidden = !!data
  if (!data) {
    gap.hidden = plot.hidden = true
    leader.replaceChildren()
    plot.replaceChildren()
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
  plot.hidden = points.length < 2
  plot.innerHTML = plot.hidden ? '' : plotMarkup(points, data.rows)
  return points
}
