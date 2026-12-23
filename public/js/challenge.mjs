import { t, currentLang } from './language.mjs?v=2.5.0'
import { DAY } from './market-bars.mjs'
import { dayPlan, buildMatch, moves, rivals, results, rounds, quote, practiceBars } from './challenge-core.mjs?v=1'
import { chartMarkup } from './challenge-chart.mjs?v=1'

const archiveKey = 'arena.challenge.v1'
const sessionKey = 'arena.challenge.run.v1'
const resumeKey = 'arena.challenge.join.v1'
const time = stamp => new Date(stamp).toISOString().slice(11,16)
const move = key => ({ BUY:t('Buy'), WAIT:t('Wait'), SELL:t('Sell') })[key]
const valid = (choices, size) => Array.isArray(choices) && choices.length === size &&
  choices.every(pick => moves.includes(pick))

export function readWeek(raw, day) {
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    const seen = new Set()
    return data.filter(row => {
      if (!Number.isSafeInteger(row?.day) || row.day > day || row.day <= day-7 || seen.has(row.day) ||
          !valid(row.answers,rounds) || !Number.isInteger(row.score) || row.score < 0 || row.score > rounds) return false
      seen.add(row.day)
      return true
    }).map(({day,score,answers}) => ({day,score,answers})).sort((a,b) => b.day-a.day)
  } catch { return [] }
}

