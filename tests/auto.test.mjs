import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,verify} from 'node:crypto'
import {preferred} from '../public/js/language.mjs'
import {handle,purge} from '../netlify/functions/partner.mjs'
import {teams,attributionSources,normalizeSource} from '../public/js/core.mjs'
import {mockDB,mockArchive} from '../scripts/mock.mjs'
import locale from '../netlify/functions/locale.mjs'
const clock=Date.parse('2026-12-21T09:10:00Z')
const base='https://unit.example',account='123456789'
function setup(rows=[],remote=true,archive=mockArchive,metricsDb=null){
 const db=mockDB()
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const env={ARENA_SESSION_KEY:'x'.repeat(40),ARENA_REVIEW_KEY:'y'.repeat(40),EXNESS_PARTNER_URL:'https://one.toexness.com/a/mock'}
 if(remote)Object.assign(env,{EXNESS_REPORT_ID:'test',EXNESS_REPORT_ORIGIN:'https://reports.example',EXNESS_REPORT_PKCS8:privateKey.export({format:'der',type:'pkcs8'}).toString('base64')})
 const calls=[]
 const send=async(url,req)=>{
   const payload=Buffer.from(req.headers['EXN-DATA'],'base64url')
   calls.push({url,method:req.method,signed:verify(null,payload,publicKey,Buffer.from(req.headers['EXN-SIGN'],'base64url')),body:JSON.parse(payload.toString())})
   if(rows==='offline')throw Error('Unavailable')
   return Response.json({data:rows})
 }
 let cookie=''
 async function call(route,fields={},owner=false,at=clock){
   const headers={cookie,origin:base}
   if(owner)headers.authorization='Bearer '+env.ARENA_REVIEW_KEY
   const req=new Request(base+'/api/'+route,{headers,...(route==='access'?{}:{method:'POST',body:route==='review'?JSON.stringify(fields):new URLSearchParams(fields)})})
   const r=await handle(req,{ip:'192.0.2.5'},db,env,at,send,archive,metricsDb)
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
   return r
 }
 const check=(id=account,at=clock)=>call('verify-account',{account:id,consent:'on'},false,at)
 return {db,calls,call,check}
}
test('direct verification signs a read-only client report and issues download access',async()=>{
 const {calls,check,call,db}=setup([{client_account:account,partner_code:'mock'}])
 assert.equal((await call('kit')).status,403)
 const r=await check()
 assert.deepEqual(await r.json(),{state:'approved'})
 assert.equal(calls.length,1)
 const sent=calls[0]
 assert.equal(sent.method,'GET');assert.ok(sent.signed)
 assert.equal(sent.body.path,'/v1/partnership/reports/clients/accounts?limit=10&offset=0&partner_code=mock&client_account='+account)
 assert.equal(sent.url,'https://reports.example'+sent.body.path)
 assert.equal((await call('kit')).status,200)
 for(const {key} of (await db.list()).blobs)assert.ok(!JSON.stringify([key,await db.get(key)]).includes(account))
 await call('erase');assert.equal((await call('kit')).status,403)
})
test('unmatched full account, wrong referral, no report or failed API never grant access',async()=>{
 for(const rows of [[],[{client_account:'987456789',partner_code:'mock'}],[{client_account:account,partner_code:'other'}],'offline',null]){
   const {call,check}=setup(rows);const d=await (await check()).json()
   assert.notEqual(d.state,'approved');assert.equal((await call('kit')).status,403)
 }
})
test('consent, account format and attempt limits',async()=>{
 const {call,calls,check,db}=setup([])
 assert.equal((await call('verify-account',{account})).status,400)
 assert.equal((await check('notnumber')).status,400)
 for(let i=0;i<6;i++)await check()
 assert.equal((await check()).status,429);assert.equal(calls.length,6)
 await purge(db,clock+901000)
 assert.equal((await db.list()).blobs.length,0)
 assert.equal((await check(account,clock+901000)).status,200)
})
test('owner-verified roster works without API keys and does not expose numbers',async()=>{
 const {call,calls,check,db}=setup([],false)
 const put={action:'roster',checked:true,accounts:[account]}
 assert.equal((await check()).status,503)
 assert.equal((await call('review',put)).status,401)
 assert.equal((await call('review',put,true)).status,200)
 assert.ok(!JSON.stringify(await db.get('roster/mock')).includes(account))
 assert.equal((await (await check()).json()).state,'approved')
 assert.equal((await call('kit')).status,200)
 assert.equal(calls.length,0)
})
test('explicit language wins, Thai browser or Thai region defaults to Thai',async()=>{
 assert.equal(preferred(null,['th-TH'],false),'th')
 assert.equal(preferred(null,['en-GB'],true),'th')
 assert.equal(preferred(null,['en-US'],false),'en')
 assert.equal(preferred('en',['th-TH'],true),'en')
 assert.equal(preferred('th',['en'],false),'th')
 assert.deepEqual(await locale(null,{geo:{country:{code:'TH'}}}).json(),{th:true})
 assert.deepEqual(await locale(null,{}).json(),{th:false})
})
test('the owner can check connectivity without exposing a row or unlocking the kit',async()=>{
 const {call,calls}=setup([{client_account:account,partner_code:'mock',comment:'internal'}])
 const probe={action:'probe',client_account:account,partner_code:'ignored'}
 assert.equal((await call('review',probe)).status,401)
 assert.equal(calls.length,0)
 const r=await call('review',probe,true)
 assert.deepEqual(await r.json(),{status:200,connected:true,hasReferrals:true})
 assert.equal(r.headers.get('set-cookie'),null)
 assert.equal(calls.length,1)
 assert.equal(calls[0].method,'GET')
 assert.ok(calls[0].signed)
 assert.equal(calls[0].body.path,'/v1/partnership/reports/clients/accounts?limit=1&offset=0&partner_code=mock')
 assert.equal((await call('kit')).status,403)
})
test('owner check distinguishes a valid empty report from a failed request',async()=>{
 for(const [rows,connected] of [[[],true],['offline',false],[null,false]]){
   const {call}=setup(rows)
   const res=await (await call('review',{action:'probe'},true)).json()
   assert.equal(res.connected,connected)
   assert.equal(res.hasReferrals,connected?false:null)
   assert.equal((await call('kit')).status,403)
 }
})

