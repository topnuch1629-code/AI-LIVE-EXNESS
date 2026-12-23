import { beginOwnerLogin, finishOwnerLogin } from './review-login.mjs?v=2.2.1'
import { cash, escapeHtml } from './core.mjs'

const $ = (s) => document.querySelector(s)
let authorization = ''
let snapshot = null
let generation = 0
let expiry

function lock(message = 'Locked.') {
  generation++
  clearTimeout(expiry)
  authorization = ''
  snapshot = null
  resetBatches()
  $('#owner').value = ''
  $('#eaFile').value = ''
  $('#loginPanel').hidden = false
  $('#googleOwner').disabled = false
  $('#load').disabled = false
  $('#ownerBar').hidden = true
  $('#adminBody').hidden = true
  $('#probeOut').hidden = true
  for (const id of ['probeOut', 'queue', 'configGrid', 'postbackBody', 'eaUploadMsg']) {
    document.getElementById(id).replaceChildren()
  }
  $('#info').textContent = message
}

window.addEventListener('pagehide', () => lock())
$('#logout').onclick = () => lock()
$('#googleOwner').onclick = () => {
  try {
    $('#googleOwner').disabled = true
    $('#info').textContent = 'Opening Google sign-in…'
    beginOwnerLogin(window)
  } catch {
    lock('Google sign-in could not start. Allow session storage and try again.')
  }
}

async function apiPost(data) {
  if (!authorization) throw Error('Locked')
  const current = generation
  const r = await fetch('/api/review', {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: authorization },
    body: JSON.stringify(data),
    cache: 'no-store',
  })
  if (current !== generation) throw Error('Locked')
  if (r.status === 401 || r.status === 403) {
    const identity = authorization.startsWith('Identity ')
    lock(identity ? 'Sign in with an authorized Google account.' : 'Check your owner key and try again.')
    throw Error('Sign-in required')
  }
  if (!r.ok) throw Error(`HTTP ${r.status}`)
  return r
}

function chip(label, ok) {
  return `<div class="cfgChip"><span class="badge ${ok ? 'mintBadge' : 'warnBadge'}">${ok ? 'READY' : 'PENDING'}</span><strong>${escapeHtml(label)}</strong></div>`
}

let batchVersion = 0
let nextCursor = null
let savingBatch = false
const selectedRequests = () => [...document.querySelectorAll('#batchRows input:checked')]

function resetBatches() {
  ++batchVersion
  nextCursor = null
  $('#batchRows').replaceChildren()
  $('#batchNote').textContent = ''
  $('#batchNext').hidden = true
  $('#batchState').value = 'waiting'
  $('#batchNumber').value = ''
}

function syncBatchControls() {
  const state = $('#batchState').value
  $('#batchLabel').textContent = state === 'waiting' ? 'เลขรอบที่จะจัด' : 'กรองเลขรอบ (เว้นว่างเพื่อดูทั้งหมด)'
  const none = !selectedRequests().length
  for (const id of ['batchAssign','batchRelease','batchComplete']) {
    const b = $('#' + id)
    b.hidden = state !== (id === 'batchAssign' ? 'waiting' : 'scheduled')
    b.disabled = savingBatch || none
  }
  for (const id of ['batchState','batchRefresh','batchNext','batchNumber']) $('#' + id).disabled = savingBatch
  $('#batchNext').hidden = !nextCursor
}

async function loadBatchPage(after = 0, feedback = '') {
  const version = ++batchVersion
  nextCursor = null
  const state = $('#batchState').value
  const input = $('#batchNumber')
  const batch = state === 'waiting' ? null : input.valueAsNumber || null
  const note = $('#batchNote')
  $('#batchRows').replaceChildren()
  syncBatchControls()
  if (state !== 'waiting' && !input.reportValidity()) return
  note.textContent = 'กำลังอ่านคิว…'
  try {
    const data = await (await apiPost({ action: 'vps-list', state, after, batch_no: batch })).json()
    if (version !== batchVersion || !authorization) return
    nextCursor = data.next
    note.textContent = feedback + (data.items.length ? `แสดง ${data.items.length} รายการ เรียงจากผู้ลงชื่อก่อน` : 'ไม่มีรายการในหน้านี้')
    $('#batchRows').innerHTML = data.items.map(row => {
      const check = state === 'completed' ? '' :
        `<input type="checkbox" value="${Number(row.id)}" data-round="${Number(row.batch_no)}">`
      const date = new Date(row.requested_at).toLocaleString('th-TH', {dateStyle:'short', timeStyle:'short'})
      return `<label class="batchLine"><span>${check}${escapeHtml(row.email)}</span>
        <small>${row.batch_no ? 'รอบ ' + Number(row.batch_no) + ' · ' : ''}${date}</small></label>`
    }).join('')
    syncBatchControls()
  } catch {
    if (version === batchVersion && authorization) note.textContent = 'โหลดคิวไม่ได้ กรุณาลองใหม่'
  }
}

