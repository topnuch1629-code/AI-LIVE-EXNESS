import { cash, current, escapeHtml, teams } from './core.mjs'
import { currentLang, startLanguage, t } from './language.mjs'

const $ = (s) => document.querySelector(s)
const $$ = (s) => document.querySelectorAll(s)
const mark = (name) => `<img alt="" width="32" height="32" src="/assets/team-${encodeURIComponent(name)}.png">`

$('#hosts').innerHTML = Object.keys(teams)
  .map((n) => `<span class="identity" style="--c:${teams[n].color}">${mark(n)}<span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`)
  .join('')

let scores = null
let telData = null
let meState = null
let activeFeed = 'demo'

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

  return `<svg viewBox="0 0 ${W} ${H}" class="eqSvg" role="img" aria-label="Equity curve">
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
          <div class="teamCol">${mark(r.id)}<div><h3>${escapeHtml(r.id)} ${r.activeCopy ? `<span class="badge copyTag">ACTIVE COPY</span>` : ''}</h3><small>${t('Team', 'ทีม')} ${escapeHtml(teams[r.id].host)} · ${escapeHtml(r.action)}</small></div></div>
          <div><small>${t('Trading P&L', 'กำไรขาดทุน')}</small><strong class="${r.gross >= 0 ? 'up' : 'down'}">${cash(r.gross)}</strong></div>
          <div><small>${t('API Cost', 'ค่า API')}</small><strong>${cash(r.cost, false, 4)}</strong></div>
          <div><small>${t('Win / PF', 'ชนะ / PF')}</small><strong>${r.winRate !== null ? r.winRate + '%' : '—'} · ${r.profitFactor ?? '—'}</strong></div>
          <div class="total"><small>${t('Net after API', 'สุทธิหลังหัก API')}</small><strong class="${r.net >= 0 ? 'up' : 'down'}">${cash(r.net)}</strong></div>
        </article>`,
      )
      .join('')
  }
}

function renderMaster() {
  const tel = telData?.telemetry
  const stats = telData?.stats || { active_members: 0, total_signals: 0, last_hub_utc: null }
  $('#statMembers').textContent = String(stats.active_members || 0)
  $('#statSignals').textContent = String(stats.total_signals || 0)
  $('#statsUpdated').textContent = stats.last_hub_utc
    ? new Date(stats.last_hub_utc).toISOString().slice(11, 19) + ' UTC'
    : t('Awaiting relay', 'รอ Relay ส่งข้อมูล')

  if (!tel) {
    $('#masterStatus').textContent = t('Awaiting relay push', 'รอ VPS ส่ง Telemetry')
    $('#masterTop2').textContent = t('Active Copy: Strict Top-2', 'Active Copy: อันดับ 1–2')
    return
  }
  $('#masterStatus').textContent = (telData.online ? 'ONLINE · ' : 'STALE · ') + new Date(tel.updated_utc).toISOString().slice(11, 19) + ' UTC'
  $('#masterTop2').textContent = t('Active Copy: ', 'กำลังคัดลอก: ') + (tel.active_top2?.length ? tel.active_top2.join(' + ') : '—')
  const pnlCls = tel.daily_pnl_pct >= 0 ? 'up' : 'down'
  $('#masterMetrics').innerHTML = `
    <div><small>Equity (USD)</small><strong>${cash(tel.equity_usd, false)}</strong></div>
    <div><small>${t('Today P&L', 'วันนี้ P&L')}</small><strong class="${pnlCls}">${tel.daily_pnl_pct >= 0 ? '+' : ''}${tel.daily_pnl_pct.toFixed(2)}%</strong></div>
    <div><small>${t('Open Trades', 'ไม้ที่เปิด')}</small><strong>${tel.open_positions_count}</strong></div>
    <div><small>${t('Daily Guard', 'กันขาดทุน')}</small><strong>-${tel.max_daily_loss_pct}%/${t('day', 'วัน')}</strong></div>
  `
}