test('a build without the private kit cannot serve a placeholder to an approved visitor',async()=>{
 const {call,check}=setup([{client_account:account,partner_code:'mock'}],true,'')
 assert.equal((await call('kit')).status,403)
 assert.equal((await (await check()).json()).state,'approved')
 const result=await call('kit')
 assert.equal(result.status,503)
 assert.equal(result.headers.get('content-disposition'),null)
})
test('owner checks the bundled kit without issuing a session or exposing its bytes',async()=>{
 const {call,calls}=setup()
 const body={action:'kit-status'}
 assert.equal((await call('review',body)).status,401)
 const r=await call('review',body,true)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('set-cookie'),null)
 const result=await r.json()
 assert.deepEqual(Object.keys(result).sort(),['bytes','sha256'])
 assert.equal(result.bytes,22)
 assert.match(result.sha256,/^[0-9a-f]{64}$/)
 assert.equal((await call('kit')).status,403)
 assert.equal(calls.length,0)
 assert.equal((await setup([],false,'').call('review',body,true)).status,503)
})
test('a production build contains the verified server artifact and keeps it outside public assets',async t=>{
 if(process.env.CONTEXT!=='production')return t.skip('Checked on production builds only')
 const {default:kit}=await import('../netlify/lib/kit.mjs')
 const {readdir,readFile}=await import('node:fs/promises')
 const {createHash}=await import('node:crypto')
 const data=Buffer.from(kit,'base64')
 assert.ok(data.length>0,'Missing production archive')
 const fingerprint=createHash('sha256').update(data).digest('hex')
 const descriptor=JSON.parse(process.env.ARENA_PRIVATE_RELEASE_1)
 assert.ok(fingerprint===descriptor.sha256,'Wrong function archive')
 const root=new URL('../public/',import.meta.url)
 const paths=await readdir(root,{recursive:true,withFileTypes:true})
 for(const entry of paths){
   assert.ok(!entry.isSymbolicLink(),'Unexpected public symlink')
   if(!entry.isFile())continue
   const file=await readFile(entry.parentPath+'/'+entry.name)
   assert.ok(!file.includes(data)&&!file.includes(kit)&&!file.includes(descriptor.zip),'Private archive in published files')
 }
})
test('enforces 2048-byte streamed body limit without content-length while allowing 40x20-digit roster and bodyless erase',async()=>{
 const {call}=setup([])
 const accounts=Array.from({length:40},(_,i)=>'1'+String(i).padStart(19,'0'))
 const okRoster=await call('review',{action:'roster',checked:true,accounts},true)
 assert.equal(okRoster.status,200)
 assert.deepEqual(await okRoster.json(),{count:40})
 assert.equal((await call('erase')).status,200)
 const env={ARENA_SESSION_KEY:'x'.repeat(40),ARENA_REVIEW_KEY:'y'.repeat(40),EXNESS_PARTNER_URL:'https://one.toexness.com/a/mock'}
 const stream=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('a'.repeat(2049)));c.close()}})
 const bigReq=new Request(base+'/api/verify-account',{method:'POST',headers:{origin:base,'content-type':'application/x-www-form-urlencoded'},body:stream,duplex:'half'})
 assert.equal(bigReq.headers.get('content-length'),null)
 const res=await handle(bigReq,{ip:'192.0.2.5'},mockDB(),env,clock)
 assert.equal(res.status,413)
})
test('rate limiting handles undefined ctx safely without trusting x-forwarded-for',async()=>{
 const db=mockDB()
 const env={ARENA_SESSION_KEY:'x'.repeat(40),ARENA_REVIEW_KEY:'y'.repeat(40),EXNESS_PARTNER_URL:'https://one.toexness.com/a/mock'}
 const send=async()=>Response.json({data:[]})
 for(let i=0;i<6;i++){
  const req=new Request(base+'/api/verify-account',{method:'POST',headers:{origin:base,'content-type':'application/x-www-form-urlencoded','x-forwarded-for':'198.51.100.'+i},body:new URLSearchParams({account,consent:'on'})})
  const res=await handle(req,undefined,db,env,clock,send,mockArchive)
  assert.equal(res.status,503)
 }
 const seventh=new Request(base+'/api/verify-account',{method:'POST',headers:{origin:base,'content-type':'application/x-www-form-urlencoded','x-forwarded-for':'203.0.113.9'},body:new URLSearchParams({account,consent:'on'})})
 assert.equal((await handle(seventh,undefined,db,env,clock,send,mockArchive)).status,429)
})
test('purge paginates and batches deletion across pages',async()=>{
 const db=mockDB(5)
 for(let i=0;i<18;i++)await db.setJSON('requests/r'+i,{expires:clock-1})
 for(let i=0;i<7;i++)await db.setJSON('limits/l'+i,{expires:clock-1})
 await db.setJSON('requests/keep',{expires:clock+60000})
 await db.setJSON('limits/keep',{expires:clock+60000})
 await purge(db,clock)
 const remaining=(await db.list()).blobs.map(b=>b.key).sort()
 assert.deepEqual(remaining,['limits/keep','requests/keep'])
})

