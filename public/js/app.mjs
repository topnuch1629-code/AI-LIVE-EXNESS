import { readCapitalPair, selectScale } from './capital-pair.mjs?v=2.17.1'
import { destination } from './destination.mjs'
import { lastObserved, missingTotals } from './race-data.mjs?v=2.21.0'
import { watchTapes, renderRace, tapeText } from './race.mjs?v=2.22.0'
import { validEquity, withLatest } from './equity-history.mjs?v=2.21.0'
import { renderEquity } from './equity-plot.mjs?v=2.22.0'
import { readyScores, yesterdayRanks } from './standings.mjs'
import { installLivePlayer } from './live-player.mjs?v=2.14.0'
import { installHighlights } from './highlights.mjs?v=2.19.1'
import { masterCurve } from './master-curve.mjs?v=2.12.0'
import { renderCurve, sparkline } from './master-chart.mjs?v=2.22.0'
import { landingSource } from './campaigns.mjs?v=2.9.0'
import { cash, escapeHtml, teams } from './core.mjs'
import { currentLang, startLanguage, t } from './language.mjs?v=2.22.0'
import { renderJourney, renderConnection, accountCard, friendlyError } from './portal.mjs?v=2.22.0'
import { createTrial } from './trial.mjs?v=2.22.0'
import { liveResult, createMasterDisplay, freshnessMs, capitalSimulations } from './master-results.mjs?v=2.22.0'

const $ = (s) => document.querySelector(s)
const $$ = (s) => document.querySelectorAll(s)
const referralSource = landingSource(location.search, window)
$('#handoffSource').value = referralSource
const mark = (name) => `<img alt="" width="32" height="32" src="/assets/team-${encodeURIComponent(name)}.png">`

$('#hosts').innerHTML = Object.keys(teams)
  .map((n) => `<span class="identity" style="--c:${teams[n].color}">${mark(n)}<span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`)
  .join('')

let scores = null
let telData = null
const masterDisplay = createMasterDisplay()
let meState = null
let entryMode = 'sign_in'
const entryUrl = new URL(location.href)
let goal = location.hash === '#portal' ? destination(entryUrl.searchParams.get('goal')) : ''
if (entryUrl.searchParams.has('goal')) {
  entryUrl.searchParams.delete('goal')
  history.replaceState(history.state, '', entryUrl)
}
let activeFeed = 'master'
let masterExpiry
const { render: renderTrial, rememberPick } = createTrial(document)

const eventNames = {
  BUY: 'Buy', LONG: 'Buy', SELL: 'Sell', SHORT: 'Sell', WAIT: 'Wait', HOLD: 'Hold',
  FLAT: 'No open positions', WIN: 'Win', LOSS: 'Loss', BREAKEVEN: 'Break-even',
  LIVE: 'Real', DRY_RUN: 'Simulation', DEMO: 'Simulation', OPEN: 'Open', CLOSE: 'Close',
}
function eventLabel(raw) {
  const key = String(raw || '').toUpperCase().replace('BREAK-EVEN', 'BREAKEVEN')
  return Object.hasOwn(eventNames, key) ? t(eventNames[key]) : '—'
}
function positionLabel(raw) {
  const value = String(raw || '').trim()
  if (/^FLAT\b/i.test(value)) return t('No open positions')
  return value.replace(/\b(BUY|SELL|HOLD|WAIT|LONG|SHORT)\b/gi, word => eventLabel(word))
}
function analysis(r) {
  if (!r.rationale) return `<p>${t('Scanning market structure…')}</p>`
  return `<details class="analysis"><summary>${t('Original analysis')}</summary><p dir="auto">${escapeHtml(r.rationale)}</p></details>`
}

let chosenLine = ''
let homeTeam = ''
let equityHistory = []
let equityNext = 0
let equityBusy = false
let scoreExpiry
let lastScoreTime
let lastMasterTime

function feedTime(stamp, fresh) {
  if (!Number.isFinite(stamp)) return t('Feed paused')
  const seconds = Math.max(0, Math.round((Date.now() - stamp) / 1000))
  const when = new Intl.RelativeTimeFormat(currentLang(), { style: 'short' }).format(-seconds, 'second')
  const utc = new Date(stamp).toISOString().slice(fresh ? 11 : 0, 19).replace('T', ' ') + ' UTC'
  return (fresh ? when : t('Feed paused')) + ' · ' + utc
}

watchTapes($('#teams'))

function renderStandings() {
  clearTimeout(scoreExpiry)
  const fresh = readyScores(scores)
  if (fresh || (Number.isSafeInteger(scores?.stamp) && scores.stamp > 0 && scores.stamp <= Date.now())) lastScoreTime = scores.stamp
  $('#health').classList.toggle('on', fresh)
  $('#health').textContent = feedTime(lastScoreTime, fresh)
  const ranks = yesterdayRanks(scores, window)
  $('#rankCompare').hidden = !ranks
  const board = fresh ? scores : lastObserved(scores?.hourly)
  const points = renderRace(board)
  showHomeEquity()
  if (!board) {
    $('#teams').innerHTML = '<div class="panel muted">' + t('Waiting for fresh results') + '</div>'
    return
  }
  if (!fresh) $('#health').textContent = feedTime(board.stamp, false)
  if (fresh) scoreExpiry = setTimeout(() => {
    renderStandings()
    if (activeFeed === 'demo') renderFeed()
  }, Math.max(1, scores.stamp + freshnessMs - Date.now() + 1))

  const list = $('#teams')
  const focused = document.activeElement?.closest('.scoreRow')?.dataset.id
  if (!list.querySelector('.scoreRow')) list.replaceChildren()
  for (const [i, r] of board.rows.entries()) {
    let card = list.querySelector('[data-id="' + r.id + '"]')
    if (!card) {
      card = document.createElement('details')
      card.className = 'scoreRow'
      card.dataset.id = r.id
      card.style.setProperty('--ink', teams[r.id].color)
      card.innerHTML = `<summary>
        <b class="raceRank"></b>${mark(r.id)}
        <span class="racer"><strong>${r.id}</strong><small class="hostName"></small></span>
        <span class="total"><strong></strong></span>
        <span class="raceLog" aria-hidden="true" translate="no"><span></span></span>
      </summary><div class="scoreStats"></div>`
    }
    if (list.children[i] !== card) list.insertBefore(card, list.children[i] || null)
    const move = ranks ? ranks[r.id] - r.rank : 0
    const trend = move ? `<small class="${move > 0 ? 'up' : 'down'}">${move > 0 ? '↑' : '↓'}${Math.abs(move)}</small>` : ''
    card.querySelector('.raceRank').innerHTML = '#' + r.rank + trend
    card.querySelector('.hostName').textContent = teams[r.id].host + ' · ' + (fresh ? eventLabel(r.action) : new Date(board.stamp).toISOString().slice(11,16))
    const net = card.querySelector('.total strong')
    net.className = r.net >= 0 ? 'up' : 'down'
    net.textContent = cash(r.net)
    const tape = card.querySelector('.raceLog span')
    const code = tapeText(r, points)
    if (tape.textContent !== code) tape.textContent = code
    card.querySelector('.scoreStats').innerHTML = fresh ? `
      <span>${teams[r.id].host}<b>${eventLabel(r.action)}</b></span>
      <span>${t('Trading P&L')}<b class="${pnlClass(r.gross)}">${cash(r.gross)}</b></span>
      <span>${t('API Cost')}<b>${cash(r.cost, false, 4)}</b></span>
      <span>${t('Win / PF')}<b>${Number.isFinite(r.winRate) ? r.winRate + '%' : '—'} · ${Number.isFinite(r.profitFactor) ? r.profitFactor : '—'}</b></span>` : `
      <span>${t('Net after API')}<b>${cash(r.net)}</b></span>
      <span>${t('Feed paused')}<b>${new Date(board.stamp).toISOString().slice(0, 19).replace('T', ' ')} UTC</b></span>`
  }
  if (focused) list.querySelector('[data-id="' + focused + '"] summary')?.focus({ preventScroll: true })
}

