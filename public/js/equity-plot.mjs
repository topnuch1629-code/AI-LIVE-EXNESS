import { cash, escapeHtml, teams } from './core.mjs'
import { columns, hour, slot } from './race-data.mjs?v=2.21.0'
import { currentLang, t } from './language.mjs?v=2.22.0'

const base = 1000000 // $10,000 in cents
const money = cents => cash(cents / 100, false)
const day = 24 * hour
const fmtDate = (lang, options) => new Intl.DateTimeFormat(lang, { calendar:'gregory', timeZone:'UTC', ...options })

// Bound SVG complexity as the archive grows. Keep first, last and both
// extremes in time order per bucket. Inspection always uses all observations.
export function simplify(segment, col, cap = 960) {
  if (segment.length <= cap) return segment
  const step = Math.ceil(segment.length / Math.floor(cap / 4))
  const result = []
  for (let i = 0; i < segment.length; i += step) {
    const end = Math.min(segment.length, i + step) - 1
    let high = i, low = i
    for (let j = i + 1; j <= end; j++) {
      if (segment[j][col] > segment[high][col]) high = j
      if (segment[j][col] < segment[low][col]) low = j
    }
    for (const j of [...new Set([i, high, low, end])].sort((a, b) => a - b)) result.push(segment[j])
  }
  return result
}

export function equityLayout(points, selected = '') {
  const first = points[0][0], last = points.at(-1)[0]
  const span = Math.max(last - first, 1)
  const visible = columns.filter(id => !selected || id === selected)
  const groups = []
  let low = base, high = base, prior = -1
  for (const point of points) {
    for (const id of visible) {
      const n = point[columns.indexOf(id) + 1]
      low = Math.min(low, n)
      high = Math.max(high, n)
    }
    if (prior < 0 || slot(point[0]) > prior + 1) groups.push([])
    groups.at(-1).push(point)
    prior = slot(point[0])
  }
  const ideal = Math.max(1, (high - low) / 4)
  const scale = 10 ** Math.floor(Math.log10(ideal))
  const step = [1, 1.5, 2, 2.5, 4, 5, 10].map(n => Math.ceil(n * scale)).find(n => n >= ideal)
  const bottom = base - Math.max(1, Math.ceil((base - low) / step)) * step
  const top = base + Math.max(1, Math.ceil((high - base) / step)) * step
  const x = stamp => (100 * (stamp - first) / span).toFixed(4)
  const y = v => (100 * (top - v) / (top - bottom)).toFixed(3)
  const ticks = []
  for (let v = bottom; v <= top; v += step) ticks.push(v)
  const paths = visible.map((id, i) => {
    const col = columns.indexOf(id) + 1
    const near = visible.slice(0,i).some(other => {
      const j = columns.indexOf(other) + 1
      let close = 0
      for (const point of points) if (Math.abs(point[j] - point[col]) < (top - bottom) * .012) close++
      return close > points.length / 4
    })
    let stroke = '', area = ''
    for (const group of groups) {
      const path = simplify(group, col).map((p, k) => (k ? 'L' : 'M') + x(p[0]) + ' ' + y(p[col])).join('')
      stroke += path + (group.length === 1 ? 'h0' : '')
      if (group.length > 1) area += path + 'V100H' + x(group[0][0]) + 'Z'
    }
    return { id, color:teams[id].color, stroke, area, near, col }
  })
  return { x, y, ticks, paths, first, last }
}

export function plotMarkup(layout, key, lang = currentLang()) {
  const { first, last, y, ticks, paths } = layout
  const dates = fmtDate(lang, { day:'numeric', month:'short' })
  const axis = new Intl.NumberFormat('en-US', { maximumFractionDigits:2 })
  let grid = '', labels = '', fills = '', lines = '', dots = ''
  for (const v of ticks) {
    grid += `<path class="${v === base ? 'zero' : 'grid'}" d="M0 ${y(v)}H100"/>`
    labels += `<span class="raceTick" style="top:${y(v)}%">${axis.format(v / 100)}</span>`
  }
  for (const i of [0, 25, 50, 75, 100]) {
    const stamp = first + (last - first) * i / 100
    const label = last - first >= 4 * day ? dates.format(stamp) : new Date(stamp).toISOString().slice(11,16)
    grid += `<path class="grid" d="M${i} 0V100"/>`
    labels += `<span class="raceTime${i === 100 ? ' end' : i === 25 || i === 75 ? ' minor' : ''}" style="left:${i}%">${escapeHtml(label)}</span>`
  }
  for (const { id, color, col, stroke, area, near } of paths) {
    const fill = key + id
    fills += `<defs><linearGradient id="${fill}" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity="0"/>
      </linearGradient></defs><path d="${area}" stroke="none" fill="url(#${fill})"/>`
    lines += `<path class="raceLine${near ? ' dashed' : ''}" data-curve="${id}" stroke="${color}" d="${stroke}"/>`
    dots += `<i data-col="${col}" style="--ink:${color}"></i>`
  }
  const title = escapeHtml(t('Equity since the start'))
  return `<div class="plotHeading"><strong>${title}</strong><small>USD · UTC</small></div>
    <div class="equityDates"></div>
    <div class="plotArea" role="slider" tabindex="0" aria-label="${title}" aria-valuemin="0">
      ${labels}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${grid}${fills}${lines}</svg>
      <span class="equityCursor" aria-hidden="true">${dots}</span>
    </div>`
}