test('daily aggregate metrics increment cleanly with zero PII and leave arena-access-v1 untouched',async()=>{
 const metricsDb=mockDB()
 const unmatched=setup([],true,mockArchive,metricsDb)
 assert.equal((await unmatched.call('register',{eligible:'yes'})).status,303)
 for(let i=0;i<6;i++)assert.equal((await unmatched.check()).status,200)
 assert.equal((await unmatched.check()).status,429)
 assert.equal((await unmatched.call('request',{date:'2026-12-21',suffix:'654321',consent:'on'})).status,201)
 const off=setup('offline',true,mockArchive,metricsDb)
 assert.equal((await off.check()).status,503)
 const ok=setup([{client_account:account,partner_code:'mock'}],true,mockArchive,metricsDb)
 assert.equal((await (await ok.check()).json()).state,'approved')
 assert.equal((await ok.call('kit')).status,200)
 assert.equal((await ok.call('review',{action:'metrics'})).status,401)
 const res=await ok.call('review',{action:'metrics'},true)
 assert.equal(res.status,200)
 const body=await res.json()
 assert.equal(body.available,true)
 assert.deepEqual(body.days,[{date:'2026-12-21',register:1,verify_match:1,verify_unmatched:6,verify_limited:1,verify_offline:1,request:1,kit:1}])
 const metricBlobs=(await metricsDb.list()).blobs
 assert.deepEqual(metricBlobs.map(b=>b.key),['daily/2026-12-21'])
 const serialized=JSON.stringify(await metricsDb.get('daily/2026-12-21'))
 assert.ok(!serialized.includes(account)&&!serialized.includes('192.0.2.5')&&!serialized.includes('654321'))
 assert.equal((await ok.db.list({prefix:'daily/'})).blobs.length,0)
 await purge(unmatched.db,clock+31*86400000)
 assert.equal((await unmatched.db.list()).blobs.length,0)
 assert.equal((await metricsDb.list()).blobs.length,1)
})
test('metrics failures and bounded CAS collisions fail open without blocking visitor flows',async()=>{
 const broken={
   async getWithMetadata(){throw Error('boom')},
   async setJSON(){throw Error('boom')},
   async list(){throw Error('boom')},
   async get(){throw Error('boom')}
 }
 const s1=setup([{client_account:account,partner_code:'mock'}],true,mockArchive,broken)
 assert.equal((await s1.call('register',{eligible:'yes'})).status,303)
 assert.equal((await (await s1.check()).json()).state,'approved')
 assert.equal((await s1.call('kit')).status,200)
 assert.deepEqual(await (await s1.call('review',{action:'metrics'},true)).json(),{available:false,days:[]})
 let writes=0
 const colliding={
   async getWithMetadata(){return null},
   async setJSON(){writes++;return {modified:false}},
   async list(){return {blobs:[]}},
   async get(){return null}
 }
 const s2=setup([{client_account:account,partner_code:'mock'}],true,mockArchive,colliding)
 assert.equal((await (await s2.check()).json()).state,'approved')
 assert.equal(writes,3)
})
test('onboarding UI preserves MT5 input, differentiates errors, documents starter kit and keeps presenters unchanged',async()=>{
 const {readFile}=await import('node:fs/promises')
 const app=await readFile(new URL('../public/js/app.mjs',import.meta.url),'utf8')
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8')
 const core=await readFile(new URL('../public/js/core.mjs',import.meta.url),'utf8')
 const submitBlock=app.slice(app.indexOf("$('#accountForm').onsubmit"))
 assert.ok(submitBlock.indexOf("fetch('/api/verify-account'")<submitBlock.indexOf('form.reset()'))
 assert.ok(submitBlock.includes('.json().catch(()=>({}))'))
 assert.ok(app.includes("$('#verification').dataset.state=verification"))
 assert.ok(app.includes('CGNAT'))
 assert.ok(app.includes("timeZoneName:'short'")&&app.includes("' UTC'"))
 assert.ok(app.includes("$('#returningShortcut').onclick"))
 assert.ok(app.includes("$('#request').close();$('#register-exness').scrollIntoView"))
 for(const host of ['Cole','Miller','Kin','Jane'])assert.ok(core.includes(`host:'${host}'`))
 for(const f of ['Start.cmd','agent.py','requirements.txt','README.md','test_agent.py','LICENSE'])assert.ok(html.includes(f))
 assert.ok(!html.includes('demo-agent'))
 for(const id of ['returningShortcut','kitDetails','recoveryNote','mobileBar'])assert.ok(html.includes(`id="${id}"`))
})