// The Master tab never needs the motion assets. Keep the plain legend usable
// if either asset is unavailable, or the tab changes while they load.
let teamMotion
let loadingMotion = false
function updateTeamMotion() {
  const keys = $('#equityChart .curveKeys')
  const eligible = keys && keys.childElementCount === 4 && !keys.querySelector(':disabled')
  if (teamMotion) {
    teamMotion.sync(eligible ? keys : null, chosenLine)
  } else if (eligible && !loadingMotion) {
    loadingMotion = true
    import('./team-motion.mjs?v=2.18.0')
      .then(module => module.createTeamMotion(t))
      .then(motion => {
        teamMotion = motion
        updateTeamMotion()
      })
      .catch(() => { /* The team buttons work independently of the decoration. */ })
  }
}

function equityPoints() {
  return withLatest(equityHistory, readyScores(scores) ? scores : null)
}

function showHomeEquity() {
  const host = $('#racePlot')
  const points = equityPoints()
  host.hidden = points.length < 2
  if (!host.hidden) renderEquity(host, points, 'home', homeTeam, id => {
    homeTeam = id === homeTeam ? '' : id
    showHomeEquity()
  })
}

function renderTeamChart() {
  const chart = $('#equityChart')
  const points = equityPoints()
  if (points.length < 2) chart.textContent = t('Waiting for enough history points to plot.')
  else renderEquity(chart, points, 'detail', chosenLine, id => {
    chosenLine = id === chosenLine ? '' : id
    renderTeamChart()
  })
  updateTeamMotion()
}

const pnlClass = n => n > 0 ? ' up' : n < 0 ? ' down' : ''

