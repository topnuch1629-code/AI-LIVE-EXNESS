import test from 'node:test'
import assert from 'node:assert/strict'
import { DAY } from '../public/js/market-bars.mjs'
import { buildMatch, dayPlan, moves, practiceBars, results } from '../public/js/challenge-core.mjs'
import { createChallenge, readWeek } from '../public/js/challenge.mjs'
import { chartMarkup } from '../public/js/challenge-chart.mjs'

const date = Date.UTC(2026,11,23)
const plan = dayPlan(date)

test('Daily rounds rotate at UTC midnight, all with a full training window', () => {
  assert.deepEqual(dayPlan(date+DAY-1),plan)
  const keys = new Set()
  for (let i=0; i<260; i++) {
    const p=dayPlan(date+i*DAY)
    const key=JSON.stringify([p.source,p.cuts])
    assert.ok(!keys.has(key))
    keys.add(key)
    assert.ok(p.cuts[0]>=79 && p.cuts[2]+3<264)
    assert.ok(p.source+DAY<date)
  }
})

test('The answer cannot change the models or even the scale of the unrevealed chart', () => {
  const bars = practiceBars(plan)
  const game = buildMatch(structuredClone(bars),plan)[0]
  const high = 9000
  const start = plan.cuts[0]+1
  for (const b of bars.slice(start,start+3)) Object.assign(b,{ open:high, high, low:high, close:high })
  const altered=buildMatch(bars,plan)[0]
  assert.deepEqual(altered.picks,game.picks)
  assert.equal(altered.upper,game.upper)
  assert.equal(altered.lower,game.lower)
  assert.equal(altered.answer,'BUY')
  assert.equal(game.past.length,24)
  assert.equal(game.future.length,3)
  assert.equal(game.picks.length,4)
  assert.ok(game.picks.every(p=>moves.includes(p)))
  for (const width of [280,720]) {
    const before=chartMarkup(altered,false,width,false)
    assert.equal(before,chartMarkup(game,false,width,false))
    assert.doesNotMatch(before,/9000\.000|NaN|Infinity/)
    assert.notEqual(chartMarkup(altered,true,width,false),chartMarkup(game,true,width,false))
  }
})

test('Wait includes both displayed bounds and crossing by a single tick changes the answer', () => {
  const bars=practiceBars(plan)
  const {upper,lower}=buildMatch(bars,plan)[0]
  for (const [value,action] of [[lower,'WAIT'],[upper,'WAIT'],[lower-0.001,'SELL'],[upper+0.001,'BUY']]) {
    Object.assign(bars[plan.cuts[0]+3],{open:value,high:value,low:value,close:value})
    assert.equal(buildMatch(bars,plan)[0].answer,action)
  }
})

test('Missing, malformed, duplicate and wrong-day candles never produce a ranked result', () => {
  for (const corrupt of [b=>b.splice(120,1), b=>b.push(b[0]), b=>b[110].close=NaN,
    b=>b[103].high=b[103].low-1, b=>b.forEach(x=>x.at+=DAY)]) {
    const bars=practiceBars(plan)
    corrupt(bars)
    assert.throws(()=>buildMatch(bars,plan))
  }
})

test('Scores count one correct decision at a time, for each player independently', () => {
  const match=moves.map(answer=>({answer,picks:['BUY','WAIT','SELL',answer]}))
  assert.deepEqual(results(match,[]),[0,0,0,0,0])
  assert.deepEqual(results(match,['BUY']),[1,1,0,0,1])
  assert.deepEqual(results(match,['BUY','BUY','SELL']),[2,1,1,1,3])
  assert.throws(()=>results(match,['bad']))
  assert.throws(()=>results(match,[...moves,'BUY']))
})

test('Seven-day browser history contains no personal fields, rejects future or duplicate records', () => {
  const row={ day:plan.day, answers:moves, score:1 }
  const days=readWeek(JSON.stringify([{...row,extra:'discard'},row,{...row,day:plan.day-7},
    {...row,day:plan.day-6},{...row,day:plan.day+1},{...row,day:plan.day-1,score:4},
    {...row,day:plan.day-2,answers:['BUY']},null]),plan.day)
  assert.deepEqual(days,[row,{...row,day:plan.day-6}])
  assert.deepEqual(readWeek('broken',plan.day),[])
})