test('normalizeSource enforces bounded 7-bucket allowlist and collapses arbitrary/PII values to other',()=>{
 assert.deepEqual(attributionSources,['yt-live','yt-desc','google','guide','replay','direct','other'])
 for(const empty of ['',null,undefined,123,{},[],'   ','\t\n'])assert.equal(normalizeSource(empty),'direct')
 for(const [raw,expected] of [
  ['yt-live','yt-live'],
  [' YT-DESC ','yt-desc'],
  ['Google','google'],
  ['guide','guide'],
  ['REPLAY','replay'],
  ['direct','direct'],
  ['other','other']
 ])assert.equal(normalizeSource(raw),expected)
 for(const raw of ['user@example.com','secret=123','https://evil.example/?token=abc','facebook','__proto__','constructor','x'.repeat(200)]){
  assert.equal(normalizeSource(raw),'other')
 }
})

test('partner.mjs bounded utm_source attribution counts only register, handles legacy blobs, and aggregates 90-day totals with zero PII',async()=>{
 const metricsDb=mockDB()
 // Seed a legacy daily blob without sources and a >90-day blob that must be excluded from 90-day totals
 await metricsDb.setJSON('daily/2026-12-20',{register:2,verify_match:1,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:1})
 await metricsDb.setJSON('daily/2026-12-19',{register:1,verify_match:0,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:0,sources:{'yt-live':'corrupt',google:3}})
 for(let i=1;i<=90;i++){
  const d=new Date(clock-i*86400000).toISOString().slice(0,10)
  if(d<'2026-12-19')await metricsDb.setJSON('daily/'+d,{register:0,verify_match:0,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:0,sources:{direct:0}})
 }
 await metricsDb.setJSON('daily/2025-01-01',{register:99,verify_match:0,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:0,sources:{'yt-live':99}})

 const allowed=['yt-live','yt-desc','google','guide','replay','direct']
 for(const src of allowed){
  const s=setup([],true,mockArchive,metricsDb)
  assert.equal((await s.call('register',{eligible:'yes',source:src})).status,303)
 }
 // Arbitrary/PII strings must collapse strictly to 'other' and never be stored raw
 for(const pii of ['user@example.com','secret=123','utm_campaign=leak']){
  const s=setup([],true,mockArchive,metricsDb)
  assert.equal((await s.call('register',{eligible:'yes',source:pii})).status,303)
 }
 // Registering on legacy day 2026-12-20 (without existing sources field) preserves legacy counts and initializes sources cleanly
 const legacyDay=Date.parse('2026-12-20T12:00:00Z')
 const legacyReg=setup([],true,mockArchive,metricsDb)
 assert.equal((await legacyReg.call('register',{eligible:'yes',source:'guide'},false,legacyDay)).status,303)

 // verify-account, request, and kit MUST NOT double-count sources
 const flow=setup([{client_account:account,partner_code:'mock'}],true,mockArchive,metricsDb)
 assert.equal((await flow.call('register',{eligible:'yes',source:'yt-live'})).status,303)
 assert.equal((await flow.call('request',{date:'2026-12-21',suffix:'112233',consent:'on',source:'yt-live'})).status,201)
 assert.equal((await (await flow.call('verify-account',{account,consent:'on',source:'yt-live'})).json()).state,'approved')
 assert.equal((await flow.call('kit',{source:'yt-live'})).status,200)

 const res=await flow.call('review',{action:'metrics'},true)
 assert.equal(res.status,200)
 const body=await res.json()
 assert.equal(body.available,true)
 assert.equal(body.days.length,90)
 const today=body.days.find(d=>d.date==='2026-12-21')
 assert.deepEqual(Object.keys(today).sort(),['date','kit','register','request','verify_limited','verify_match','verify_offline','verify_unmatched'])
 assert.deepEqual(today,{date:'2026-12-21',register:10,verify_match:1,verify_unmatched:0,verify_limited:0,verify_offline:0,request:1,kit:1})
 const d20=body.days.find(d=>d.date==='2026-12-20')
 assert.deepEqual(d20,{date:'2026-12-20',register:3,verify_match:1,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:1})
 assert.deepEqual(body.sources,{
  'yt-live':2,
  'yt-desc':1,
  google:4,
  guide:2,
  replay:1,
  direct:1,
  other:3
 })
 const rawBlob=JSON.stringify(await metricsDb.get('daily/2026-12-21'))+JSON.stringify(body)
 assert.ok(!rawBlob.includes('user@example.com')&&!rawBlob.includes('secret=123')&&!rawBlob.includes('utm_campaign=leak'))
})