function retrieve(key, session = false) {
  try { return (session ? sessionStorage : localStorage).getItem(key) } catch { return null }
}
function write(key, value, session = false) {
  try {
    const store = session ? sessionStorage : localStorage
    if (value === null) store.removeItem(key)
    else store.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}
function previous(plan, member) {
  if (member) {
    const saved = readWeek(retrieve(archiveKey),plan.day).find(row => row.day === plan.day)
    if (saved) return saved.answers
  }
  // A completed run carried through sign-in wins over an older partial tab.
  for (const raw of [retrieve(resumeKey), retrieve(sessionKey,true)]) {
    try {
      const entry = JSON.parse(raw)
      if (entry?.day === plan.day && entry.answers?.length > 0 && entry.answers.length <= rounds &&
          valid(entry.answers,entry.answers.length)) return entry.answers
    } catch { /* An unreadable progress record cannot affect scoring. */ }
  }
  return []
}

export function createChallenge(root) {
  const $ = id => root.getElementById(id)
  let member = false, plan = dayPlan(), match = null, practice = false
  let answers = [], round = 0, loading = false, issue = '', notice = ''
  let worker, timer, cached
  const saved = () => readWeek(retrieve(archiveKey), dayPlan().day)
  const complete = () => answers.length === rounds
  const revealed = () => answers.length > round
  const hasScore = () => member && saved().some(r => r.day === plan.day)
  const returning = () => {
    try {
      const returnTo = JSON.parse(retrieve(resumeKey))
      return returnTo?.day === dayPlan().day && valid(returnTo.answers, rounds)
    } catch { return false }
  }
  const jump = () => $('challenge').scrollIntoView?.({block:'start'})
  const updateChart = () => {
    if (!match) return
    const game = match[round]
    const chart = $('gameChart')
    chart.innerHTML = chartMarkup(game,revealed(),chart.clientWidth,practice)
    chart.setAttribute('role','img')
    const shown = revealed() ? game.past.concat(game.future) : game.past
    chart.setAttribute('aria-label', t('Closing prices')+' · '+shown.map(b=>quote(b.close)).join(', '))
  }
  if (typeof ResizeObserver !== 'undefined') {
    let width
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return
      width = entry.contentRect.width
      updateChart()
    }).observe($('gameChart'))
  }
  function display() {
    const back = returning()
    $('gameReturn').hidden = !member || !back
    $('gameAuth').hidden = member || !back
    $('authTeam').hidden = !member && back
    $('trialAuthNote').hidden = !member && back
    $('gameAuthNote').hidden = member || !back
    $('gameIntro').hidden = !!match
    $('gameGrid').hidden = !match
    $('gameStart').disabled = loading
    $('gameLoad').hidden = !loading && !issue
    $('gameLoad').textContent = loading ? t('Loading historical candles…')
      : issue === 'day' ? t('New day. Start a new challenge.')
      : issue ? t('Chart unavailable. Retry or play an unscored practice round.') : ''
    $('gameNotice').textContent = notice === 'blocked' ? t('Browser storage is unavailable.')
      : notice === 'saved' ? t('Score saved in this browser.') : ''
    const history = member ? saved() : []
    $('gameHistory').hidden = !history.length
    $('gameDays').textContent = history.map(r =>
      new Date(r.day*DAY).toLocaleDateString(currentLang(), {month:'short',day:'numeric',timeZone:'UTC'})+' · '+r.score+'/'+rounds
    ).join('   /   ')
    if (!match) return

    const game = match[round]
    const done = revealed()
    $('gameMarket').textContent = practice ? t('Practice · generated prices · unscored')
      : 'Exness · XAUUSDm · M5 · '+new Date(plan.source).toISOString().slice(0,10)+' · '+time(game.future[0].at)+' UTC'
    $('gameRound').textContent = t('Round')+' '+(round+1)+' / '+rounds
    $('gameTitle').textContent = done ? t('After 15 minutes') : t('Where will the price close?')
    $('gamePrice').textContent = quote((done ? game.future : game.past).at(-1).close)
    $('gameTotals').hidden = !complete()
    updateChart()
    $('gameMoves').hidden = done
    $('gameMoves').replaceChildren()
    if (!done) {
      const limits = ['> '+quote(game.upper), quote(game.lower)+' – '+quote(game.upper), '< '+quote(game.lower)]
      moves.forEach((choice,i) => {
        const btn = root.createElement('button')
        btn.type = 'button'
        btn.dataset.pick = choice
        const small = root.createElement('small')
        small.textContent = limits[i]
        btn.append(['↗ ','→ ','↘ '][i]+move(choice),small)
        btn.onclick = () => decide(choice,game)
        $('gameMoves').append(btn)
      })
    }
    const points = results(match, answers)
    $('gameRanks').replaceChildren()
    const choices = [answers[round],...game.picks]
    for (const [i,name] of [t('You'),...rivals].entries()) {
      const row = root.createElement('li')
      const title = root.createElement('strong')
      title.textContent = name
      const pick = root.createElement('span')
      pick.textContent = done ? move(choices[i]) : '•••'
      const score = root.createElement('b')
      score.textContent = points[i]+' / '+rounds
      if (done && choices[i] === game.answer) {
        pick.className = 'up'
        pick.textContent += ' ✓'
      }
      row.append(title,pick,score)
      $('gameRanks').append(row)
    }
    $('gameVerdict').hidden = !done
    $('gameNext').hidden = complete()
    $('gameFinish').hidden = !complete()
    $('gameBack').hidden = complete()
    $('gameResult').textContent = ''
    $('gameExplain').textContent = ''
    if (!done) return
    const win = answers[round] === game.answer
    $('gameResult').textContent = (win ? t('Correct')+' · +1' : t('Missed')+' · +0') + '   /   ' + move(game.answer)
    $('gameResult').className = win ? 'up' : 'down'
    const value = quote(game.future.at(-1).close)
    $('gameExplain').textContent = game.answer === 'BUY' ? value+' > '+quote(game.upper)
      : game.answer === 'SELL' ? value+' < '+quote(game.lower)
      : quote(game.lower)+' ≤ '+value+' ≤ '+quote(game.upper)
    if (!complete()) return
    $('gameLocal').hidden = practice
    $('gameJoin').hidden = practice || member
    $('gameSave').hidden = practice || !member || hasScore()
    $('gameAgain').textContent = practice ? t('Play today’s challenge') : t('Practice with a generated chart')
    $('gameTotal').textContent = points[0]+' / '+rounds
    $('gameWins').textContent = points.slice(1).filter(n => points[0]>n).length+' / '+rivals.length
    if (!practice && hasScore()) $('gameNotice').textContent = t('Score saved in this browser.')
  }

  function cancel() {
    clearTimeout(timer)
    worker?.terminate()
    worker = null
    loading = false
  }
  function stop(reason = '') {
    cancel()
    issue = reason
    match = null
    answers = []
    round = 0
    notice = ''
    display()
  }
  function begin(bars) {
    cancel()
    try { match = buildMatch(bars, plan) }
    catch { stop('archive'); return }
    if (!practice) cached = { source:plan.source, bars }
    answers = practice ? [] : previous(plan,member)
    round = Math.min(answers.length,rounds-1)
    display()
  }
  function start(sandbox) {
    stop()
    practice = sandbox
    plan = dayPlan()
    if (sandbox) return begin(practiceBars(plan))
    if (cached?.source === plan.source) return begin(cached.bars)
    loading = true
    display()
    try {
      const task = worker = new Worker(new URL('./candle-worker.mjs',import.meta.url), {type:'module'})
      task.onmessage = ({data}) => {
        if (worker !== task) return
        if (data?.failed || data?.day !== plan.source) stop('archive')
        else begin(data.bars)
      }
      task.onerror = () => { if (worker === task) stop('archive') }
      timer = setTimeout(() => stop('archive'),42000)
      task.postMessage({id:plan.day, symbol:'XAUUSD', days:[plan.source]})
    } catch { stop('archive') }
  }
  function decide(choice, game) {
    if (!match || match[round] !== game || revealed()) return
    if (plan.day !== dayPlan().day) return stop('day')
    answers.push(choice)
    if (!practice && !write(sessionKey,{day:plan.day,answers},true)) notice = 'blocked'
    display()
    $('gameTitle').focus({preventScroll:true})
  }
  $('gameNext').onclick = () => {
    if (!match || !revealed() || complete()) return
    round++
    display()
    $('gameTitle').focus({preventScroll:true})
  }
  $('gameStart').onclick = () => start(false)
  $('gamePractice').onclick = () => start(true)
  $('gameBack').onclick = () => stop()
  $('gameAgain').onclick = () => { start(!practice); jump() }
  $('playChallenge').onclick = () => { if (!match && !loading) start(false) }
  $('gameJoin').onclick = () => {
    if (!member && !practice && complete()) {
      if (plan.day !== dayPlan().day) return stop('day')
      if (!write(resumeKey, {day:plan.day,answers})) notice = 'blocked'
      display()
    }
  }
  $('gameResume').onclick = () => { if (member) start(false) }
  $('gameSave').onclick = () => {
    if (!member || !match || practice || !complete() || hasScore()) return
    if (plan.day !== dayPlan().day) return stop('day')
    const row = {day:plan.day,answers,score:results(match,answers)[0]}
    if (write(archiveKey,[row,...saved()])) {
      write(resumeKey,null)
      notice = 'saved'
    } else notice = 'blocked'
    display()
  }
  $('gameForget').onclick = () => {
    if (!member) return
    if (write(archiveKey,null)) {
      write(resumeKey,null)
      write(sessionKey,null,true)
      stop()
    } else { notice = 'blocked'; display() }
  }
  root.addEventListener('visibilitychange', () => {
    if (!root.hidden && plan.day !== dayPlan().day) {
      plan = dayPlan()
      stop('day')
    }
  })
  return signedIn => {
    if (member && !signedIn) {
      write(sessionKey,null,true)
      write(resumeKey,null)
      member = false
      stop()
    }
    member = signedIn
    if (member && complete() && !practice && !hasScore() && returning()) notice = ''
    display()
  }
}
