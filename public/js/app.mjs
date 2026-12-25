import { landingSource } from './campaigns.mjs?v=2.9.0'
import { cash, current, escapeHtml, teams } from './core.mjs'
import { currentLang, startLanguage, t } from './language.mjs?v=2.10.0'
import { renderJourney, renderConnection, accountCard, friendlyError } from './portal.mjs?v=2.10.0'
import { createTrial } from './trial.mjs?v=2.10.0'
import { liveResult, equityWindow, plotEquity, freshnessMs, capitalSimulations } from './master-results.mjs?v=2.10.0'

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
let meState = null
let entryMode = 'sign_in'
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

function buildLineChartSvg(series, startVal = 10000) {
  const valid = series.filter((s) => Array.isArray(s.values) && s.values.length >= 2)
  if (!valid.length) return `<p class="tiny mutedChart">${t('Waiting for enough history points to plot.', 'กำลังรอข้อมูลย้อนหลังเพิ่มเติมเพื่อสร้างกราฟ')}</p>`
  const W = 620
  const H = 240
  const P = 34
  const allVals = valid.flatMap((s) => s.values)
  const minV = Math.min(...allVals, startVal)
  const maxV = Math.max(...allVals, startVal)
  const span = Math.max(maxV - minV, 1)
  const maxLen = Math.max(...valid.map((s) => s.values.length))
  const sx = (i, len) => P + (i / Math.max(len - 1, maxLen - 1, 1)) * (W - P * 2)
  const sy = (v) => H - P - ((v - minV) / span) * (H - P * 2)
  const baseLineY = sy(startVal)

  const paths = valid
    .map((s) => {
      const pts = s.values.map((v, i) => `${sx(i, s.values.length).toFixed(1)},${sy(v).toFixed(1)}`).join(' ')
      return `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" points="${pts}"/>`
    })
    .join('')

  return `<svg viewBox="0 0 ${W} ${H}" class="eqSvg" role="img" aria-label="${t('Equity curve')}">
    <line x1="${P}" y1="${baseLineY.toFixed(1)}" x2="${W - P}" y2="${baseLineY.toFixed(1)}" stroke="#30445e" stroke-dasharray="4 4" stroke-width="1"/>
    ${paths}
    <text x="${P}" y="16" fill="#a5b2c7" font-size="11">${cash(maxV, false)}</text>
    <text x="${P}" y="${H - 8}" fill="#a5b2c7" font-size="11">${cash(minV, false)}</text>
  </svg>`
}

function renderStandings() {
  const fresh = current(scores?.stamp)
  $('#health').classList.toggle('on', fresh)
  $('#health').textContent = fresh
    ? new Date(scores.stamp).toISOString().slice(11, 19) + t(' UTC · DEMO', ' UTC · บัญชีทดลอง')
    : t('Feed paused', 'รอข้อมูลล่าสุด')

  if (!fresh || !scores?.rows?.length) {
    $('#teams').innerHTML = `<div class="panel muted">${t('Waiting for fresh 4-AI Arena data. Zero fabricated values.', 'กำลังรอข้อมูลสดจากสนามแข่ง 4 AI (ไม่แสดงตัวเลขจำลอง)')}</div>`
  } else {
    $('#teams').innerHTML = scores.rows
      .map(
        (r) => `<article class="panel standingRow ${r.activeCopy ? 'activeCopy' : ''}" style="--c:${teams[r.id].color}">
          <div class="rankCol">#${r.rank}</div>
          <div class="teamCol">${mark(r.id)}<div><h3>${escapeHtml(r.id)} ${r.activeCopy ? `<span class="badge copyTag">${t('Top 2')}</span>` : ''}</h3><small>${t('Team', 'ทีม')} ${escapeHtml(teams[r.id].host)} · ${eventLabel(r.action)}</small></div></div>
          <div><small>${t('Trading P&L', 'กำไรขาดทุน')}</small><strong class="${r.gross >= 0 ? 'up' : 'down'}">${cash(r.gross)}</strong></div>
          <div><small>${t('API Cost', 'ค่า API')}</small><strong>${cash(r.cost, false, 4)}</strong></div>
          <div><small>${t('Win / PF', 'ชนะ / PF')}</small><strong>${r.winRate !== null ? r.winRate + '%' : '—'} · ${r.profitFactor ?? '—'}</strong></div>
          <div class="total"><small>${t('Net after API', 'สุทธิหลังหัก API')}</small><strong class="${r.net >= 0 ? 'up' : 'down'}">${cash(r.net)}</strong></div>
        </article>`,
      )
      .join('')
  }
}

