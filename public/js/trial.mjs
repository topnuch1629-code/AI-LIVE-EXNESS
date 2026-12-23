import { cash, current, teams } from './core.mjs'
import { currentLang, t } from './language.mjs?v=2.4.0'

const storageKey = 'arena.demo.snapshot.v1'
const pendingKey = 'arena.demo.choice.v1'
const validTeam = id => typeof id === 'string' && Object.hasOwn(teams, id)
const validNet = net => Number.isFinite(net) && Number.isSafeInteger(Math.round(net * 100))

// $100 is 1/100 of the starting demo equity. Round the scaled change once,
// in cents, symmetrically for gains and losses. Never extrapolate a future trade.
function amount(net) {
  const delta = Math.sign(net) * Math.round(Math.abs(net))
  return { balance: (10000 + delta) / 100, pnl: delta / 100 || 0 }
}

export function trialResult(scores, id, now = Date.now()) {
  const rows = scores?.rows
  if (!current(scores?.stamp, now) || !validTeam(id) || !Array.isArray(rows) ||
      rows.length !== 4 || !rows.every(r => validTeam(r?.id) && validNet(r.net)) ||
      new Set(rows.map(r => r.id)).size !== 4) return null
  const { net } = rows.find(r => r.id === id)
  return { id, net, stamp: scores.stamp, ...amount(net) }
}

export function readSnapshot(raw, now = Date.now()) {
  try {
    const { id, net, stamp } = JSON.parse(raw)
    if (validTeam(id) && validNet(net) && Number.isSafeInteger(stamp) &&
        stamp > 0 && stamp <= now + 20000) return { id, net, stamp }
  } catch { /* No usable browser preference. */ }
  return null
}

export function createTrial(root) {
  const $ = selector => root.querySelector(selector)
  const picks = $('#trialPicks')
  let selected = Object.keys(teams)[0]
  let picked = false
  let snapshot = null
  let failed = false
  let authenticated = false
  let feed = null
  let expiry
  for (const id of Object.keys(teams)) {
    const button = root.createElement('button')
    button.type = 'button'
    button.dataset.team = id
    const icon = root.createElement('img')
    icon.src = '/assets/team-' + id + '.png'
    icon.width = icon.height = 21
    icon.alt = ''
    button.append(icon, id)
    button.onclick = () => {
      selected = id
      picked = true
      failed = false
      paint()
    }
    picks.append(button)
  }

  function paint() {
    const result = trialResult(feed, selected)
    for (const button of picks.children) {
      button.setAttribute('aria-pressed', String(button.dataset.team === selected))
    }
    $('#trialQuote').hidden = !result
    $('#trialWaiting').hidden = !!result
    $('#trialTeam').textContent = selected
    $('#trialValue').textContent = result ? cash(result.balance, false) : ''
    const pnl = $('#trialPnl')
    pnl.textContent = result ? cash(result.pnl) : ''
    pnl.className = result?.pnl < 0 ? 'down' : result?.pnl > 0 ? 'up' : ''
    $('#authTeam').textContent = selected + ' · ' + t('My $100 simulation')
    $('#trialInvite').hidden = authenticated
    $('#trialJoin span').textContent = authenticated ? t('My $100 simulation') : t('Join free')
    $('#trialJoin').setAttribute('href', authenticated ? '#myTrial' : '#portal')
    $('#myTrial').hidden = !authenticated
    if (!authenticated) {
      $('#trialSelection').textContent = $('#trialSaved').textContent = ''
      return
    }

    $('#trialSelection').textContent = selected + ' · ' +
      (result ? cash(result.balance, false) + ' (' + cash(result.pnl) + ')' : t('Waiting for fresh results'))
    $('#trialSave').disabled = !result
    $('#trialSave').textContent = snapshot ? t('Replace saved result') : t('Save result')
    $('#trialClear').hidden = !snapshot
    const saved = $('#trialSaved')
    saved.textContent = ''
    if (snapshot) {
      const date = new Date(snapshot.stamp).toLocaleString(currentLang(), {dateStyle:'medium', timeStyle:'short'})
      saved.textContent = [t('Saved'), snapshot.id, cash(amount(snapshot.net).balance, false), date].join(' · ')
    }
    if (failed) saved.textContent += ' ' + t('Browser storage is unavailable.')
  }

  function save(clear) {
    if (!authenticated) return
    const next = clear ? null : trialResult(feed, selected)
    if (!clear && !next) return paint()
    try {
      if (clear) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, JSON.stringify({ id: next.id, net: next.net, stamp: next.stamp }))
      snapshot = next
      failed = false
    } catch { failed = true }
    paint()
  }
  $('#trialSave').onclick = () => save(false)
  $('#trialClear').onclick = () => save(true)

  // A magic link may open a new tab. Carry only the team name, never an
  // email, account identifier or token. Ignore the choice after ten minutes.
  function rememberPick() {
    try {
      if (picked) localStorage.setItem(pendingKey, JSON.stringify({ id:selected, until:Date.now() + 600000 }))
      else localStorage.removeItem(pendingKey)
    } catch { /* The visitor can pick a team again. */ }
  }

  function render(scores, member) {
    const signedIn = member?.authenticated === true
    if (signedIn !== authenticated) {
      authenticated = signedIn
      snapshot = null
      failed = false
      if (signedIn) {
        try { snapshot = readSnapshot(localStorage.getItem(storageKey)) } catch { /* optional */ }
        if (!picked && snapshot) selected = snapshot.id
        try {
          const raw = localStorage.getItem(pendingKey)
          localStorage.removeItem(pendingKey)
          const choice = JSON.parse(raw)
          if (!picked && validTeam(choice?.id) && Number.isFinite(choice.until) &&
              choice.until > Date.now() && choice.until <= Date.now() + 600000) selected = choice.id
        } catch { /* No pending choice. */ }
      } else {
        selected = Object.keys(teams)[0]
        picked = false
      }
    }
    feed = scores
    clearTimeout(expiry)
    if (current(feed?.stamp)) expiry = setTimeout(paint, Math.max(1, feed.stamp + 120001 - Date.now()))
    paint()
  }
  return { render, rememberPick }
}