async function saveBatch(to) {
  if (savingBatch || !authorization) return
  const rows = selectedRequests()
  if (!rows.length) return
  const batch = to === 'scheduled' ? $('#batchNumber').valueAsNumber : Number(rows[0].dataset.round)
  const note = $('#batchNote')
  if (!Number.isInteger(batch) || batch < 1 || batch > 999999) {
    note.textContent = 'กรอกเลขรอบเป็นจำนวนเต็ม 1 ถึง 999999'
    return
  }
  if (to !== 'scheduled' && rows.some(r => Number(r.dataset.round) !== batch)) {
    note.textContent = 'เลือกเฉพาะสมาชิกในรอบเดียวกัน'
    return
  }
  const verb = { scheduled:'จัดเข้ารอบ', waiting:'คืนเข้าคิวจากรอบ', completed:'ปิดงานจัดหาเครื่องรอบ' }[to]
  if (!confirm(`ยืนยัน${verb} ${batch} สำหรับ ${rows.length} คนที่เลือก?`)) return
  const active = generation
  savingBatch = true
  syncBatchControls()
  rows.forEach(el => { el.disabled = true })
  try {
    const data = await (await apiPost({ action:'vps-batch', checked:true, to, batch_no:batch,
      request_ids: rows.map(el => Number(el.value)) })).json()
    if (active === generation) await loadBatchPage(0, `บันทึกแล้ว ${data.count} รายการ · `)
  } catch {
    if (active === generation) await loadBatchPage(0, 'กรุณาตรวจคิวล่าสุดก่อนทำรายการซ้ำ · ')
  } finally {
    savingBatch = false
    syncBatchControls()
  }
}

$('#batchState').onchange = () => { $('#batchNumber').value = ''; loadBatchPage() }
$('#batchRows').onchange = syncBatchControls
$('#batchRefresh').onclick = () => loadBatchPage()
$('#batchNext').onclick = () => loadBatchPage(nextCursor)
$('#batchAssign').onclick = () => saveBatch('scheduled')
$('#batchRelease').onclick = () => saveBatch('waiting')
$('#batchComplete').onclick = () => saveBatch('completed')

function render() {
  if (!snapshot) return
  $('#loginPanel').hidden = true
  $('#ownerBar').hidden = false
  $('#adminBody').hidden = false

  const c = snapshot.config || {}
  $('#configGrid').innerHTML = [
    chip('Exness Partner Link', Boolean(c.destination)),
    chip('Exness Report API', c.exnessApiConfigured),
    chip('Postback Token', c.postbackConfigured),
    chip('Relay INGEST_SECRET', c.ingestConfigured),
    chip('Email Sender', c.mailConfigured),
    chip('Telegram Alert', c.telegramConfigured),
    chip('Copy Strategy URL', Boolean(c.copyStrategyUrl)),
    chip('New strategy enrollments', c.copyEnrollmentOpen === true),
    chip(`EA Binary (${c.eaSource || 'missing'})`, Boolean(c.eaUploaded)),
    chip(`Min Deposit $${c.minDepositUsd} · -${c.maxDailyLossPct}%/day`, true),
  ].join('')

  loadBatchPage()
  const accounts = snapshot.accounts || []
  $('#info').textContent = `Loaded ${accounts.length} account(s) · ${(snapshot.postbacks || []).length} recent postback event(s).`

  if (!accounts.length) {
    $('#queue').innerHTML = '<div class="panel muted">No copier accounts submitted yet.</div>'
  } else {
    $('#queue').innerHTML = accounts
      .map(
        (a) => `<article class="panel accCard" data-id="${a.id}">
          <div class="proofHead">
            <strong>#${a.id} · MT5 ${escapeHtml(a.exness_login)} (${escapeHtml(a.account_type)})</strong>
            <span class="badge ${a.status === 'active' ? 'mintBadge' : 'warnBadge'}">${escapeHtml(a.status)}</span>
          </div>
          <div class="accMeta">
            <span>Email: <strong>${escapeHtml(a.member_email)}</strong></span>
            <span>Path: <strong>${escapeHtml(a.service_path)}</strong></span>
            <span>aff_client: <strong>${escapeHtml(a.aff_client || '—')}</strong></span>
            <span>IB: <strong>${a.ib_verified ? 'YES' : 'NO'}</strong></span>
            <span>API Dep: <strong>${cash(a.api_deposit_usd, false)}</strong></span>
            <span>PB Dep: <strong>${cash(a.postback_deposit_usd, false)}</strong></span>
            <span>Attempts: <strong>${a.verify_attempts}</strong></span>
            <span>Err: <strong>${escapeHtml(a.last_verify_error || '—')}</strong></span>
            <span>VPS help: <strong>${escapeHtml(a.vps_setup || '—')}</strong></span>
            <span>EA Last Seen: <strong>${escapeHtml(a.last_seen_at || 'never')}</strong></span>
          </div>
          <label class="checkRow"><input type="checkbox" class="confirmChk"> <span>I confirm this action. For approval, I verified Cent, the partner and the minimum deposit in Exness.</span></label>
          <div class="barBtns">
            ${a.status === 'active' && a.vps_setup === 'requested' ? '<button type="button" class="btn gold sm" data-act="vps-assist" disabled>Start VPS support</button>' : ''}
            ${a.status === 'active' && a.vps_setup === 'assisting' ? '<button type="button" class="btn gold sm" data-act="vps-complete" disabled>Finish VPS support</button>' : ''}
            <button type="button" class="btn gold sm" data-act="approve"  disabled>Approve</button>
            <button type="button" class="btn ghost sm" data-act="recheck">Recheck API</button>
            <button type="button" class="btn ghost sm" data-act="suspend" disabled>Suspend</button>
            <button type="button" class="btn ghost sm" data-act="decline" disabled>Decline</button>
          </div>
        </article>`,
      )
      .join('')

    document.querySelectorAll('#queue article').forEach((card) => {
      const id = Number(card.dataset.id)
      const chk = card.querySelector('.confirmChk')
      const guarded = card.querySelectorAll('[data-act]:not([data-act="recheck"])')
      chk.onchange = () => guarded.forEach((b) => (b.disabled = !chk.checked))
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.onclick = async () => {
          const action = btn.dataset.act
          if (action !== 'recheck' && !chk.checked) return
          btn.disabled = true
          try {
            await apiPost({ action, account_id: id, checked: chk.checked, confirmCentAndDeposit: action === 'approve' && chk.checked })
            await load()
          } catch (err) {
            btn.disabled = false
            $('#info').textContent = `Action failed: ${err.message}`
          }
        }
      })
    })
  }

  const pbs = snapshot.postbacks || []
  $('#postbackBody').innerHTML = pbs.length
    ? pbs
        .map(
          (p) => `<tr>
            <td><code>${escapeHtml(p.event_id)}</code></td>
            <td>${escapeHtml(p.event_type)}</td>
            <td>${escapeHtml(p.aff_client || '—')}</td>
            <td>${escapeHtml(p.click_id || '—')}</td>
            <td>${cash(p.amount_usd, false)}</td>
            <td>${escapeHtml(p.received_at)}</td>
          </tr>`,
        )
        .join('')
    : '<tr><td colspan="6">No postback events yet.</td></tr>'
}