function mockDocument() {
  const elements = new Map()
  const element = () => ({
    hidden:false, children:[], dataset:{}, clientWidth:340, textContent:'',
    append(...children) { this.children.push(...children) },
    replaceChildren() { this.children = [] },
    setAttribute(name,value) { this[name] = value },
    focus() {}
  })
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id,element())
    return elements.get(id)
  }
  return { getElementById, createElement:element, addEventListener() {} }
}

function fakeBrowser(t) {
  const storage = () => {
    const values = new Map()
    return { getItem:k=>values.get(k), setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k) }
  }
  const requests = []
  class Worker {
    postMessage(body) {
      assert.equal(body.symbol,'XAUUSD')
      assert.equal(body.days.length,1)
      requests.push(this)
    }
    terminate() { this.stopped=true }
  }
  for (const [key,value] of Object.entries({Worker, sessionStorage:storage(), localStorage:storage()})) {
    const was = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value, configurable:true})
    t.after(()=>{ if (was) Object.defineProperty(globalThis,key,was)
      else delete globalThis[key] })
  }
  t.mock.method(Date,'now',()=>date)
  const respond = task => task.onmessage({data:{day:plan.source,bars:practiceBars(plan)}})
  return { requests, respond }
}

function play($) {
  const match=buildMatch(practiceBars(plan),plan)
  match.forEach(({answer},i)=>{
    assert.equal($('gameRound').textContent,'Round '+(i+1)+' / 3')
    assert.equal($('gameTotals').hidden,true)
    const choice = $('gameMoves').children.find(btn=>btn.dataset.pick===answer)
    const stale = $('gameMoves').children.find(btn=>btn.dataset.pick!==answer)
    choice.onclick()
    stale.onclick()
    assert.equal($('gameRanks').children[0].children[2].textContent,(i+1)+' / 3')
    if (i<2) {
      $('gameNext').onclick()
      stale.onclick()
      assert.equal($('gameMoves').hidden,false)
    }
  })
  assert.equal($('gameTotal').textContent,'3 / 3')
  assert.equal($('gameTotals').hidden,false)
  assert.match($('gameWins').textContent,/^[0-4] \/ 4$/)
}

test('A slow or failed archive can never save a practice run or overwrite it with a late result', t=>{
  const {requests,respond}=fakeBrowser(t)
  const root=mockDocument(), $=root.getElementById
  const show=createChallenge(root)
  show(true)
  $('playChallenge').onclick()
  $('gamePractice').onclick()
  assert.ok(requests[0].stopped)
  respond(requests[0])
  assert.match($('gameMarket').textContent,/generated prices/)
  play($)
  $('gameSave').onclick()
  assert.equal($('gameHistory').hidden,true)
  assert.equal($('gameJoin').hidden,true)
  $('gameAgain').onclick()
  requests[1].onmessage({data:{failed:true}})
  assert.match($('gameLoad').textContent,/unavailable/)
  assert.equal($('gameStart').disabled,false)
})

test('Guest run survives joining in the same browser, saves once on request and can be cleared', t=>{
  const {requests,respond}=fakeBrowser(t)
  const first=mockDocument(), $=first.getElementById
  createChallenge(first)(false)
  $('gameStart').onclick()
  respond(requests[0])
  play($)
  assert.equal($('gameSave').hidden,true)
  $('gameJoin').onclick()
  assert.equal($('gameAuthNote').hidden,false)
  sessionStorage.removeItem('arena.challenge.run.v1')
  const next=mockDocument(), view=next.getElementById
  const render=createChallenge(next)
  render(true)
  assert.equal(view('gameReturn').hidden,false)
  view('gameResume').onclick()
  respond(requests[1])
  assert.equal(view('gameTotal').textContent,'3 / 3')
  assert.equal(view('gameHistory').hidden,true)
  view('gameSave').onclick()
  view('gameSave').onclick()
  assert.equal(view('gameSave').hidden,true)
  assert.equal(view('gameReturn').hidden,true)
  assert.equal(view('gameDays').textContent.match(/3\/3/g).length,1)
  view('gameForget').onclick()
  assert.equal(view('gameHistory').hidden,true)
  view('gameStart').onclick()
  assert.equal(view('gameRound').textContent,'Round 1 / 3')
  Date.now.mock.mockImplementation(()=>date+DAY)
  view('gameMoves').children[0].onclick()
  assert.match(view('gameLoad').textContent,/New day/)
})
