import { cash, escapeHtml } from './core.mjs'

const $ = (s) => document.querySelector(s)
let key = ''
let snapshot = null

function lock() {
  key = ''
  snapshot = null
  $('#owner').value = ''
  $('#owner').required = true
  $('#owner').parentElement.hidden = false
  $('#logout').hidden = true
  $('#adminBody').hidden = true
  $('#probeOut').hidden = true
  $('#info').textContent = 'Locked.'
}

window.addEventListener('pagehide', lock)
$('#logout').onclick = lock

async function apiPost(data) {
  const r = await fetch('/api/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(data),
    cache: 'no-store',
  })
  if (!r.ok) throw Error(`HTTP ${r.status}`)
  return r
}

function chip(label, ok) {
  return `<div class="cfgChip"><span class="badge ${ok ? 'mintBadge' : 'warnBadge'}">${ok ? 'READY' : 'PENDING'}</span><strong>${escapeHtml(label)}</strong></div>`
}

function render() {
  if (!snapshot) return
  $('#owner').required = false
  $('#owner').parentElement.hidden = true
  $('#logout').hidden = false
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
    chip(`EA Binary (${c.eaSource || 'missing'})`, Boolean(c.eaUploaded)),
    chip(`Min Deposit $${c.minDepositUsd} · -${c.maxDailyLossPct}%/day`, true),
  ].join('')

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
            <span>EA Last Seen: <strong>${escapeHtml(a.last_seen_at || 'never')}</strong></span>
          </div>
          <label class="checkRow"><input type="checkbox" class="confirmChk"> <span>I verified this account in Exness Partner Area.</span></label>
          <div class="barBtns">
            <button type="button" class="btn gold sm" data-act="approve" disabled>Approve</button>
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
      const guarded = card.querySelectorAll('[data-act="approve"],[data-act="suspend"],[data-act="decline"]')
      chk.onchange = () => guarded.forEach((b) => (b.disabled = !chk.checked))
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.onclick = async () => {
          const action = btn.dataset.act
          if (action !== 'recheck' && !chk.checked) return
          btn.disabled = true
          try {
            await apiPost({ action, account_id: id, checked: chk.checked })
            await load()
          } catch (err) {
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

async function load() {
  try {
    const r = await apiPost({ action: 'list' })
    snapshot = await r.json()
    render()
  } catch {
    lock()
    $('#info').textContent = 'Check your owner key and try again.'
  }
}

$('#unlock').onsubmit = (e) => {
  e.preventDefault()
  key = $('#owner').value.trim() || key
  $('#owner').value = ''
  load()
}

$('#probeBtn').onclick = async () => {
  $('#probeBtn').disabled = true
  $('#probeOut').hidden = false
  $('#probeOut').textContent = 'Probing Exness Partnership API (field names only)…'
  try {
    const r = await apiPost({ action: 'probe' })
    const d = await r.json()
    $('#probeOut').textContent = JSON.stringify(d, null, 2)
  } catch (err) {
    $('#probeOut').textContent = `Probe failed: ${err.message}`
  } finally {
    $('#probeBtn').disabled = false
  }
}

async function downloadCsv(which, filename) {
  const r = await apiPost({ action: 'export-csv', which })
  const blob = await r.blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

$('#exportMembersBtn').onclick = () => downloadCsv('members', 'members.csv')
$('#exportConsentBtn').onclick = () => downloadCsv('consent', 'consent-history.csv')

$('#uploadEaBtn').onclick = async () => {
  const file = $('#eaFile').files?.[0]
  if (!file) { $('#eaUploadMsg').textContent = 'Select AIArenaCopier.ex5 first.'; return }
  $('#uploadEaBtn').disabled = true
  $('#eaUploadMsg').textContent = 'Uploading to private Netlify Blobs…'
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
    const base64 = btoa(bin)
    const r = await apiPost({ action: 'upload-ea', base64, version: '1.00' })
    const d = await r.json()
    $('#eaUploadMsg').textContent = `Uploaded ${d.filename} (${d.size} bytes, sha256=${String(d.sha256 || '').slice(0, 12)}…)`
    await load()
  } catch (err) {
    $('#eaUploadMsg').textContent = `Upload failed: ${err.message}`
  } finally {
    $('#uploadEaBtn').disabled = false
  }
}