export function nearest(points, time) {
  let a = 0, b = points.length - 1
  while (b - a > 1) {
    const m = Math.floor((a + b) / 2)
    if (points[m][0] <= time) a = m
    else b = m
  }
  return time - points[a][0] < points[b][0] - time ? a : b
}

// The upper board and the detailed competition tab use the same observations.
// Preserve selected teams and keyboard focus when a new reading arrives.
export function renderEquity(host, points, key, selected, onPick) {
  const lang = currentLang()
  const old = host.querySelector('.plotArea')
  const time = Number(old?.dataset.time)
  const focus = old && old === document.activeElement
  const main = key === 'home'
  if (!old) {
    host.innerHTML = `<div class="equityView"></div><div class="${main ? 'raceLegend' : 'curveKeys'}">${columns.map(id =>
      `<button type="button" data-line="${id}" style="--team:${teams[id].color}"><span class="curveLabel">${id}</span><b></b></button>`).join('')}</div>`
    host.querySelectorAll('[data-line]').forEach(btn => { btn.onclick = () => onPick(btn.dataset.line) })
  }
  const layout = equityLayout(points, selected)
  host.querySelector('.equityView').innerHTML = plotMarkup(layout, key, lang)
  const area = host.querySelector('.plotArea')
  const cursor = area.querySelector('.equityCursor')
  const dots = [...cursor.children]
  const buttons = [...host.querySelectorAll('[data-line]')]
  for (const btn of buttons) {
    btn.setAttribute('aria-pressed', String(selected === btn.dataset.line))
    btn.classList.toggle('dashed', !!layout.paths.find(p => p.id === btn.dataset.line)?.near)
  }
  const amounts = buttons.map(b => b.querySelector('b'))
  const date = fmtDate(lang, { day:'numeric', month:'short', year:'numeric' })
  const dateRow = host.querySelector('.equityDates')
  const last = points.length - 1
  area.setAttribute('aria-valuemax', last)
  let current
  const show = i => {
    if (i === current) return
    current = i
    const point = points[i]
    const clock = new Date(point[0]).toISOString().slice(11,16) + ' UTC'
    const stamp = date.format(point[0]) + ' · ' + clock
    dateRow.textContent = i === last ? date.format(layout.first) + ' – ' + stamp : stamp
    cursor.style.left = layout.x(point[0]) + '%'
    cursor.classList.toggle('inspecting', i !== last)
    for (const el of dots) el.style.top = layout.y(point[el.dataset.col]) + '%'
    const values = columns.map((id, k) => {
      const text = money(point[k+1])
      amounts[k].textContent = text.replace('$', '')
      return id + ' ' + text
    })
    area.dataset.time = i === last ? '' : String(point[0])
    area.setAttribute('aria-valuenow', i)
    area.setAttribute('aria-valuetext', stamp + ' · ' + values.join(', '))
  }
  const inspect = event => {
    const rect = area.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    show(ratio >= .995 ? last : nearest(points, layout.first + ratio * (layout.last - layout.first)))
  }
  area.onpointerdown = area.onpointermove = inspect
  area.onpointerleave = e => { if (e.pointerType === 'mouse') show(last) }
  area.onblur = () => show(last)
  area.onkeydown = event => {
    const keys = { Home:0, End:last, Escape:last, ArrowLeft:current-1, ArrowDown:current-1, ArrowRight:current+1, ArrowUp:current+1 }
    if (!Object.hasOwn(keys,event.key)) return
    event.preventDefault()
    show(Math.min(last, Math.max(0, keys[event.key])))
  }
  show(time ? nearest(points, time) : last)
  if (focus) area.focus({ preventScroll:true })
}
