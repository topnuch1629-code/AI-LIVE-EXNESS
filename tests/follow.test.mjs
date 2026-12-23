import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHmac} from 'node:crypto'
import {follow,verifiedUser} from '../netlify/functions/follow.mjs'
import scores from '../netlify/functions/scores.mjs'
import {capture,readSummary,month} from '../netlify/lib/replay.mjs'
import {mockDB} from '../scripts/mock.mjs'
import {teams} from '../public/js/core.mjs'

const now=Date.now(),origin='https://fixture.example'
const secret=randomBytes(32).toString('hex')
const bot=(wins,losses,open=0,id='Grok')=>({id,entries:wins+losses+open,wins,losses,
  openPositions:Array.from({length:open},()=>({symbol:'EXAMPLE'})),balance:10000,floating:0,apiTotal:0})
const add=(db,time,...bots)=>capture({bots},time,db,time)
const member={id:'member-1',email:'member@example.org'}
const call=(db,action='',user=member,team='Grok',time=now,source=origin,cookie='',summary=db)=>follow(new Request(origin+'/api/follow',
  {method:action?'POST':'GET',headers:{cookie,origin:source,'x-arena-action':action,'x-arena-team':team}}),
  secret,{members:()=>db,identify:async()=>user,summary:()=>summary,history:()=>db,now:time})
const legacy=(team='Grok',start=now-1000,flag='on')=>{
  const data=[team,start,flag].join('.')
  return '__Host-arena_trial='+data+'.'+createHmac('sha256',secret).update('arena-replay-v1/'+data).digest('base64url')
}