function cumulativePercent(cumulative) {
  const pct = cumulative?.pct
  if (!Number.isFinite(pct)) return ''
  const size = Math.abs(pct)
  const digits = size > 0 && size < 0.01 ? { maximumSignificantDigits: 1 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  const value = pct.toLocaleString('en-US', { ...digits, signDisplay: 'exceptZero', useGrouping: false })
  return `<div class="pnlRate" title="${escapeHtml(t('Cumulative P&L ÷ (deposits − withdrawals) × 100'))}">
    <small>${escapeHtml(t('Of net deposits'))}</small>
    <strong class="cumulativePct${pnlClass(pct)}">${escapeHtml(value)}%</strong>
  </div>`
}

function lastVerified(cumulative) {
  const day = new Intl.DateTimeFormat(currentLang(), {
    day:'numeric', month:'short', year:'numeric', timeZone:'UTC', calendar:'gregory',
  }).format(cumulative.checked)
  return t('P&L last verified') + ' · ' + day + ' ' + new Date(cumulative.checked).toISOString().slice(11, 16) + ' UTC'
}

function pnlSince(cumulative) {
  if (!cumulative) return ''
  const date = new Intl.DateTimeFormat(currentLang(), {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC', calendar: 'gregory',
  }).format(cumulative.since)
  return `<small class="pnlSince">${escapeHtml(t('Since'))} <time datetime="${new Date(cumulative.since).toISOString()}">${escapeHtml(date)}</time>
    · ${escapeHtml(t('Includes open P&L'))}</small>`
}

function pnlBlock({ cumulative, amount, pct }, simulated = false, inCard = false) {
  const label = simulated ? t('Simulated cumulative P&L') : t('Cumulative P&L')
  const percent = Number.isFinite(pct) ? (pct > 0 ? '+' : '') + pct.toFixed(2) + '%' : ''
  const daily = amount === null ? percent : cash(amount) + ' · ' + percent
  let total = `<div class="pnlPending">${escapeHtml(t('Awaiting verified history'))}</div>`
  const since = inCard ? '' : pnlSince(cumulative)
  if (cumulative) {
    total = `<strong class="totalPnl${pnlClass(cumulative.amount)}">${cash(cumulative.amount)}</strong>`
  }
  const headline = `<small class="pnlTitle">${escapeHtml(label)}</small>${total}`
  const top = inCard ? `<div class="simHeadline"><div>${headline}</div>${cumulativePercent(cumulative)}</div>` : headline
  if (!percent) return top + since
  return `${top}${since}
    <div class="dailyLine"><small>${escapeHtml(t('Today’s P&L'))}</small>
    <strong class="dailyValue${pnlClass(amount ?? pct)}">${escapeHtml(daily)}</strong></div>`
}

function renderMaster() {
  const view = masterDisplay(telData)
  const { live, result, performance, delayed } = view
  renderCapitalSimulator(view)
  const stats = telData?.stats
  const hasEvent = Number.isFinite(Date.parse(stats?.last_signal_utc))
  $('#relayNote').textContent = !stats ? t('Relay data unavailable')
    : hasEvent ? t('Last trade event ') + new Date(stats.last_signal_utc).toLocaleString(currentLang())
      : t('No trade events received. Master status is separate.')
  $('#statMembers').textContent = String(stats?.active_members ?? '—')
  $('#statSignals').textContent = String(stats?.total_signals ?? '—')
  const availability = !live || !stats ? t('Signal availability unknown.')
    : !hasEvent ? t('No signals for members have arrived yet. Wait before depositing to copy trades.')
      : t('Trade events received. Confirm execution in your MT5 terminal.')
  for (const node of $$('#eaStatusNote,#handoffStatus')) node.textContent = availability
  $('#statsUpdated').textContent = Number.isFinite(Date.parse(stats?.last_hub_utc))
    ? new Date(stats.last_hub_utc).toISOString().slice(11, 19) + ' UTC'
    : t('Awaiting relay')

  clearTimeout(masterExpiry)
  $('#masterFigures').hidden = $('#centLabel').hidden = !result
  $('#masterWait').hidden = !!result
  $('#masterStatus').classList.toggle('current', !!live && !delayed)
  $('#masterProof .accountLine').hidden = !live
  $('#masterVerified').hidden = !delayed
  $('#masterVerified').textContent = delayed ? lastVerified(result.cumulative) : ''
  if (!result) {
    const m = telData?.telemetry
    const last = Date.parse(m?.updated_utc)
    if (m?.account_type === 'cent' && m.copier_mode === 'LIVE' && last > 0 && last <= Date.now()) lastMasterTime = last
    $('#masterStatus').textContent = feedTime(lastMasterTime, false)
    for (const el of $$('#masterPnl,#masterPercent,#realEquity,#realOpen,#masterTop2,#spark')) el.replaceChildren()
    return
  }
  const { stamp, cumulative, equity, positions, pair } = result
  if (live) masterExpiry = setTimeout(() => {
    renderMaster()
    if (activeFeed === 'master') renderFeed()
  }, Math.max(1, Math.min(stamp, live.cumulative?.checked ?? stamp) + freshnessMs - Date.now() + 1))
  // The performance reader and the ordinary account updates tick independently.
  lastMasterTime = live?.cumulative?.checked ?? stamp ?? cumulative.checked
  $('#masterStatus').textContent = live ? feedTime(lastMasterTime, true) : t('Feed paused')
  $('#masterPnl').innerHTML = pnlBlock(result)
  $('#masterPercent').innerHTML = cumulativePercent(cumulative)
  $('#realEquity').textContent = live ? cash(equity, false) : ''
  $('#realOpen').textContent = String(positions ?? '—')
  $('#masterTop2').innerHTML = pair.length ? pair.map(id => `<span>${mark(id)}${id}</span>`).join('') : '—'
  $('#spark').innerHTML = sparkline(masterCurve(performance, delayed ? { cumulative } : result))
}

let savedScales
try { savedScales = sessionStorage.getItem('arena.scalePair') } catch { /* Optional preference. */ }
let capitalPair = readCapitalPair(savedScales)
const scales = $$('.scalePicker button')
for (const button of scales) {
  button.onclick = () => {
    capitalPair = selectScale(capitalPair, Number(button.dataset.capital))
    try { sessionStorage.setItem('arena.scalePair', JSON.stringify(capitalPair)) } catch { /* Current page only. */ }
    renderCapitalSimulator(masterDisplay(telData))
  }
}

function renderCapitalSimulator({ live, result, delayed }) {
  const section = $('#capitalSimulator')
  const grid = $('#simCards')
  const context = $('#simContext')
  if (!section || !grid || !context) return
  const sim = capitalSimulations(result, [...capitalPair].sort((a, b) => a - b))
  section.hidden = !sim
  $('#simVerified').hidden = !delayed
  $('#simVerified').textContent = delayed ? lastVerified(result.cumulative) : ''
  if (!sim) {
    $('#simBaselineEquity').textContent = ''
    grid.replaceChildren()
    context.replaceChildren()
    return
  }
  $('#simBaselineEquity').textContent = cash(sim.actualEquity, false)
  for (const button of scales) {
    button.setAttribute('aria-pressed', String(capitalPair.includes(Number(button.dataset.capital))))
  }
  // Fit both amounts at the same size, including separators and the P&L sign.
  const largest = sim.tiers.at(-1)
  grid.classList.toggle('wideAmounts', cash(largest.equity, false).length > 12 ||
    cash(largest.cumulative?.amount).length > 12)
  grid.innerHTML = sim.tiers.map(tier => {
    const scaled = tier.scale !== 1
    return `<article class="simCard" data-scale="${tier.scale}">
      <h3 class="simCardTitle">
        <span>${tier.scale.toLocaleString('en-US')}×</span>
        <span class="badge ${scaled ? 'simBadge' : 'mintBadge'}">${escapeHtml(scaled ? t('Simulation') : t('Real account'))}</span>
      </h3>
      <div class="simEquity">
        <small>${escapeHtml(scaled ? t('Simulated equity (USD)') : t('Equity (USD)'))}</small>
        <strong>${escapeHtml(cash(tier.equity, false))}</strong>
      </div>
      ${pnlBlock({ ...tier, pct: sim.pct }, scaled, true)}
    </article>`
  }).join('')
  if (!live) {
    context.innerHTML = pnlSince(result.cumulative)
    return
  }
  const pairHtml = sim.pair.length ? sim.pair.map(id => `<span translate="no" class="notranslate">${mark(id)}${escapeHtml(id)}</span>`).join('') : '—'
  context.innerHTML = `${pnlSince(result.cumulative)}
    <span>${escapeHtml(t('Open Trades'))} <strong>${escapeHtml(String(sim.positions ?? '—'))}</strong></span>
    <span class="simTop2">${escapeHtml(t('Teams followed'))} ${pairHtml}</span>`
}

function renderFeed() {
  $$('.tabBtn').forEach((b) => {
    const on = b.dataset.feed === activeFeed
    b.classList.toggle('active', on)
    b.setAttribute('aria-selected', String(on))
  })
  const master = activeFeed === 'master'
  if (master || !readyScores(scores)) teamMotion?.sync(null)
  $('.liveCard').hidden = $('.masterDetails').hidden = !master
  $('.killFeed').hidden = master
  if (master) {
    const { result, performance, delayed } = masterDisplay(telData)
    const curve = masterCurve(performance, delayed ? { cumulative: result.cumulative } : result)
    $('#chartCaption').textContent = t('Master Live cumulative P&L (Real Cent · USD)') +
      (delayed ? ' · ' + lastVerified(result.cumulative) : '')
    if (curve) renderCurve($('#equityChart'), curve)
    else $('#equityChart').textContent = result ? t('Awaiting verified history') : t('Waiting for fresh results')
    $('#masterChartNote').textContent = curve
      ? t('The line shows realized P&L since the first trade, excluding deposits and withdrawals. The latest dot includes open P&L.')
      : result ? t('Awaiting verified history') : t('Waiting for fresh results')
    return
  }

  $('#chartCaption').textContent = t('Competition Equity (USD · $10,000 start)', 'มูลค่าสุทธิของบัญชีแข่งขัน (USD · เงินทุนการแข่งขันเริ่มต้น $10,000)')
  if (!readyScores(scores)) {
    $('#equityChart').innerHTML = `<p class="tiny mutedChart">${t('Waiting for feed…', 'กำลังรอข้อมูลสด…')}</p>`
    $('#killFeedBody').innerHTML = ''
    return
  }
  renderTeamChart()

  const rationaleHtml = scores.rows
    .slice(0, 2)
    .map(
      (r) => `<div class="feedItem" style="border-left:3px solid ${teams[r.id].color}">
        <div class="feedTop"><strong>#${r.rank} ${escapeHtml(r.id)} (${eventLabel(r.action)})</strong><span class="${r.net >= 0 ? 'up' : 'down'}">${cash(r.net)}</span></div>
        <small>${escapeHtml(positionLabel(r.positionText))}</small>
        ${analysis(r)}
      </div>`,
    )
    .join('')

  const tradesHtml = (scores.recentTrades || [])
    .slice(0, 5)
    .map(
      (tr) => `<div class="tradeChip">
        <span>${escapeHtml(tr.provider || 'AI')} · <strong>${escapeHtml(tr.symbol)}</strong> ${eventLabel(tr.side)} ${tr.volume}L</span>
        <span class="${tr.pnl >= 0 ? 'up' : 'down'}">${cash(tr.pnl)} <small>${eventLabel(tr.outcome)}</small></span>
      </div>`,
    )
    .join('')

  $('#killFeedBody').innerHTML = rationaleHtml + (tradesHtml ? `<div class="tradeList">${tradesHtml}</div>` : '')
}

let addingAccount = false
function showEnrollment(hasAccounts) {
  const expand = !hasAccounts || addingAccount
  $('#addAccount').hidden = !hasAccounts
  $('#addAccount').textContent = addingAccount ? t('Cancel', 'ยกเลิก') : t('Link another account', 'ผูกบัญชีเพิ่ม')
  $('#addAccount').setAttribute('aria-expanded', String(expand))
  $('#setupPath').classList.toggle('linked', !expand)
  $('#memberRegister').hidden = !expand
  $('#linkStep').hidden = !expand
  $('#connectStep').hidden = !expand && !meState?.accounts?.some(a => a.approved)
}
$('#addAccount').onclick = () => {
  addingAccount = !addingAccount
  showEnrollment(true)
  if (addingAccount) $('#verifyAccountForm').elements.exness_login.focus()
}

let waitlistBusy = false
function renderVpsInterest() {
  const entry = meState?.vpsRequest
  const signed = !!meState?.authenticated
  const canLeave = ['waiting','scheduled'].includes(entry?.state)
  $('#vpsInterestLink').href = signed ? '#vps-list' : '#portal'
  $('#vpsInterestLink').textContent = signed && entry
    ? t('View my VPS request', 'ดูคำขอจัดหา VPS ของฉัน')
    : t('Need a VPS? Join the waitlist', 'ต้องการให้จัดหา VPS ลงชื่อรอได้ที่นี่')
  const chip = $('#vpsState')
  chip.className = 'badge ' + (entry?.state === 'scheduled' || entry?.state === 'completed' ? 'mintBadge' : 'warnBadge')
  chip.textContent = ({
    waiting: t('Waiting for a batch', 'รอจัดรอบ'),
    scheduled: t('Batch ', 'รอบที่ ') + entry?.batch_no,
    completed: t('Request completed · Batch ', 'ดำเนินการแล้ว · รอบที่ ') + entry?.batch_no,
    unavailable: t('Temporarily unavailable', 'คิวไม่พร้อมชั่วคราว'),
  })[entry?.state] || t('Batch registration', 'เปิดรับเป็นรอบ')
  $('#vpsExplain').textContent = entry?.state === 'completed'
    ? t('The team marked this request complete. Check the EA connection separately in MT5.',
        'ทีมงานปิดคำขอจัดหาเครื่องแล้ว ตรวจการเชื่อมต่อของ EA แยกใน MT5')
    : entry?.state === 'unavailable'
      ? t('Please check again later.', 'กรุณาตรวจสอบอีกครั้งในภายหลัง')
      : t('We arrange Windows VPS machines in batches. We will confirm availability and any cost with you first. Joining does not start a purchase or trading.',
          'ทีมงานจัดหา Windows VPS เป็นรอบ และจะติดต่อเพื่อยืนยันความพร้อมและค่าใช้จ่ายก่อน การลงชื่อไม่มีการเรียกเก็บเงินหรือเปิดเทรด')
  $('#vpsPermission').hidden = !signed || !!entry
  $('#vpsConsentText').textContent = t('The team may email me about this VPS request at my registered address.',
    'ยินยอมให้ทีมงานติดต่อเรื่องจัดหา VPS ทางอีเมลที่ลงทะเบียนไว้')
  if (!signed || entry) $('#vpsConsent').checked = false
  $('#vpsJoin').hidden = !signed || !!entry
  $('#vpsJoin').disabled = waitlistBusy || !$('#vpsConsent').checked
  $('#vpsWithdraw').hidden = !canLeave
  $('#vpsWithdraw').disabled = waitlistBusy
  if (!signed) $('#vpsFeedback').textContent = ''
}

async function changeVpsRequest(withdraw) {
  if (waitlistBusy || !meState?.authenticated) return
  const member = meState.member.id
  const consent = $('#vpsConsent').checked
  const request = meState.vpsRequest
  if (!withdraw && (!consent || request)) return
  if (withdraw && (!request || !confirm(t('Withdraw your VPS request, including any assigned batch?',
    'ยืนยันถอนชื่อออกจากคิวจัดหา VPS รวมถึงรอบที่ได้รับแล้วหรือไม่?')))) return
  const message = $('#vpsFeedback')
  waitlistBusy = true
  renderVpsInterest()
  message.textContent = t('Saving…', 'กำลังบันทึก…')
  try {
    const r = await fetch('/api/copier/vps-waitlist', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify(withdraw ? { action: 'withdraw', request_id: request.id } : { action: 'join', consent }),
    })
    const data = await r.json()
    if (member !== meState?.member?.id) return
    if (r.ok && data.ok) {
      meState.vpsRequest = data.vpsRequest
      message.textContent = withdraw ? t('Request withdrawn.', 'ถอนชื่อแล้ว') : t('Request saved.', 'ลงชื่อแล้ว')
    } else {
      message.textContent = r.status === 429 ? t('Try again later.', 'กรุณาลองภายหลัง')
        : t('Check the latest status before retrying.', 'ตรวจสถานะล่าสุดก่อนลองอีกครั้ง')
    }
  } catch {
    if (member === meState?.member?.id) message.textContent = t('Check your connection and current status.', 'โปรดตรวจการเชื่อมต่อและสถานะล่าสุด')
  } finally {
    waitlistBusy = false
    renderVpsInterest()
    await loadMe()
  }
}
$('#vpsConsent').onchange = renderVpsInterest
$('#vpsJoin').onclick = () => changeVpsRequest(false)
$('#vpsWithdraw').onclick = () => changeVpsRequest(true)