function equityChart(points, mini = false) {
  if (points.length < 2) return mini ? '' : `<p class="tiny mutedChart">${t('Waiting for enough history points to plot.')}</p>`
  const [w, h] = mini ? [162, 44] : [526, 154]
  const id = mini ? 'sparkFill' : 'equityFill'
  const line = plotEquity(points, w, h)
  const last = line.slice(line.lastIndexOf(',') + 1)
  const utc = stamp => new Date(stamp).toISOString().slice(11, 16)
  const values = points.map(p => p.value)
  const high = Math.max(...values)
  const low = Math.min(...values)
  const pad = Math.max(0, (0.1 - (high - low)) / 2)
  const label = `${t('Equity (USD)')} · ${utc(points[0].time)} UTC ${cash(values[0], false)} → ${utc(points.at(-1).time)} UTC ${cash(values.at(-1), false)}`
  return `<svg viewBox="${mini ? '-4 -5 172 55' : '-78 -17 620 205'}" class="masterSvg" role="img" aria-label="${escapeHtml(label)}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </linearGradient></defs>
    ${mini ? '' : `<g fill="#bdcce1" stroke="none" font-size="14">
      <text x="-10" y="5" text-anchor="end">${cash(high+pad, false)}</text>
      <text x="-10" y="${h}" text-anchor="end">${cash(low-pad, false)}</text>
      <text x="0" y="${h+28}">${utc(points[0].time)} UTC</text>
      <text x="${w}" y="${h+28}" text-anchor="end">${utc(points.at(-1).time)} UTC</text></g>`}
    <path d="M0 0H${w} M0 ${h/2}H${w} M0 ${h}H${w}" stroke="#324760" stroke-width="1" stroke-dasharray="3 5"/>
    <polygon points="0,${h} ${line} ${w},${h}" fill="url(#${id})" stroke="none"/>
    <polyline points="${line}" stroke-width="${mini ? 1.7 : 2.5}" />
    <circle cx="${w}" cy="${last}" r="3.5" fill="currentColor" stroke="none"/>
  </svg>`
}

function pnlBlock({ cumulative, amount, pct }, simulated = false) {
  const sign = n => n > 0 ? ' up' : n < 0 ? ' down' : ''
  const label = simulated ? t('Simulated cumulative P&L') : t('Cumulative P&L')
  const percent = (pct > 0 ? '+' : '') + pct.toFixed(2) + '%'
  const daily = amount === null ? percent : cash(amount) + ' · ' + percent
  let total = `<div class="pnlPending">${escapeHtml(t('Awaiting verified history'))}</div>`
  if (cumulative) {
    const date = new Intl.DateTimeFormat(currentLang(), {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC', calendar: 'gregory',
    }).format(cumulative.since)
    total = `<strong class="totalPnl${sign(cumulative.amount)}">${cash(cumulative.amount)}</strong>
      <small class="pnlSince">${escapeHtml(t('Since'))} <time datetime="${new Date(cumulative.since).toISOString()}">${escapeHtml(date)}</time>
      · ${escapeHtml(t('Includes open P&L'))}</small>`
  }
  return `<small class="pnlTitle">${escapeHtml(label)}</small>${total}
    <div class="dailyLine"><small>${escapeHtml(t('Today’s P&L'))}</small>
    <strong class="dailyValue${sign(amount ?? pct)}">${escapeHtml(daily)}</strong></div>`
}

