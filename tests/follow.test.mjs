import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {follow} from '../netlify/functions/follow.mjs'
import scores from '../netlify/functions/scores.mjs'
import {capture,readSummary,month} from '../netlify/lib/replay.mjs'
import {mockDB} from '../scripts/mock.mjs'
import {teams} from '../public/js/core.mjs'

const now=Date.now(),origin='https://fixture.example'
const secret=randomBytes(32).toString('hex')
const bot=(wins,losses,open=0,id='Grok')=>({id,entries:wins+losses+open,wins,losses,
  openPositions:Array.from({length:open},()=>({symbol:'EXAMPLE'})),balance:10000,floating:0,apiTotal:0})
const add=(db,time,...bots)=>capture({bots},time,db,time)
const call=(db,action,cookie='',team='Grok',time=now,source=origin)=>follow(new Request(origin+'/api/follow',
  {method:action?'POST':'GET',headers:{cookie,origin:source,'x-arena-action':action||'','x-arena-team':team}}),secret,()=>db,time)
const ticket=res=>res.headers.get('set-cookie').split(';')[0]

test('trial is a separate 30-day browser pass for a single team, pause and resume preserve expiry',async()=>{
  const db=mockDB()
  await add(db,now,bot(1,4),bot(9,0,0,'Claude'))
  assert.deepEqual(await (await call(db)).json(),{state:'new'})
  const start=await call(db,'start')
  const c=ticket(start)
  assert.match(start.headers.get('set-cookie'),/^__Host-arena_trial=.*HttpOnly; SameSite=Lax;.*Secure/)
  assert.equal(start.headers.get('cache-control'),'private, no-store')
  const result=await start.json()
  assert.equal(result.team,'Grok')
  assert.deepEqual(result.summary,{stamp:now,wins:1,losses:4,rounds:[]})
  assert.equal(result.expires,now+month)
  assert.equal((await call(db,'start',c,'Claude')).status,409)
  const paused=await call(db,'pause',c)
  assert.equal((await paused.json()).summary,undefined)
  const resumed=await call(db,'resume',ticket(paused),'Claude',now+86400000)
  assert.deepEqual(await resumed.json(),result)
  const expiry=await call(db,'',ticket(resumed),'',now+month)
  assert.deepEqual(await expiry.json(),{state:'expired',expires:now+month,team:'Grok'})
  assert.equal((await call(db,'resume',c,'',now+month)).status,403)
})
test('reject bad origins, invalid teams, changed cookies and missing configuration',async()=>{
  const db=mockDB()
  assert.equal((await call(db,'start','','Grok',now,'https://other.example')).status,403)
  assert.equal((await call(db,'start','','constructor')).status,400)
  assert.equal((await follow(new Request(origin+'/api/follow'),null)).status,503)
  const c=ticket(await call(db,'start'))
  assert.equal((await (await call(db,'',c.replace('Grok','Claude'))).json()).state,'new')
  const stale=await call({get:async()=>{throw Error()}},'',c)
  assert.equal((await stale.json()).waiting,true)
})
test('a full observation window includes wins and losses, never source positions or inferred fills',async()=>{
  const db=mockDB()
  await add(db,now,bot(3,4))
  await add(db,now+10,bot(3,4,2))
  await add(db,now+20,bot(4,4,1))
  assert.deepEqual((await readSummary(db,'Grok',now+20)).rounds,[])
  await add(db,now+30,bot(4,5))
  await add(db,now+10,bot(10,10))
  await add(db,now+30,bot(20,20))
  assert.deepEqual(await readSummary(db,'Grok',now+30),{stamp:now+30,wins:4,losses:5,
    rounds:[{from:now,changes:[[now+10,2],[now+20,1]],trimmed:false,to:now+30,wins:1,losses:1}]})
  await add(db,now+50,bot(6,6))
  assert.equal((await readSummary(db,'Grok',now+50)).rounds[0].changes.length,0)
  await add(db,now+60,bot(0,0))
  assert.deepEqual((await readSummary(db,'Grok',now+60)).rounds,[])
  assert.equal(await readSummary(db,'Grok',now+60+month),null)
})
test('ignore stale, inconsistent and partial source history',async()=>{
  const db=mockDB()
  await capture({bots:[bot(1,5)]},now-121000,db,now)
  assert.equal(await readSummary(db,'Grok',now),null)
  await add(db,now,{...bot(1,1),entries:5})
  assert.equal(await readSummary(db,'Grok',now),null)
  await add(db,now+1,bot(1,1,1))
  await add(db,now+2,bot(1,2))
  assert.deepEqual((await readSummary(db,'Grok',now+2)).rounds,[])
})
test('member reads never fetch the feed, scores still use one GET if snapshot storage fails',async()=>{
  const original=globalThis.fetch
  let calls=0
  globalThis.fetch=async()=>{
    calls++
    return Response.json({updated_at_utc:new Date().toISOString(),bots:Object.keys(teams).map(t=>bot(0,0,0,t))})
  }
  try{
    const db=mockDB(),c=ticket(await call(db,'start'))
    await Promise.all(Array.from({length:10},()=>call(db,'',c)))
    assert.equal(calls,0)
    let job
    const r=await scores(new Request(origin+'/api/scores'),{waitUntil(p){job=p;throw Error()}})
    assert.equal(r.status,200)
    assert.deepEqual((await r.json()).rows,[])
    assert.equal(calls,1)
    assert.ok(job)
    await job
  }finally{globalThis.fetch=original}
})
test('missing data interrupts a window and is never replaced with an invented entry',async()=>{
  const db=mockDB()
  await add(db,now,bot(0,1))
  await add(db,now+1,bot(0,1,1))
  await add(db,now+2,{...bot(0,1),entries:null})
  await add(db,now+3,bot(1,1))
  assert.deepEqual((await readSummary(db,'Grok',now+3)).rounds,[])
})
test('replay survives a write collision and bounds a busy round to 24 changes',async()=>{
  const db=mockDB()
  let writes=0
  const store={...db,setJSON:(...args)=>++writes===1?Promise.resolve({modified:false}):db.setJSON(...args)}
  await add(store,now,bot(0,0))
  for(let n=1;n<=26;n++)await add(store,now+n,bot(0,0,n))
  await add(store,now+27,bot(15,11))
  const [round]=(await readSummary(db,'Grok',now+27)).rounds
  assert.equal(round.changes.length,24)
  assert.equal(round.trimmed,true)
  assert.equal(round.changes[0][0],now+1)
  assert.equal(round.changes.at(-1)[0],now+26)
})
