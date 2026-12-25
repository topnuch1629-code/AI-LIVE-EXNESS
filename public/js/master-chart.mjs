import { cash, escapeHtml } from './core.mjs'
import { currentLang, t } from './language.mjs?v=2.12.1'

const utc = ms => new Date(ms).toISOString().slice(11, 16)
const tone = n => n < 0 ? 'down' : n > 0 ? 'up' : ''
const ink = n => n < 0 ? 'var(--red)' : n > 0 ? 'var(--mint)' : 'var(--sky)'

function layout({ booked, latest }) {
  const span = latest.time - booked[0].time
  const values = [...booked.map(p => p.value), latest.value, 0]
  const max = Math.max(...values), min = Math.min(...values)
  const hi = max || (min ? 0 : 0.01), lo = min || (max ? 0 : -0.01)
  const y = n => +(100 * (hi - n) / (hi - lo)).toFixed(4)
  const coords = p => ({ ...p, x: +(100 * (p.time - booked[0].time) / span).toFixed(4), y: y(p.value) })
  return { points: booked.map(coords), end: coords(latest), zero: y(0), hi, lo }
}

function plot({ points, end, zero }, mini) {
  const id = mini ? 'sparkPnl' : 'chartPnl'
  const line = points.map(p => p.x + ',' + p.y).join(' ')
  const last = points.at(-1)
  const tick = end.value === last.value ? '' : `<path d="M100 ${last.y}V${end.y}" stroke="var(--sky)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`
  // The end dot is today's mark including open trades. Keep it off the booked line.
  return `<svg class="pnlCurve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="100">
      <stop offset="${zero}%" stop-color="var(--mint)"/><stop offset="${zero}%" stop-color="var(--red)"/>
    </linearGradient></defs>
    <polygon points="0,${zero} ${line} 100,${zero}" stroke="none" fill="url(#${id})" opacity=".12"/>
    <path d="M0 ${zero}H100" stroke="#839bb7" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
    <polyline points="${line}" stroke="${points.every(p => p.value === 0) ? 'var(--sky)' : 'url(#' + id + ')'}" stroke-width="${mini ? 1.6 : 2.3}" vector-effect="non-scaling-stroke"/>
    ${tick}
  </svg><span class="pnlDot" style="top:${end.y}%;color:${ink(end.value)}"></span>`
}

export function sparkline(curve) {
  return curve ? `<span class="pnlPlot mini">${plot(layout(curve), true)}</span>` : ''
}

export function renderCurve(host, curve) {
  const previous = host.querySelector('[role=slider]')
  const focused = previous && previous === document.activeElement
  const selected = previous?.dataset.time
  const chart = layout(curve)
  const { points, end, zero, hi, lo } = chart
  const date = new Intl.DateTimeFormat(currentLang(), {
    day:'numeric', month:'short', year:'numeric', calendar:'gregory', timeZone:'UTC',
  })
  const booked = t('Realized P&L')
  const total = t('Includes open P&L')
  const first = points[0].time
  const axis = ms => `<span>${escapeHtml(date.format(ms))}<br>${utc(ms)} UTC</span>`
  const label = (value, top) => `<span style="top:${top}%">${cash(value)}</span>`
  host.innerHTML = `<div class="pnlReadout"><strong></strong><small></small></div>
    <div class="pnlGraph">
      <div class="pnlTicks">${label(hi,0)}${zero > 13 && zero < 87 ? label(0,zero) : ''}${label(lo,100)}</div>
      <div class="pnlPlot" role="slider" tabindex="0" aria-label="${escapeHtml(t('Cumulative P&L'))}"
        aria-valuemin="0" aria-valuemax="${points.length}">
        ${plot(chart, false)}<span class="pnlGuide" hidden></span>
      </div>
    </div>
    <div class="pnlDates">${axis(first)}${axis(end.time)}</div>
    <div class="pnlKey"><span>${escapeHtml(booked)} <b>${cash(points.at(-1).value)}</b></span>
      <span>${escapeHtml(total)} <b class="${tone(end.value)}">${cash(end.value)}</b></span></div>`
  const area = host.querySelector('.pnlPlot')
  const guide = area.querySelector('.pnlGuide')
  const readout = host.querySelector('.pnlReadout')
  const amount = readout.querySelector('strong')
  const last = points.length
  function show(i) {
    const point = i === last ? end : points[i]
    const text = (i === last ? total : booked) + ' · ' + date.format(point.time) + ' ' + utc(point.time) + ' UTC'
    amount.textContent = cash(point.value)
    amount.className = tone(point.value)
    readout.querySelector('small').textContent = text
    area.setAttribute('aria-valuenow', i)
    area.setAttribute('aria-valuetext', text + ' ' + amount.textContent)
    area.dataset.time = i === last ? '' : String(point.time)
    guide.hidden = i === last
    guide.style.left = point.x + '%'
    guide.style.setProperty('--point', point.y + '%')
  }
  function inspect(event) {
    const bounds = area.getBoundingClientRect()
    const x = Math.max(0, Math.min(100, (event.clientX - bounds.left) * 100 / bounds.width))
    if (x >= 99) return show(last)
    const nearest = points.reduce((best, p, i) => Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best, 0)
    show(nearest)
  }
  area.onpointerdown = area.onpointermove = inspect
  area.onpointerleave = e => { if (e.pointerType === 'mouse') show(last) }
  area.onblur = () => show(last)
  area.onkeydown = event => {
    const i = Number(area.getAttribute('aria-valuenow'))
    const keys = { Home:0, End:last, Escape:last, ArrowLeft:i-1, ArrowDown:i-1, ArrowRight:i+1, ArrowUp:i+1 }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    show(Math.min(last, Math.max(0, keys[event.key])))
  }
  const retained = points.findIndex(p => String(p.time) === selected)
  show(retained < 0 ? last : retained)
  if (focused) area.focus({ preventScroll:true })
}
