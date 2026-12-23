// XAUUSDm historical Bid prices. Use integer thousandths for the displayed
// boundaries and for grading. A tie at either boundary counts as WAIT.
import { DAY, M5 } from './market-bars.mjs'

export const moves = ['BUY', 'WAIT', 'SELL']
export const rivals = ['k-NN', 'Bayes', 'Centroid', 'Markov']
export const rounds = 3
export const visible = 24
const history = 80
const dates = [18, 17, 16, 15, 14].map(date => Date.UTC(2026, 11, date))
const mod = (n, m) => (n % m + m) % m
const tick = n => Math.round(n * 1000)
export const quote = n => n.toFixed(3)
const sign = n => Math.sign(n)
const classify = (n, band) => n > band ? 'BUY' : n < -band ? 'SELL' : 'WAIT'

export function dayPlan(now = Date.now()) {
  const day = Math.floor(now / DAY)
  const index = day - Date.UTC(2026, 11, 23) / DAY
  const shift = mod(Math.floor(index / dates.length) * 17, 52)
  return { day, source: dates[mod(index, dates.length)], cuts: [83, 144, 205].map(n => n + shift) }
}

function checkBar(b) {
  return b && [b.open, b.close, b.low, b.high].every(x => Number.isFinite(x) && x >= 1 && x < 1e7) &&
    b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)
}

function majority(tally) {
  const high = Math.max(...tally)
  return tally.filter(n => n === high).length === 1 ? moves[tally.indexOf(high)] : 'WAIT'
}
const squareDistance = (a,b) => a.reduce((s,v,i) => s + (v-b[i])**2, 0)

// Build supervised examples up to the last KNOWN close. The horizon on
// every training example ends before the first hidden candle.
export function predict(past) {
  if (past.length !== history || !past.every(checkBar)) throw Error('Invalid training window')
  const prices = past.map(bar => tick(bar.close))
  const diff = (i, n) => prices[i] - prices[i-n]
  // A common decision band across the four classifiers and the player.
  // Calibrate from this window only, before drawing any future data.
  const changes = prices.slice(3).map((_,i) => Math.abs(diff(i+3,3))).sort((a,b) => a-b)
  const band = Math.max(1, changes[Math.floor(changes.length/3)])
  const features = i => [diff(i,1), diff(i,3), diff(i,6), tick(past[i].high) - tick(past[i].low)]
  const last = prices.length - 1
  const x = features(last)
  const samples = []
  for (let i=6; i+3<=last; i++) {
    samples.push({ x:features(i), label:classify(diff(i+3,3),band) })
  }
  const groups = moves.map(action => samples.filter(s => s.label === action))
  const near = samples.slice().sort((a,b) => squareDistance(a.x,x)-squareDistance(b.x,x)).slice(0,9)
  const knn = majority(moves.map(action => near.filter(s => s.label === action).length))
  const bayes = majority(groups.map(group => x.reduce((p,v,i) => {
    const bucket = z => i === 3 ? Number(z > band) : sign(z)
    const count = group.filter(s => bucket(s.x[i]) === bucket(v)).length
    return p * (count+1)/(group.length+(i === 3 ? 2 : 3))
  }, group.length+1)))
  const centroid = majority(groups.map(group => {
    if (!group.length) return -Infinity
    const mean = x.map((_,i) => group.reduce((sum,s) => sum+s.x[i], 0)/group.length)
    return -squareDistance(x,mean)
  }))
  const markov = majority(groups.map(group =>
    group.filter(s => classify(s.x[1],band) === classify(x[1],band)).length))
  const ref = prices[last]
  return { picks: [knn, bayes, centroid, markov], lower:(ref-band)/1000, upper:(ref+band)/1000 }
}

export function buildMatch(bars, plan) {
  if (!Array.isArray(bars) || bars.length > 288 || !plan || !Number.isSafeInteger(plan.source)) throw Error('Bad day')
  const byTime = new Map(bars.map(bar => [bar.at, bar]))
  if (byTime.size !== bars.length) throw Error('Duplicate timestamps')
  // Pick the earliest complete run long enough to cover all three rounds.
  // Session opens may differ between archives. Never fill a gap.
  const span = Math.max(...plan.cuts) + 4
  let start
  let run = 0
  for (let n = 0; n < 288; n++) {
    const at = plan.source + n*M5
    run = checkBar(byTime.get(at)) ? run+1 : 0
    if (run === span) { start = at - (span-1)*M5; break }
  }
  if (!Number.isFinite(start)) throw Error('Incomplete candles')
  const series = Array.from({ length:span }, (_,i) => byTime.get(start+i*M5))
  return plan.cuts.map(i => {
    const past = series.slice(i+1-history,i+1)
    const { picks, lower, upper } = predict(past)
    const future = series.slice(i+1,i+4)
    const close = tick(future[2].close)
    const answer = close > tick(upper) ? 'BUY' : close < tick(lower) ? 'SELL' : 'WAIT'
    return { past:past.slice(-visible), future, lower, upper, picks, answer }
  })
}

export function results(match, answers) {
  if (!Array.isArray(answers) || answers.length > rounds || !answers.every(a => moves.includes(a))) {
    throw Error('Invalid choices')
  }
  const points = Array(5).fill(0)
  answers.forEach((a,i) => {
    const game = match[i]
    ;[a, ...game.picks].forEach((pick,j) => { if (pick === game.answer) points[j]++ })
  })
  return points
}

// Separate, unscored sandbox when the public archive is slow or unavailable.
// It uses a dimensionless index. It is never passed off as market data.
export function practiceBars(plan) {
  let seed = plan.day >>> 0
  const random = () => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    return seed/4294967296
  }
  let price = 100
  return Array.from({ length:288 }, (_,i) => {
    const open = price
    const close = price = tick(price + (random()-0.49)*0.66)/1000
    return { at:plan.source + i*M5, open, close, high:Math.max(open,close)+random()*0.28, low:Math.min(open,close)-random()*0.28 }
  })
}