function renderEntry() {
  const login = entryMode === 'sign_in'
  $('#memberLogin').setAttribute('aria-pressed', String(login))
  $('#memberJoin').setAttribute('aria-pressed', String(!login))
  const context = $('#entryContext')
  context.hidden = !goal
  context.textContent = goal === 'ea' ? t('After email verification, return to MT5 access. You decide when to start copying.')
    : goal === 'vps' ? t('Return to the VPS waitlist after verification. Joining does not place an order.')
    : goal === 'trial' ? t('Return to your team and save your result in this browser. No deposit needed.') : ''
  $('#entryTitle').textContent = goal === 'ea' ? t('Check MT5 access') : goal === 'vps' ? t('VPS waitlist') : goal === 'trial' ? t('Save your pick') : login ? t('Member sign-in') : t('Create an AI Arena account')
  $('#entryHelp').textContent = login
    ? t('Enter your AI Arena email. Use the link or 6-digit code we send you to sign in.')
    : t('Verify your email to join for free. You can link an Exness account later.')
  for (const option of $$('[data-join-only]')) {
    option.hidden = option.querySelector('input').disabled = login
  }
}

function chooseEntry(mode) {
  if (meState?.authenticated || $('#otpSendBtn').disabled || $('#otpVerifyBtn').disabled || mode === entryMode) return
  entryMode = mode
  const request = $('#otpRequestForm')
  request.elements.terms.checked = false
  request.elements.newsletter.checked = request.elements.marketing.checked = false
  $('#otpVerifyForm').reset()
  $('#otpRequestMsg').textContent = $('#otpVerifyMsg').textContent = ''
  showCodeEntry(false, false)
  renderEntry()
}