function renderMaster() {
  const result = liveResult(telData)
  renderCapitalSimulator(result)
  const stats = telData?.stats
  const hasEvent = Number.isFinite(Date.parse(stats?.last_signal_utc))
  $('#relayNote').textContent = !stats ? t('Relay data unavailable')
    : hasEvent ? t('Last trade event ') + new Date(stats.last_signal_utc).toLocaleString(currentLang())
      : t('No trade events received. Master status is separate.')
  $('#statMembers').textContent = String(stats?.active_members ?? '—')
  $('#statSignals').textContent = String(stats?.total_signals ?? '—')
  const availability = !result || !stats ? t('Signal availability unknown.')
    : !hasEvent ? t('No signals for members have arrived yet. Wait before depositing to copy trades.')
      : t('Trade events received. Confirm execution in your MT5 terminal.')
  for (const node of $$('#eaStatusNote,#handoffStatus,#copyReadiness')) node.textContent = availability
  $('#copyReadiness').classList.toggle('pending', !hasEvent || !result)
  $('#statsUpdated').textContent = Number.isFinite(Date.parse(stats?.last_hub_utc))
    ? new Date(stats.last_hub_utc).toISOString().slice(11, 19) + ' UTC'
    : t('Awaiting relay')

  clearTimeout(masterExpiry)
  $('#masterFigures').hidden = $('#centLabel').hidden = !result
  $('#masterWait').hidden = !!result
  $('#masterStatus').classList.toggle('current', !!result)
  if (!result) {
    $('#masterStatus').textContent = t('Feed paused')
    for (const el of $$('#masterPnl,#realEquity,#realOpen,#masterTop2,#spark')) el.replaceChildren()
    return
  }
  const { stamp, cumulative, equity, positions, pair } = result
  masterExpiry = setTimeout(() => {
    renderMaster()
    if (activeFeed === 'master') renderFeed()
  }, Math.max(1, Math.min(stamp, cumulative?.checked ?? stamp) + freshnessMs - Date.now() + 1))
  // The performance reader and the ordinary account updates tick independently.
  $('#masterStatus').textContent = new Date(cumulative?.checked ?? stamp).toISOString().slice(11, 19) + ' UTC'
  $('#masterPnl').innerHTML = pnlBlock(result)
  $('#realEquity').textContent = cash(equity, false)
  $('#realOpen').textContent = String(positions ?? '—')
  $('#masterTop2').innerHTML = pair.length ? pair.map(id => `<span>${mark(id)}${id}</span>`).join('') : '—'
  $('#spark').innerHTML = equityChart(equityWindow(telData.history, result), true)
}

function renderCapitalSimulator(result) {
  const section = $('#capitalSimulator')
  const grid = $('#simCards')
  if (!section || !grid) return
  const sim = capitalSimulations(result)
  section.hidden = !sim
  if (!sim) {
    $('#simBaselineEquity').textContent = ''
    grid.replaceChildren()
    return
  }
  $('#simBaselineEquity').textContent = cash(sim.actualEquity, false)
  const pairHtml = sim.pair.length ? sim.pair.map(id => `<span translate="no" class="notranslate">${mark(id)}${escapeHtml(id)}</span>`).join('') : '—'
  const posText = String(sim.positions ?? '—')
  const labelMap = {
    10: 'Simulated 10×',
    100: 'Simulated 100×',
    1000: 'Simulated 1,000×',
  }
  grid.innerHTML = sim.tiers.map(tier => {
    const title = t(labelMap[tier.scale] || `Simulated ${tier.scale}×`)
    return `<article class="simCard" data-scale="${tier.scale}">
      <div class="proofHead">
        <strong class="simCardTitle">${escapeHtml(title)}</strong>
        <span class="badge simBadge">${escapeHtml(t('Simulation'))}</span>
      </div>
      <div class="pnlResult"><div>${pnlBlock({ ...tier, pct: sim.pct }, true)}</div></div>
      <div class="accountLine">
        <div><small>${escapeHtml(t('Simulated equity (USD)'))}</small><strong>${escapeHtml(cash(tier.equity, false))}</strong></div>
        <div><small>${escapeHtml(t('Open Trades'))}</small><strong>${escapeHtml(posText)}</strong></div>
        <div><small>${escapeHtml(t('Teams followed'))}</small><strong class="simTop2">${pairHtml}</strong></div>
      </div>
    </article>`
  }).join('')
}