function renderFeed() {
  $$('.tabBtn').forEach((b) => {
    const on = b.dataset.feed === activeFeed
    b.classList.toggle('active', on)
    b.setAttribute('aria-selected', String(on))
  })
  if (activeFeed === 'master') {
    $('#chartCaption').textContent = t('Master Live Equity (Real Cent · USD)', 'กราฟ Equity ของ Master Live (บัญชีจริง Cent · USD)')
    $('#feedCaption').textContent = t('Master Live Relay Summary', 'สรุป Telemetry ล่าสุดจาก Master Live')
    const hist = telData?.history || []
    const pts = hist.map((h) => Number(h.equity_usd))
    const base = pts[0] ?? 100
    $('#equityChart').innerHTML = buildLineChartSvg([{ color: '#46e8b6', values: pts }], base)
    const tel = telData?.telemetry
    $('#killFeedBody').innerHTML = tel
      ? `<div class="feedItem"><strong>${escapeHtml(tel.account_label)}</strong><span>${t('Mode', 'โหมด')}: ${escapeHtml(tel.copier_mode)} · ${t('Multiplier', 'ตัวคูณ')}: ${tel.equity_multiplier}× · ${t('Open', 'เปิด')}: ${tel.open_positions_count}</span><small>${t('Updated', 'อัปเดต')}: ${escapeHtml(tel.updated_utc)}</small></div>
         <p class="tiny mutedChart">${t('Individual client logins and secrets are never transmitted or shown publicly.', 'ไม่มีการส่งหรือเปิดเผยเลขบัญชี/รหัสผ่านบนหน้าสาธารณะ')}</p>`
      : `<p class="tiny mutedChart">${t('Master Live history begins recording once relay_pusher.py connects from the VPS.', 'กราฟ Master Live จะเริ่มบันทึกจากข้อมูลจริงทันทีที่เชื่อมต่อ relay_pusher.py')}</p>`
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
        <div class="feedTop"><strong>#${r.rank} ${escapeHtml(r.id)} (${escapeHtml(r.action)})</strong><span class="${r.net >= 0 ? 'up' : 'down'}">${cash(r.net)}</span></div>
        <small>${escapeHtml(r.positionText)}</small>
        <p>${escapeHtml(r.rationale || t('Scanning market structure…', 'กำลังวิเคราะห์โครงสร้างตลาด…'))}</p>
      </div>`,
    )
    .join('')

  const tradesHtml = (scores.recentTrades || [])
    .slice(0, 5)
    .map(
      (tr) => `<div class="tradeChip">
        <span>${escapeHtml(tr.provider || 'AI')} · <strong>${escapeHtml(tr.symbol)}</strong> ${escapeHtml(tr.side)} ${tr.volume}L</span>
        <span class="${tr.pnl >= 0 ? 'up' : 'down'}">${cash(tr.pnl)} <small>${escapeHtml(tr.outcome)}</small></span>
      </div>`,
    )
    .join('')

  $('#killFeedBody').innerHTML = rationaleHtml + (tradesHtml ? `<div class="tradeList">${tradesHtml}</div>` : '')
}

function statusLabel(st) {
  const map = {
    active: t('Active · Approved', 'อนุมัติแล้ว · ใช้งานได้'),
    pending_deposit: t('Waiting deposit >= $100 (auto-recheck active)', 'รอยืนยันยอดฝาก >= $100 (ระบบเช็กซ้ำอัตโนมัติ)'),
    pending_ib: t('IB match pending (auto-recheck active)', 'รอรายงาน IB อัปเดต (ระบบเช็กซ้ำอัตโนมัติ)'),
    pending_verification: t('Queued for verification (Fallback Queue)', 'อยู่ในคิวตรวจสอบ (Fallback Queue)'),
    suspended: t('Suspended', 'ระงับชั่วคราว'),
    declined: t('Declined', 'ไม่ผ่านการตรวจสอบ'),
  }
  return map[st] || st
}

function renderPortal() {
  const cfg = meState?.config || {}
  const partnerReady = cfg.partnerConfigured === true
  $('#allowed').hidden = !partnerReady
  $('#accessError').hidden = partnerReady

  if (cfg.copyStrategyConfigured && cfg.copyStrategyUrl) {
    const a = $('#copyStrategyBtn')
    a.href = cfg.copyStrategyUrl
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.textContent = t('Open Exness Copy Trade ↗', 'เปิด Exness Copy Trade ↗')
    $('#copyStrategyNote').textContent = t('Direct Exness Copy Trade link is live.', 'ลิงก์ Exness Copy Trade พร้อมใช้งานแล้ว')
  }

  const signedIn = meState?.authenticated === true
  $('#portalAuth').hidden = signedIn
  $('#portalMember').hidden = !signedIn
  if (!signedIn) return

  $('#memberEmail').textContent = meState.member?.email || ''
  const accounts = meState.accounts || []
  const hasActive = accounts.some((a) => a.status === 'active')
  $('#downloadEaBtn').disabled = !hasActive
  $('#downloadEaBtn').classList.toggle('gold', hasActive)
  $('#downloadEaBtn').textContent = hasActive
    ? t('Download AIArenaCopier.ex5 ↓', 'ดาวน์โหลด AIArenaCopier.ex5 ↓')
    : t('Approve to download .ex5', 'รอการอนุมัติก่อนดาวน์โหลด .ex5')

  if (!accounts.length) {
    $('#accountsList').innerHTML = `<div class="panel muted">${t('No Exness account linked yet. Enter your MT5 login number in Step 02 above.', 'ยังไม่ได้ผูกบัญชี Exness กรุณากรอกเลขบัญชี MT5 ในขั้นที่ 02 ด้านบน')}</div>`
    return
  }

  $('#accountsList').innerHTML = accounts
    .map((a) => {
      const active = a.status === 'active'
      const eaBadge = a.ea_connected
        ? `<span class="badge mintBadge">EA Connected</span>`
        : `<span class="badge warnBadge">${t('EA Offline', 'EA ยังไม่เชื่อมต่อ')}</span>`
      const keyTxt = a.has_license_key
        ? `${t('Key ends with', 'คีย์ลงท้าย')}: ••••${escapeHtml(a.key_hint || '')}`
        : t('No key issued yet — click Generate Key', 'ยังไม่ได้สร้างคีย์ — กดปุ่มสร้างคีย์')
      return `<article class="panel accCard">
        <div class="proofHead">
          <strong>MT5 #${escapeHtml(a.exness_login)} · ${escapeHtml(a.account_type.toUpperCase())}</strong>
          <span class="badge ${active ? 'mintBadge' : 'warnBadge'}">${escapeHtml(statusLabel(a.status))}</span>
        </div>
        <div class="accMeta">
          <span>${t('Option', 'ระบบ')}: <strong>${a.service_path === 'exness_copy' ? 'Exness Copy Trade' : 'MT5 + VPS EA'}</strong></span>
          <span>IB: <strong>${a.ib_verified ? 'Verified' : 'Pending'}</strong></span>
          <span>API Dep: <strong>${cash(a.api_deposit_usd, false)}</strong></span>
          <span>Postback Dep: <strong>${cash(a.postback_deposit_usd, false)}</strong></span>
          <span>${t('Checks', 'จำนวนครั้งตรวจ')}: <strong>${a.verify_attempts}</strong></span>
          ${active ? eaBadge : ''}
        </div>
        <div class="accActions">
          ${
            active
              ? `<span class="tiny">${keyTxt}</span>
                 <button type="button" class="btn gold sm" data-rotate="${a.id}">${a.has_license_key ? t('Rotate Key', 'สร้างคีย์ใหม่') : t('Generate License Key', 'สร้าง License Key')}</button>`
              : `<button type="button" class="btn ghost sm" data-recheck="${a.id}">${t('Recheck Now', 'ตรวจสอบอีกครั้ง')}</button>
                 <span class="tiny">${a.next_check_at ? t('Auto-recheck scheduled', 'มีคิวตรวจซ้ำอัตโนมัติ') : t('Waiting manual review', 'รอแอดมินตรวจสอบ')}</span>`
          }
        </div>
      </article>`
    })
    .join('')

  $$('[data-recheck]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true
      $('#verifyMsg').textContent = t('Rechecking with Exness API + Postbacks…', 'กำลังตรวจสอบซ้ำผ่าน Exness API และ Postbacks…')
      try {
        const r = await fetch('/api/copier/recheck', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account_id: Number(btn.dataset.recheck) }),
        })
        const d = await r.json()
        if (d.license_key) showIssuedKey(d.license_key)
        $('#verifyMsg').textContent = d.ok ? statusLabel(d.account?.status) : d.message || t('Try again later', 'โปรดลองอีกครั้ง')
        await loadMe()
      } catch {
        $('#verifyMsg').textContent = t('Connection error', 'เชื่อมต่อไม่สำเร็จ')
      } finally {
        btn.disabled = false
      }
    }
  })

  $$('[data-rotate]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm(t('Issue a new License Key? Any previous key stops working immediately.', 'สร้าง License Key ใหม่หรือไม่? คีย์เดิมจะใช้งานไม่ได้ทันที'))) return
      btn.disabled = true
      try {
        const r = await fetch('/api/copier/license/rotate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account_id: Number(btn.dataset.rotate) }),
        })
        const d = await r.json()
        if (d.ok && d.license_key) showIssuedKey(d.license_key)
        await loadMe()
      } finally {
        btn.disabled = false
      }
    }
  })
}

function showIssuedKey(key) {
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

async function loadMe() {
  try {
    const r = await fetch('/api/me', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    meState = await r.json()
  } catch {
    meState = { authenticated: false, config: {} }
  }
  renderPortal()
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
    frame.title = 'AI Arena Live on YouTube'
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    $('#player').replaceChildren(frame)
    $('#video').showModal()
  }
})
$('#video').addEventListener('close', () => $('#player').replaceChildren())

$('#eligibility').onchange = () => { $('#registerBtn').disabled = !$('#eligibility').checked }
$('#partnerOpen').onclick = () => {
  $('#eligibility').checked = false
  $('#registerBtn').disabled = true
  $('#handoffPath').value = 'mt5_vps_ea'
  $('#access').showModal()
}
$('#handoff').onsubmit = () => { $('#access').close() }

$('#copyKeyBtn').onclick = async () => {
  const txt = $('#newKeyValue').textContent
  if (!txt) return
  try {
    await navigator.clipboard.writeText(txt)
    $('#copyKeyBtn').textContent = t('Copied!', 'คัดลอกแล้ว!')
  } catch { /* fallback: selectable code block */ }
}

$('#otpRequestForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  const email = String(f.get('email') || '').trim()
  $('#otpSendBtn').disabled = true
  $('#otpRequestMsg').textContent = t('Sending code…', 'กำลังส่งรหัส…')
  try {
    const r = await fetch('/api/auth/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        terms_accepted: f.get('terms') === 'on',
        newsletter_opt_in: f.get('newsletter') === 'on',
        marketing_opt_in: f.get('marketing') === 'on',
        lang: currentLang(),
      }),
    })
    const d = await r.json()
    if (r.ok && d.ok) {
      $('#otpVerifyForm').elements.email.value = email
      $('#otpRequestMsg').textContent = d.sent
        ? t('Sent! Check your inbox for the 6-digit OTP or Magic Link.', 'ส่งสำเร็จ! กรุณาตรวจอีเมลเพื่อดูรหัส OTP 6 หลักหรือ Magic Link')
        : t('Code generated (email delivery provider not configured yet — ask admin).', 'สร้างรหัสแล้ว (ยังไม่ได้ตั้งค่าผู้ส่งอีเมล — กรุณาตั้งค่า RESEND_API_KEY)')
    } else {
      $('#otpRequestMsg').textContent = d.message || t('Could not send code.', 'ส่งรหัสไม่สำเร็จ')
    }
  } catch {
    $('#otpRequestMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#otpSendBtn').disabled = false
  }
}

$('#otpVerifyForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#otpVerifyBtn').disabled = true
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
    } else {
      $('#otpVerifyMsg').textContent = d.message || t('Invalid or expired code.', 'รหัสไม่ถูกต้องหรือหมดอายุ')
    }
  } catch {
    $('#otpVerifyMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#otpVerifyBtn').disabled = false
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
      if (d.license_key) showIssuedKey(d.license_key)
      $('#verifyMsg').textContent = statusLabel(d.account?.status)
      e.target.reset()
      await loadMe()
    } else {
      $('#verifyMsg').textContent = d.message || t('Could not verify account.', 'ไม่สามารถตรวจสอบบัญชีได้')
    }
  } catch {
    $('#verifyMsg').textContent = t('Connection error.', 'เชื่อมต่อไม่สำเร็จ')
  } finally {
    $('#verifySubmitBtn').disabled = false
  }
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

startLanguage(() => {
  renderStandings()
  renderMaster()
  renderFeed()
  renderPortal()
})

loadScores()
loadTelemetry()
loadMe()
setInterval(loadScores, 30000)
setInterval(loadTelemetry, 20000)