$('#memberLogin').onclick = () => chooseEntry('sign_in')
$('#memberJoin').onclick = () => chooseEntry('join')
function memberPanel() {
  if (!meState?.authenticated) return '#portal'
  if (goal === 'trial') return '#myTrial'
  if (goal === 'vps') return '#vps-list'
  if (goal !== 'ea') return '#portal'
  const accounts = meState.accounts || []
  if (accounts.some(a => a.ea_allowed || a.service_path === 'mt5_vps_ea')) return '#accountsList'
  if (accounts.length) {
    addingAccount = true
    showEnrollment(true)
  }
  $('#verifyAccountForm').elements.service_path.value = 'mt5_vps_ea'
  renderConnection(meState.config || {}, accounts)
  return '#linkStep'
}

function goToPanel(target) {
  if (location.hash !== target) history.replaceState(history.state, '', target)
  $(target).scrollIntoView({ block: 'start', behavior: 'instant' })
  goal = ''
}

function planEntry(next, mode) {
  goal = next
  if (!meState?.authenticated) {
    chooseEntry(mode)
    renderEntry()
  }
}

for (const link of $$('[data-choose-ea],.startPath a[href="#portal"],#vpsInterestLink,#trialJoin,#heroMember')) {
  link.addEventListener('click', e => {
    const next = link.id === 'trialJoin' ? 'trial' : link.id === 'vpsInterestLink' ? 'vps' : 'ea'
    planEntry(next, link.id === 'heroMember' ? 'sign_in' : 'join')
    if (meState?.authenticated) {
      e.preventDefault()
      goToPanel(memberPanel())
    }
  })
}
$('[data-member-entry]').addEventListener('click', () => planEntry('', 'sign_in'))

function renderPortal() {
  const cfg = meState?.config || {}
  const signedIn = meState?.authenticated === true
  if (signedIn) waitingForEmail = false
  else addingAccount = false
  const accounts = meState?.accounts || []
  const partnerReady = cfg.partnerConfigured === true
  $('#allowed').hidden = !partnerReady
  $('#accessError').hidden = partnerReady
  $('#partnerOpen').disabled = $('#heroRegister').disabled = !partnerReady
  $('#demoEntry').disabled = $('#demoOpen').disabled = !partnerReady
  $('#registrationNotice').hidden = !meState || partnerReady || accounts.length > 0
  $('#heroRegister').hidden = accounts.length > 0
  $('#heroMember').classList.toggle('gold', accounts.length > 0)
  $('#heroMember').classList.toggle('ghost', !accounts.length)
  const entry = signedIn ? t('Member Portal') : t('Sign in')
  for (const link of $$('[data-member-entry],#heroMember span')) link.textContent = entry
  if (!signedIn) renderEntry()
  $('#portalAuth').hidden = signedIn
  $('#portalMember').hidden = !signedIn
  $('#memberEmail').textContent = meState?.member?.email || ''
  showEnrollment(accounts.length > 0)
  $('.journey').hidden = !signedIn
  renderTrial(scores, meState)
  renderJourney(meState)
  renderVpsInterest()
  renderConnection(cfg, accounts)

  if (!signedIn) {
    $('#accountsList').replaceChildren()
    $('#newKeyBanner').hidden = true
    $('#newKeyValue').textContent = ''
    $('#verifyAccountForm').elements.exness_login.value = ''
    $('#verifyAccountForm').elements.consent.checked = false
    $('#verifyMsg').textContent = ''
    $('#actionNotice').textContent = ''
    return
  }

  $('#accountsList').innerHTML = accounts.map(accountCard).join('')

  $$('[data-signals]').forEach(btn => {
    btn.onclick = async () => {
      const a = accounts.find(item => Number(item.id) === Number(btn.dataset.signals))
      if (!a || !a.ea_allowed || btn.disabled) return
      const enable = !a.signal_enabled
      if (enable && !confirm('MT5 ••••' + String(a.exness_login).slice(-4) + '\n\n' +
        t('Allow new signals for this MT5 account? When automated trading is on, the EA can place real orders as soon as signals arrive. You can lose your entire deposit. Pausing does not close existing positions.'))) return
      btn.disabled = true
      const note = $('#actionNotice')
      note.textContent = t('Saving…')
      try {
        const res = await fetch('/api/copier/signal-choice', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12000),
          body: JSON.stringify({ account_id: Number(a.id), enable, consent: enable, revision: a.signal_revision, version: 'signals-v1' }),
        })
        const d = await res.json()
        note.textContent = res.ok && d.ok ? '' : d.error === 'signal_unavailable'
          ? t('Check the EA connection and live source before enabling signals.') : t('Check the latest status before retrying.')
      } catch {
        note.textContent = t('Check your connection and current status.')
      } finally {
        await loadMe()
        btn.disabled = false
      }
    }
  })
  $$('[data-vps]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm(t('May the team contact you by your registered email about VPS setup? No purchase or trading access is included.',
        'ให้ทีมงานติดต่อทางอีเมลที่ลงทะเบียนเพื่อช่วยตั้งค่า VPS หรือไม่? คำขอนี้ไม่สั่งซื้อบริการและไม่ให้สิทธิ์เทรด'))) return
      btn.disabled = true
      try {
        const r = await fetch('/api/copier/vps-setup', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account_id: Number(btn.dataset.vps), action: 'request', consent: true }),
        })
        $('#actionNotice').textContent = r.ok ? t('VPS request saved. Track its status here.', 'บันทึกคำขอแล้ว ดูสถานะได้ที่นี่')
          : t('Request unavailable. Refresh your account.', 'ส่งคำขอไม่ได้ กรุณาตรวจสถานะบัญชี')
        await loadMe()
      } catch {
        $('#actionNotice').textContent = t('Check your connection and retry.', 'กรุณาตรวจการเชื่อมต่อแล้วลองใหม่')
      } finally { btn.disabled = false }
    }
  })

  $$('[data-recheck]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true
      $('#actionNotice').textContent = t('Rechecking with Exness API + Postbacks…', 'กำลังตรวจสอบซ้ำผ่าน Exness API และ Postbacks…')
      try {
        const r = await fetch('/api/copier/recheck', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account_id: Number(btn.dataset.recheck) }),
        })
        const d = await r.json()
        if (d.license_key) showIssuedKey(d.license_key, d.account)
        $('#actionNotice').textContent = d.ok ? t('Account status updated.', 'อัปเดตสถานะแล้ว') : friendlyError(d)
        await loadMe()
      } catch {
        $('#actionNotice').textContent = t('Connection error', 'เชื่อมต่อไม่สำเร็จ')
      } finally {
        btn.disabled = false
      }
    }
  })

  $$('[data-rotate]').forEach((btn) => {
    btn.onclick = async () => {
      if (btn.dataset.replace === 'true' && !confirm(t('Issue a new License Key? Any previous key stops working immediately.', 'สร้าง License Key ใหม่หรือไม่? คีย์เดิมจะใช้งานไม่ได้ทันที'))) return
      btn.disabled = true
      try {
        const r = await fetch('/api/copier/license/rotate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account_id: Number(btn.dataset.rotate) }),
        })
        const d = await r.json()
        if (d.ok && d.license_key) showIssuedKey(d.license_key, d.account)
        else $('#actionNotice').textContent = friendlyError(d)
        await loadMe()
      } catch {
        $('#actionNotice').textContent = t('Check your connection before issuing a key again.', 'ตรวจการเชื่อมต่อก่อนออกคีย์อีกครั้ง')
      } finally {
        btn.disabled = false
      }
    }
  })
}