async function load(openBatches = false) {
  const current = generation
  try {
    const r = await apiPost({ action: 'list' })
    const data = await r.json()
    if (current !== generation) return
    snapshot = data
    render()
    if (openBatches) $('#vpsBatches').scrollIntoView?.({ block: 'start' })
  } catch {
    if (current === generation) lock('Could not load the console. Please try again.')
  }
}

function signIn(header) {
  generation++
  authorization = header
  $('#owner').value = ''
  $('#googleOwner').disabled = true
  $('#load').disabled = true
  $('#info').textContent = 'Checking owner access…'
  clearTimeout(expiry)
  expiry = setTimeout(() => lock('Session expired. Sign in again.'), 30 * 60 * 1000)
  load(location.hash === '#vpsBatches')
}

$('#unlock').onsubmit = (e) => {
  e.preventDefault()
  if ($('#owner').value.trim()) signIn('Bearer ' + $('#owner').value.trim())
}

try {
  const token = finishOwnerLogin(window)
  if (token) signIn('Identity ' + token)
} catch {
  lock('Google sign-in expired or was cancelled. Start again in this tab.')
}

$('#probeBtn').onclick = async () => {
  const current = generation
  $('#probeBtn').disabled = true
  $('#probeOut').hidden = false
  $('#probeOut').textContent = 'Probing Exness Partnership API (field names only)…'
  try {
    const r = await apiPost({ action: 'probe' })
    const d = await r.json()
    if (current !== generation) return
    $('#probeOut').textContent = JSON.stringify(d, null, 2)
  } catch (err) {
    if (current !== generation) return
    $('#probeOut').textContent = `Probe failed: ${err.message}`
  } finally {
    $('#probeBtn').disabled = false
  }
}

async function downloadCsv(which, filename) {
  const current = generation
  const r = await apiPost({ action: 'export-csv', which })
  const blob = await r.blob()
  if (current !== generation) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

$('#exportMembersBtn').onclick = () => downloadCsv('members', 'members.csv')
$('#exportConsentBtn').onclick = () => downloadCsv('consent', 'consent-history.csv')

$('#uploadEaBtn').onclick = async () => {
  const current = generation
  const file = $('#eaFile').files?.[0]
  if (!file) { $('#eaUploadMsg').textContent = 'Select AIArenaCopier.ex5 first.'; return }
  $('#uploadEaBtn').disabled = true
  $('#eaUploadMsg').textContent = 'Uploading to private Netlify Blobs…'
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (current !== generation) return
    let bin = ''
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
    const base64 = btoa(bin)
    const r = await apiPost({ action: 'upload-ea', base64, version: '1.00' })
    const d = await r.json()
    if (current !== generation) return
    $('#eaUploadMsg').textContent = `Uploaded ${d.filename} (${d.size} bytes, sha256=${String(d.sha256 || '').slice(0, 12)}…)`
    await load()
  } catch (err) {
    if (current !== generation) return
    $('#eaUploadMsg').textContent = `Upload failed: ${err.message}`
  } finally {
    $('#uploadEaBtn').disabled = false
  }
}