function renderFeed() {
  $$('.tabBtn').forEach((b) => {
    const on = b.dataset.feed === activeFeed
    b.classList.toggle('active', on)
    b.setAttribute('aria-selected', String(on))
  })
  $('.statsStrip').hidden = activeFeed !== 'master'
  if (activeFeed === 'master') {
    const result = liveResult(telData)
    $('#chartCaption').textContent = result ? t('Master Live Equity (Real Cent · USD)') : t('Equity (USD)')
    $('#feedCaption').textContent = t('Master Live Relay Summary')
    $('#equityChart').innerHTML = equityChart(equityWindow(telData?.history, result))
    $('#killFeedBody').textContent = result
      ? t('Equity includes open positions. The chart covers only the times shown. Your results can differ.')
      : t('Waiting for fresh results')
    return
  }

  $('#chartCaption').textContent = t('Demo Arena Equity (USD · $10,000 start)', 'กราฟ Equity ทีม Demo (เริ่ม $10,000)')
  $('#feedCaption').textContent = t('Latest AI Decisions & Trades', 'การตัดสินใจ AI และไม้ล่าสุด')
  if (!scores?.rows?.length) {
    $('#equityChart').innerHTML = `<p class="tiny mutedChart">${t('Waiting for feed…', 'กำลังรอข้อมูลสด…')}</p>`
    $('#killFeedBody').innerHTML = ''
    return
  }
  const series = scores.rows.map((r) => ({ color: teams[r.id].color, values: r.history }))
  $('#equityChart').innerHTML = buildLineChartSvg(series, 10000)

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
  $('#entryTitle').textContent = login ? t('Member sign-in') : t('Create an AI Arena account')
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
$('#trialJoin').onclick = () => chooseEntry('join')
for (const link of $$('[data-member-entry],#heroMember')) {
  link.addEventListener('click', () => chooseEntry('sign_in'))
}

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

async function loadScores() {
  try {
    const r = await fetch('/api/scores', { signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    scores = await r.json()
  } catch {
    scores = null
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
      entryMode = 'sign_in'
      showCodeEntry(false, false)
      $('#otpVerifyForm').reset()
      $('#otpRequestForm').reset()
      $('#otpRequestMsg').textContent = ''
      $('#otpVerifyMsg').textContent = ''
    }
    meState = next
    if (change) renderPortal()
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
$('[data-choose-ea]').onclick = () => {
  if (meState?.accounts?.length && !meState.accounts.some(a => a.ea_allowed)) {
    addingAccount = true
    showEnrollment(true)
  }
  $('#verifyAccountForm').elements.service_path.value = 'mt5_vps_ea'
  renderConnection(meState?.config || {}, meState?.accounts || [])
}
$('#copyStrategyBtn').onclick = () => {
  if (!meState?.config?.copyEnrollmentOpen) return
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
    renderFeed()
  }
})

$$('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()))
$$('.watch').forEach((btn) => {
  btn.onclick = () => {
    const frame = document.createElement('iframe')
    frame.src = 'https://www.youtube-nocookie.com/embed/4cNRzbFPfe4?autoplay=1&playsinline=1&rel=0'
    frame.title = t('Watch Live (YouTube)')
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    $('#player').replaceChildren(frame)
    $('#video').showModal()
  }
})
$('#video').addEventListener('close', () => {
  if (!$('#video').open) $('#player').replaceChildren()
})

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
$('#registeredLink').onclick = () => $('#access').close()
$('#masterTrend').onclick = () => {
  activeFeed = 'master'
  renderFeed()
}
$('a[href="#trialTitle"]').onclick = () => { $('#trialDetails').open = true }
$('#handoff').onsubmit = () => {
  $('#access').close()
  // Only live applicants need to return to the portal to link MT5.
  if ($('#handoffPath').value !== 'exness_demo') location.hash = 'portal'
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
      if (meState?.authenticated) $('#portal').scrollIntoView?.({ block: 'start' })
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
const portalLink = location.hash === '#portal' || location.hash === '#myTrial'
const anchorGuard = new window.AbortController()
if (location.hash === '#trialTitle' || location.hash === '#trial') $('#trialDetails').open = true
if (portalLink) {
  for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
    document.addEventListener(event, () => anchorGuard.abort(), { once:true, passive:true, signal:anchorGuard.signal })
  }
}
const languageReady = startLanguage(() => {
  renderStandings()
  renderMaster()
  renderFeed()
  renderPortal()
})

Promise.allSettled([languageReady, loadScores(), loadTelemetry(), loadMe()]).then(() => {
  if (portalLink && !anchorGuard.signal.aborted && ['#portal','#myTrial'].includes(location.hash)) {
    const target = location.hash === '#myTrial' && meState?.authenticated ? '#myTrial' : '#portal'
    $(target).scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }
  anchorGuard.abort()
})
setInterval(loadScores, 30000)
setInterval(loadTelemetry, 20000)
