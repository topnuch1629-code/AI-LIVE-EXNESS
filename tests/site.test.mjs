import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {current,leaderboard,teams,youtube} from '../public/js/core.mjs'
import scores from '../netlify/functions/scores.mjs'
import {handle,purge} from '../netlify/functions/partner.mjs'
import {mockDB,mockArchive} from '../scripts/mock.mjs'
const now=Date.parse("2026-12-21T09:10:00Z")
const bots=()=>Object.keys(teams).map(id=>({id,balance:10000,floating:0,apiTotal:3}))
const score=bots=>leaderboard({bots,updated_at_utc:new Date(now).toISOString()})
test('positive only with net, open losses and fractional cents',()=>{
 const b=bots()
 Object.assign(b[2],{balance:10915.19,floating:-7.99,apiTotal:22.0433})
 b[0].balance=10003;b[1].balance=10002
 assert.deepEqual(score(b).rows,[{id:'Gemini',gross:907.2,cost:22.0433,net:885.16}])
 assert.equal(score(b).total,4)
})
test('nothing positive and no fabricated fallback',()=>assert.deepEqual(score(bots()).rows,[]))
test('reject invalid data',()=>{
 const bad=bots();bad[0].apiTotal=null
 assert.throws(()=>score(bad));assert.throws(()=>score(bots().slice(0,3)))
 assert.equal(current(now-120001,now),false);assert.equal(current(now+26000,now),false)
})
test('misconfigured or external redirects fail closed',async()=>{
 for(const url of ['', 'https://example.org/', 'http://one.toexness.com/a/mock','https://one.toexness.com/a/mock?url=other']){
  const {start,call}=fixture(url)
  assert.equal((await (await call('access')).json()).configured,false)
  assert.equal((await start()).status,503)
 }
})
function fixture(destination='https://one.toexness.com/a/mock'){
 const env={EXNESS_PARTNER_URL:destination,ARENA_SESSION_KEY:'fixture-a'.repeat(5),ARENA_REVIEW_KEY:'fixture-b'.repeat(5)}
 const db=mockDB(),base='https://fixture.example'
 let cookie=''
 const call=async (path,fields={},opts={})=>{
   const origin=opts.origin||base
   const headers={cookie:opts.cookie??cookie,origin}
   if(opts.owner)headers.authorization='Bearer '+env.ARENA_REVIEW_KEY
   const req=new Request(base+'/api/'+path,{headers,...(path==='access'?{}:{method:'POST',body:path==='review'?JSON.stringify(fields):new URLSearchParams(fields)})})
   const res=await handle(req,opts.context??{},db,env,opts.now||now,undefined,mockArchive)
   if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0]
   return res
 }
 const review=async body=>call('review',body,{owner:true})
 const submit=()=>call('request',{date:'2026-12-21',suffix:'123456',consent:'on'})
 const start=()=>call('register',{eligible:'yes'})
 return {call,review,submit,db,start}
}
test('same origin registration, consent and signed cookie required',async()=>{
 const {call,submit,start}=fixture()
 assert.equal((await call('register')).status,400)
 assert.equal((await call('register',{eligible:'yes'},{origin:'https://other.example'})).status,403)
 assert.equal((await submit()).status,403)
 const redirect=await start();assert.equal(redirect.status,303)
 assert.match(redirect.headers.get('set-cookie'),/HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/)
 assert.equal((await call('request',{date:'2026-12-21',suffix:'12345678',consent:'on'})).status,400)
 assert.equal((await call('kit')).status,403)
})
test('manual approval, private data deletion, duplicate and cross-user protection',async()=>{
 const {start,submit,call,review,db}=fixture()
 await start();assert.equal((await submit()).status,201);assert.equal((await submit()).status,409)
 assert.equal((await call('kit')).status,403)
 assert.equal((await call('review',{action:'list'})).status,401)
 const {items}=await (await review({action:'list'})).json()
 assert.equal(items.length,1);const id=items[0].id
 const req={action:'approved',id}
 assert.equal((await review(req)).status,400)
 req.checked=true
 assert.equal((await review(req)).status,200)
 assert.equal((await review(req)).status,409)
 assert.equal((await db.get('requests/'+id)).suffix,undefined)
 assert.equal((await call('kit',{},{cookie:''})).status,403)
 assert.equal((await call('kit',{},{context:{geo:{country:{code:'TH'}}}})).status,200)
 const kit=await call('kit')
 assert.equal(kit.status,200)
 assert.equal(Buffer.from(await kit.arrayBuffer()).subarray(0,2).toString(),'PK')
 assert.equal((await call('kit',{},{now:now+31*86400000})).status,403)
 await call('erase')
 assert.equal((await call('kit')).status,403)
})
test('declined is locked and expired data is purged',async()=>{
 const {start,submit,call,review,db}=fixture()
 await start();await submit()
 const {items:[row]}=await (await review({action:'list'})).json()
 assert.equal((await review({action:'declined',checked:true,id:row.id})).status,200)
 assert.equal((await call('kit')).status,403)
 await purge(db,now+31*86400000)
 assert.equal((await db.list()).blobs.length,0)
})
test('Thailand, Australia, other countries and missing location all reach the same partner handoff',async()=>{
 for(const code of ['TH','AU','US','GB','MY','ZA','XX',undefined]){
  const {call}=fixture()
  const context=code?{geo:{country:{code}}}:{}
  const state=await (await call('access',{},{context})).json()
  assert.deepEqual(state,{available:true,state:'none',configured:true,erasable:false})
  const redirect=await call('register',{eligible:'yes'},{context})
  assert.equal(redirect.status,303)
  assert.equal(redirect.headers.get('location'),'https://one.toexness.com/a/mock')
  assert.equal((await (await call('access',{},{context})).json()).state,'started')
  assert.equal((await call('kit',{},{context})).status,403)
 }
})
test('registration and status never read geolocation',async()=>{
 const {call,review}=fixture()
 const context={get geo(){throw Error('Unexpected location lookup')}}
 assert.equal((await call('access',{},{context})).status,200)
 assert.equal((await call('register',{eligible:'yes'},{context})).status,303)
 assert.equal((await (await review({action:'list'})).json()).destination,'https://one.toexness.com/a/mock')
})
test('trimmed or non-10000 history[0] does not reject valid scores',()=>{
 const b=bots()
 Object.assign(b[2],{balance:10500,floating:10,apiTotal:5,history:[10250,10490]})
 assert.deepEqual(score(b).rows,[{id:'Gemini',gross:510,cost:5,net:505}])
})
test('YouTube config matches index.html and docs/YouTube.md',async()=>{
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8')
 const doc=await readFile(new URL('../docs/YouTube.md',import.meta.url),'utf8')
 assert.ok(html.includes(youtube.watchUrl),'index.html missing youtube.watchUrl')
 assert.ok(html.includes(youtube.liveUrl),'index.html missing youtube.liveUrl')
 assert.ok(doc.includes('watch?v='+youtube.videoId),'docs/YouTube.md videoId mismatch')
 assert.ok(doc.includes(youtube.channelId),'docs/YouTube.md channelId mismatch')
})
test('scores endpoint returns expected browser and durable CDN cache headers',async()=>{
 const orig=globalThis.fetch
 globalThis.fetch=async()=>Response.json({updated_at_utc:new Date().toISOString(),bots:bots()})
 try{
  const res=await scores(new Request('https://fixture.example/api/scores'))
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'public, max-age=15, stale-while-revalidate=30')
  assert.equal(res.headers.get('netlify-cdn-cache-control'),'public, durable, s-maxage=30, stale-while-revalidate=60')
 }finally{globalThis.fetch=orig}
})