$('#dismissKey').onclick = () => {
  $('#newKeyValue').textContent = ''
  $('#newKeyBanner').hidden = true
}
function showIssuedKey(key, account) {
  $('#newKeyBanner').dataset.accountId = String(account.id)
  $('#newKeyFor').textContent = 'MT5 ••••' + String(account.exness_login).slice(-4)
  $('#copyKeyBtn').textContent = t('Copy Key', 'คัดลอกคีย์')
  $('#newKeyValue').textContent = key
  $('#newKeyBanner').hidden = false
  $('#newKeyBanner').scrollIntoView({ behavior: 'smooth', block: 'center' })
}

// The hourly sampler runs at :07 UTC. Reuse the scores timer, leaving
// room for the shared cache to expire before fetching the archive again.
async function loadEquity() {
  if (equityBusy || Date.now() < equityNext) return
  equityBusy = true
  try {
    const response = await fetch('/api/race-equity', { signal: AbortSignal.timeout(6500) })
    if (!response.ok || response.status === 204) throw Error('No equity history')
    const { points } = await response.json()
    const now = Date.now()
    if (!validEquity(points, now + 20000) || (equityHistory.length &&
        (points[0][0] > equityHistory[0][0] || points.at(-1)[0] < equityHistory.at(-1)[0]))) {
      throw Error('Invalid or truncated equity history')
    }
    equityHistory = points
    const hour = 3600000, offset = 15 * 60000
    equityNext = (Math.floor((now - offset) / hour) + 1) * hour + offset
    showHomeEquity()
    if (activeFeed === 'demo' && readyScores(scores)) renderTeamChart()
  } catch {
    equityNext = Date.now() + 300000
  } finally {
    equityBusy = false
  }
}