test('only confirmed Identity users can read or start even with an old cookie',async()=>{
  const db=mockDB()
  for(const action of ['','start','pause','resume']){
    const res=await call(db,action,null,'Grok',now,origin,legacy())
    assert.equal(res.status,401)
    assert.equal(res.headers.get('cache-control'),'private, no-store')
    assert.deepEqual(await res.json(),{state:'anonymous'})
  }
  const req=new Request(origin+'/api/follow',{headers:{authorization:'Bearer fixture','x-user-id':'ignore'}})
  const check=(data,status)=>verifiedUser(req,async(url,opts)=>{
    assert.equal(url,'https://ai-arena-trades.netlify.app/.netlify/identity/user')
    assert.equal(opts.headers.authorization,'Bearer fixture')
    assert.equal(opts.redirect,'error')
    return Response.json(data,{status})
  })
  assert.equal(await check({},401),null)
  assert.equal(await check({...member,user_metadata:{confirmed_at:new Date().toISOString()}}),null)
  assert.deepEqual(await check({...member,confirmed_at:new Date().toISOString(),app_metadata:{provider:'google'}}),{...member,method:'google'})
  await assert.rejects(check({},503))
  assert.equal((await follow(new Request(origin+'/api/follow'),null)).status,503)
  assert.equal((await follow(new Request(origin+'/api/follow'),secret)).status,401)
  assert.equal((await call(db,'start',member,'Grok',now,'https://other.example')).status,403)
  assert.equal((await call(db,'start',member,'constructor')).status,400)
  assert.equal((await db.list()).blobs.length,0)
})
test('one verified membership follows the same team without a cookie, through pause, expiry and return',async()=>{
  const db=mockDB()
  await add(db,now,bot(1,4),bot(9,0,0,'Claude'))
  assert.deepEqual(await (await call(db)).json(),{state:'new'})
  const start=await call(db,'start')
  const result=await start.json()
  assert.equal(result.team,'Grok')
  assert.deepEqual(result.summary,{stamp:now,wins:1,losses:4,rounds:[]})
  assert.equal(result.expires,now+30*86400000)
  assert.equal(start.headers.has('set-cookie'),false)
  assert.equal((await call(db,'start',member,'Claude')).status,409)
  assert.deepEqual(await (await call(db,'',{...member})).json(),result)
  const paused=await call(db,'pause')
  assert.equal((await paused.json()).summary,undefined)
  assert.equal((await (await call(db)).json()).state,'paused')
  const resumed=await call(db,'resume',member,'Claude',now+86400000)
  assert.deepEqual(await resumed.json(),{...result,now:now+86400000})
  const expiry=await call(db,'',member,'',now+month)
  assert.deepEqual(await expiry.json(),{state:'expired',expires:now+month,team:'Grok',now:now+month})
  assert.equal((await call(db,'resume',member,'',now+month)).status,403)
  assert.equal((await call(db,'start',member,'Gemini',now+month*30)).status,409)
  const changed=await call(db,'',{...member,email:'new@example.org'},'',now+month*30)
  assert.equal((await changed.json()).state,'expired')
})
test('two simultaneous starts cannot grant extra days or change teams',async()=>{
  const db=mockDB()
  const starts=await Promise.all(['Claude','OpenAI','Gemini','Grok'].map((team,i)=>call(db,'start',member,team,now+i)))
  assert.deepEqual(starts.map(r=>r.status).sort(),[200,409,409,409])
  const winner=await starts.find(r=>r.status===200).json()
  const lookup=await (await call(db,'',member,'',now+1000)).json()
  assert.equal(winner.team,lookup.team)
  assert.equal(winner.expires,lookup.expires)
  const stalled=await call(db,'',member,'',now,origin,'',{get(){throw Error()}})
  assert.equal((await stalled.json()).waiting,true)
})
test('a second account with the same mailbox gets no trial or private summary, even after expiry',async()=>{
  const db=mockDB()
  const first={id:'first',email:'Test.Name+label@gmail.com'}
  await call(db,'start',first)
  for(const email of ['testname@gmail.com','TEST.NAME@GOOGLEMAIL.COM','testname+new@gmail.com']){
    const other={id:'another',email}
    for(const action of ['','start','resume']){
      assert.deepEqual(await (await call(db,action,other,'Grok',now+2*month)).json(),{state:'used'})
    }
  }
  const keys=(await db.list()).blobs
  for(const {key} of keys){
    assert.doesNotMatch(key+JSON.stringify(await db.get(key)),/@|testname|first/i)
  }
  assert.deepEqual(await (await call(db)).json(),{state:'new'})
})
test('existing signed guest pass transfers once at the original date and cannot overwrite another trial',async()=>{
  const db=mockDB()
  const cookie=legacy('Claude',now-1000,'off')
  const fromBrowser=(action,user=member,c=cookie)=>call(db,action,user,'Grok',now,origin,c)
  assert.deepEqual(await (await fromBrowser('')).json(),{state:'new',previous:{team:'Claude',expires:now+month-1000}})
  const claimed=await fromBrowser('start')
  assert.match(claimed.headers.get('set-cookie'),/Max-Age=0/)
  const result=await claimed.json()
  assert.equal(result.state,'paused')
  assert.equal(result.team,'Claude')
  assert.equal(result.expires,now+month-1000)
  assert.deepEqual(await (await call(db)).json(),result)
  assert.deepEqual(await (await fromBrowser('',member,legacy())).json(),result)
  const other={id:'two',email:'other@example.org'}
  assert.deepEqual(await (await fromBrowser('',other,legacy('Claude'))).json(),{state:'new'})
  assert.equal((await (await fromBrowser('',other,cookie.replace('Claude','Gemini'))).json()).previous,undefined)
  const old=await fromBrowser('start',other,legacy('Gemini',now-month))
  assert.equal((await old.json()).state,'expired')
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
    const db=mockDB()
    await call(db,'start')
    await Promise.all(Array.from({length:10},()=>call(db)))
    assert.equal(calls,0)
    let job
    const r=await scores(new Request(origin+'/api/scores'),{waitUntil(p){job=p;throw Error()}})
    assert.equal(r.status,200)
    assert.equal((await r.json()).rows.length,4)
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

test('two aliases racing to start have only one successful owner and an interrupted insert can retry',async()=>{
  const db=mockDB()
  const attempts=await Promise.all(['a.b+mobile@gmail.com','ab@gmail.com'].map((email,i)=>call(db,'start',{email,id:'id'+i})))
  const results=await Promise.all(attempts.map(a=>a.json()))
  assert.deepEqual(results.map(a=>a.state).sort(),['active','used'])
  const failing={...db,async setJSON(key,...args){
    if(key.startsWith('trial/'))throw Error('interrupted')
    return db.setJSON(key,...args)
  }}
  await assert.rejects(call(failing,'start'))
  assert.equal((await (await call(db,'start')).json()).state,'active')
})