async function loadScores() {
  void loadEquity()
  void clipRail.refresh()
  try {
    const r = await fetch('/api/scores', { signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    const next = await r.json()
    scores = missingTotals(next) ? { hourly: next.hourly?.length ? next.hourly : scores?.hourly } : next
  } catch {
    scores = { hourly: scores?.hourly }
  }
  renderTrial(scores, meState)
  renderStandings()
  renderFeed()
}

async function loadTelemetry() {
  try {
    const r = await fetch('/api/copier/master-telemetry', { signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    telData = await r.json()
  } catch {
    telData = null
  }
  renderMaster()
  if (activeFeed === 'master') renderFeed()
}

let pendingRead = 0
async function loadMe() {
  const id = ++pendingRead
  const notice = $('#portalNotice')
  try {
    const r = await fetch('/api/me', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    const next = await r.json()
    if (id !== pendingRead) return
    notice.hidden = true
    const change = JSON.stringify(next) !== JSON.stringify(meState)
    const banner = $('#newKeyBanner')
    if (meState?.member?.id !== next.member?.id ||
        (!banner.hidden && !next.accounts?.some(a => a.ea_allowed &&
           String(a.id) === banner.dataset.accountId && a.key_hint &&
           $('#newKeyValue').textContent.endsWith(a.key_hint)))) {
      $('#newKeyBanner').hidden = true
      $('#newKeyValue').textContent = ''
    }
    if (meState?.member?.id !== next.member?.id) {
      $('#vpsConsent').checked = false
      $('#vpsFeedback').textContent = ''
    }
    if (meState?.authenticated !== next.authenticated && meState !== null) {
      if (!next.authenticated) goal = ''
      entryMode = 'sign_in'
      showCodeEntry(false, false)
      $('#otpVerifyForm').reset()
      $('#otpRequestForm').reset()
      $('#otpRequestMsg').textContent = ''
      $('#otpVerifyMsg').textContent = ''
    }
    meState = next
    if (change) {
      renderPortal()
      if (goal && next.authenticated && location.hash === '#portal') goToPanel(memberPanel())
    }
  } catch {
    if (id !== pendingRead) return
    notice.hidden = false
    notice.textContent = t('Could not refresh your membership. Retrying automatically.', 'อัปเดตสมาชิกไม่ได้ ระบบจะลองใหม่อัตโนมัติ')
    if (!meState) renderPortal()
  }
}

// Check only visible sessions. This reads saved status and does not call the broker.
function syncPortal() {
  if (!document.hidden && (!meState || meState.authenticated || !$('#portalNotice').hidden || waitingForEmail)) loadMe()
}
let waitingForEmail = false
document.addEventListener('visibilitychange', syncPortal)
setInterval(syncPortal, 30_000)
$('#verifyAccountForm').elements.service_path.onchange = () => renderConnection(meState?.config || {}, meState?.accounts || [])
$('#copyStrategyBtn').onclick = () => {
  if (!meState?.config?.copyEnrollmentOpen) return
  planEntry('', 'sign_in')
  if (meState?.accounts?.length && !meState.config.copyStrategyUrl) {
    addingAccount = true
    showEnrollment(true)
  }
  $('#verifyAccountForm').elements.service_path.value = 'exness_copy'
  renderConnection(meState.config, meState.accounts || [])
}
$('#journeyNext').onclick = e => {
  if (e.currentTarget.hash === '#vpsGuide') $('#vpsGuide').open = true
}

// UI Events
$$('.tabBtn').forEach((btn) => {
  btn.onclick = () => {
    activeFeed = btn.dataset.feed
    if (activeFeed !== 'master') stopInlineLive()
    renderFeed()
  }
})

$$('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()))
// Animate only the inline cover once, without loading a YouTube player.
const liveCover = $('.liveCard .liveCover')
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const cue = new IntersectionObserver(([entry]) => {
    if (entry.intersectionRatio < 0.5) return
    cue.disconnect()
    liveCover.classList.add('showCue')
  }, { threshold: 0.5 })
  cue.observe(liveCover)
}

const stopInlineLive = installLivePlayer(document)
const clipRail = installHighlights(document, stopInlineLive, t, currentLang)
document.addEventListener('visibilitychange', clipRail.refresh)

$('#eligibility').onchange = () => { $('#registerBtn').disabled = !$('#eligibility').checked }
function openRegistration(path) {
  if (meState?.config?.partnerConfigured !== true) return
  const demo = path === 'exness_demo'
  $('#demoTitle').hidden = $('#demoInstructions').hidden = !demo
  $('#realTitle').hidden = $('#realInstructions').hidden = $('#registeredLink').hidden = demo
  $('#eligibility').checked = false
  $('#registerBtn').disabled = true
  $('#handoffPath').value = path
  $('#access').showModal()
}
$('#demoEntry').onclick = $('#demoOpen').onclick = () => openRegistration('exness_demo')
$('#heroRegister').onclick = () => openRegistration('mt5_vps_ea')
$('#partnerOpen').onclick = () => openRegistration($('#verifyAccountForm').elements.service_path.value)
$('#registeredLink').onclick = () => {
  planEntry($('#handoffPath').value === 'exness_demo' ? '' : 'ea', 'sign_in')
  $('#access').close()
}
$('#masterTrend').onclick = () => {
  activeFeed = 'master'
  renderFeed()
}
$('a[href="#trialTitle"]').onclick = () => { $('#trialDetails').open = true }
$('#handoff').onsubmit = () => {
  $('#access').close()
  // Only live applicants need to return to the portal to link MT5.
  if ($('#handoffPath').value !== 'exness_demo') {
    planEntry('ea', 'sign_in')
    location.hash = 'portal'
    if (meState?.authenticated) goToPanel(memberPanel())
  }
}

$('#downloadEaForm').onsubmit = async e => {
  e.preventDefault()
  const button = $('#downloadEaBtn')
  button.disabled = true
  const note = $('#actionNotice')
  note.textContent = t('Checking download…', 'กำลังตรวจสิทธิ์ดาวน์โหลด…')
  try {
    const response = await fetch('/api/copier/download', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20000) })
    if (!response.ok) {
      note.textContent = response.status === 503 ? t('EA file unavailable. Contact support.', 'ไฟล์ EA ยังไม่พร้อม กรุณาติดต่อทีมงาน')
        : t('Refresh your membership before downloading.', 'ตรวจสิทธิ์สมาชิกอีกครั้งก่อนดาวน์โหลด')
      await loadMe()
      return
    }
    const blob = await response.blob()
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
    if (hex !== response.headers.get('X-EA-SHA256') || blob.size < 1024) throw Error()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'AIArenaCopier.ex5'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    note.textContent = t('File verified. Check your downloads.', 'ตรวจสอบไฟล์แล้ว ดูในรายการดาวน์โหลด')
  } catch {
    note.textContent = t('Could not verify the file. Retry later.', 'ตรวจไฟล์ไม่สำเร็จ กรุณาลองใหม่ภายหลัง')
  } finally {
    button.disabled = !meState?.accounts?.some(a => a.ea_allowed)
  }
}

$('#copyKeyBtn').onclick = async () => {
  const txt = $('#newKeyValue').textContent
  if (!txt) return
  try {
    await navigator.clipboard.writeText(txt)
    $('#copyKeyBtn').textContent = t('Copied!', 'คัดลอกแล้ว!')
  } catch { /* fallback: selectable code block */ }
}

function showCodeEntry(verify, focus = true) {
  const request = $('#otpRequestForm')
  const check = $('#otpVerifyForm')
  if (verify && !check.elements.email.value) check.elements.email.value = request.elements.email.value.trim()
  request.hidden = verify
  check.hidden = !verify
  if (!focus) return
  if (!verify) {
    check.reset()
    $('#otpVerifyMsg').textContent = $('#otpRequestMsg').textContent = ''
    request.elements.email.focus()
  } else {
    (check.elements.email.value ? check.elements.code : check.elements.email).focus()
  }
}
$('#haveCode').onclick = () => showCodeEntry(true)
$('#newCode').onclick = () => showCodeEntry(false)

$('#otpRequestForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  const email = String(f.get('email') || '').trim()
  $('#haveCode').disabled = $('#otpSendBtn').disabled = true
  $('#otpRequestMsg').textContent = t('Sending code…', 'กำลังส่งรหัส…')
  try {
    const r = await fetch('/api/auth/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        intent: entryMode,
        goal,
        utm_source: referralSource,
        terms_accepted: f.get('terms') === 'on',
        newsletter_opt_in: f.get('newsletter') === 'on',
        marketing_opt_in: f.get('marketing') === 'on',
        lang: currentLang(),
      }),
    })
    const d = await r.json()
    if (r.ok && d.ok) {
      waitingForEmail = Boolean(d.sent)
      if (d.sent) {
        rememberPick()
        $('#otpVerifyForm').elements.email.value = email
        $('#otpVerifyMsg').textContent = ''
        showCodeEntry(true)
      }
      $('#otpRequestMsg').textContent = d.sent
        ? t('Sent! Check your inbox for the 6-digit OTP or Magic Link.', 'ส่งสำเร็จ! กรุณาตรวจอีเมลเพื่อดูรหัส OTP 6 หลักหรือ Magic Link')
        : t('Email could not be sent. Please try again later.', 'ยังส่งอีเมลไม่ได้ กรุณาลองใหม่ภายหลัง')
    } else {
      $('#otpRequestMsg').textContent = r.status === 429 ? t('Try again later.') : t('Could not send code.', 'ส่งรหัสไม่สำเร็จ')
    }
  } catch {
    $('#otpRequestMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#haveCode').disabled = $('#otpSendBtn').disabled = false
  }
}

$('#otpVerifyForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#newCode').disabled = $('#otpVerifyBtn').disabled = true
  $('#otpVerifyMsg').textContent = t('Verifying…', 'กำลังตรวจสอบ…')
  try {
    const r = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(f.get('email') || '').trim(),
        code: String(f.get('code') || '').trim(),
      }),
    })
    const d = await r.json()
    if (r.ok && d.ok) {
      e.target.reset()
      $('#otpRequestForm').reset()
      $('#otpVerifyMsg').textContent = ''
      await loadMe()
      if (meState?.authenticated && location.hash === '#portal') goToPanel(memberPanel())
    } else if (d.error === 'member_missing') {
      waitingForEmail = false
      $('#otpVerifyBtn').disabled = false
      $('#otpRequestForm').elements.email.value = f.get('email')
      chooseEntry('join')
      showCodeEntry(false)
      $('#otpRequestMsg').textContent = t('No account was found for this email. Create a free account to continue.')
    } else {
      $('#otpVerifyMsg').textContent = r.status === 429 ? t('Try again later.') : t('Invalid or expired code.', 'รหัสไม่ถูกต้องหรือหมดอายุ')
    }
  } catch {
    $('#otpVerifyMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#newCode').disabled = $('#otpVerifyBtn').disabled = false
  }
}

$('#verifyAccountForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#verifySubmitBtn').disabled = true
  $('#verifyMsg').textContent = t('Running 3-layer Auto-Approve check…', 'กำลังตรวจ Auto-Approve 3 ชั้น (IB + ยอดฝาก)…')
  try {
    const r = await fetch('/api/copier/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exness_login: String(f.get('exness_login') || '').trim(),
        service_path: String(f.get('service_path') || 'mt5_vps_ea'),
        account_type: String(f.get('account_type') || 'cent'),
        consent: f.get('consent') === 'on',
      }),
    })
    const d = await r.json()
    if (r.ok && d.ok) {
      if (d.license_key) showIssuedKey(d.license_key, d.account)
      $('#verifyMsg').textContent = ''
      $('#actionNotice').textContent = d.account?.approved ? t('Account approved.', 'อนุมัติบัญชีแล้ว')
        : t('Account submitted for review.', 'ส่งข้อมูลเพื่อตรวจสอบแล้ว')
      addingAccount = false
      e.target.elements.exness_login.value = ''
      e.target.elements.consent.checked = false
      await loadMe()
      showEnrollment(!!meState?.accounts?.length)
      if (!d.license_key) $('#accountsList').scrollIntoView({ block: 'center' })
    } else {
      $('#verifyMsg').textContent = friendlyError(d)
    }
  } catch {
    $('#verifyMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#verifySubmitBtn').disabled = false
  }
}

const authReason = new URL(location.href).searchParams.get('auth')
if (authReason === 'member_missing') {
  chooseEntry('join')
  $('#otpRequestMsg').textContent = t('No account was found for this email. Create a free account to continue.')
} else if (['invalid', 'expired'].includes(authReason)) {
  $('#otpRequestMsg').textContent = t('Link invalid or expired. Request a new code.')
}

$('#logoutBtn').onclick = async () => {
  await fetch('/api/auth/logout', { method: 'POST' })
  $('#newKeyBanner').hidden = true
  $('#newKeyValue').textContent = ''
  await loadMe()
}

$('#eraseBtn').onclick = async () => {
  if (!confirm(t('Delete your member profile, linked accounts, and revoke all License Keys?', 'ลบโปรไฟล์สมาชิก บัญชีที่ผูกไว้ และยกเลิก License Key ทั้งหมดหรือไม่?'))) return
  await fetch('/api/copier/erase', { method: 'POST' })
  $('#newKeyBanner').hidden = true
  $('#newKeyValue').textContent = ''
  await loadMe()
}

// Initial sizing changes as scores and locale arrive above the portal.
// Realign a sign-in link once, unless the visitor has started interacting.
const panelAnchors = ['#portal', '#myTrial', '#accountsList', '#linkStep', '#vps-list']
const initialAnchor = location.hash
const portalLink = panelAnchors.includes(initialAnchor)
const landingLink = ['#standings','#systems','#highlights','#live-feed','#capitalSimulator','#ea-guide','#register-exness','#cent-table','#faq','#arena-ea','#exness-copy'].includes(initialAnchor)
if (initialAnchor === '#ea-guide') $('.eaGuide').open = true
const anchorGuard = new window.AbortController()
if (location.hash === '#trialTitle' || location.hash === '#trial') $('#trialDetails').open = true
if (portalLink || landingLink) {
  for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
    document.addEventListener(event, () => anchorGuard.abort(), { once:true, passive:true, signal:anchorGuard.signal })
  }
}
const languageReady = startLanguage(() => {
  const prefix = currentLang() === 'th' ? '/th/' : '/'
  for (const link of $$('[data-rules]')) link.href = prefix + 'methodology'
  $('[data-replay]').href = prefix + 'replay'
  clipRail.localize()
  renderStandings()
  renderMaster()
  renderFeed()
  renderPortal()
})

Promise.allSettled([languageReady, loadScores(), loadTelemetry(), loadMe()]).then(() => {
  if (portalLink && !anchorGuard.signal.aborted && panelAnchors.includes(location.hash)) {
    const target = meState?.authenticated && !$(location.hash).hidden ? location.hash : '#portal'
    $(target).scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }
  if (landingLink && !anchorGuard.signal.aborted && initialAnchor === location.hash && !$(initialAnchor).hidden) {
    $(initialAnchor).scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  anchorGuard.abort()
})
setInterval(loadScores, 30000)
setInterval(loadTelemetry, 20000)

setInterval(() => {
  if (document.hidden) return
  if (readyScores(scores)) $('#health').textContent = feedTime(scores.stamp, true)
  if (liveResult(telData)) $('#masterStatus').textContent = feedTime(lastMasterTime, true)
}, 10000)
