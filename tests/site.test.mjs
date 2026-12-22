import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile} from 'node:fs/promises'
import {current,leaderboard,teams,youtube} from '../public/js/core.mjs'
import {registerTranslations,t} from '../public/js/language.mjs'
const execFileAsync=promisify(execFile)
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
test('extracts verified live-state optional telemetry without fabricating missing fields',()=>{
 const b=bots()
 Object.assign(b[2],{
  balance:10598.66,floating:150.33,apiTotal:22.6555,
  model:' gemini-4-neon ',apiToday:2.77924,apiCap:5,wins:39,losses:28,entries:69,cycles:237,
  profitFactor:1.284,bestTrade:273.026,
  openPositions:[{symbol:'XAUUSD',side:'SELL',volume:0.1,pnl:120.02},{symbol:'AUDJPY',side:'SELL',volume:1.3,pnl:53.91},{symbol:'USOIL',side:'SELL',volume:0.4,pnl:-23.6}],
  budgetMode:' NORMAL_24H_PACE '
 })
 Object.assign(b[0],{
  balance:10100,floating:0,apiTotal:10
 })
 // Non-positive team with full telemetry must still be excluded by positive-only filter
 Object.assign(b[1],{
  balance:9934.18,floating:0,apiTotal:12.9663,
  model:'gpt-6.3-astra',apiToday:1.9871,apiCap:5,wins:3,losses:3,entries:6,cycles:361,
  profitFactor:0.52,bestTrade:66.12,openPositions:[],budgetMode:'NORMAL_24H_PACE'
 })
 assert.deepEqual(score(b).rows,[
  {
   id:'Gemini',gross:748.99,cost:22.6555,net:726.33,
   model:'gemini-4-neon',apiToday:2.7792,apiCap:5,wins:39,losses:28,entries:69,cycles:237,
   profitFactor:1.28,bestTrade:273.03,openPositions:3,budgetMode:'NORMAL_24H_PACE'
  },
  {id:'Claude',gross:100,cost:10,net:90}
 ])
})
test('ignores null and invalid optional telemetry fields safely',()=>{
 const b=bots()
 Object.assign(b[2],{
  balance:10500,floating:0,apiTotal:10,
  model:'   ',apiToday:-0.5,apiCap:0,wins:3.5,losses:-1,entries:'6',cycles:null,
  profitFactor:-0.1,bestTrade:Number.NaN,openPositions:3,budgetMode:null
 })
 Object.assign(b[0],{
  balance:10200,floating:0,apiTotal:5,
  model:null,apiToday:0,apiCap:2.5,wins:0,losses:0,entries:0,cycles:10,
  profitFactor:0,bestTrade:-12.346,openPositions:[],budgetMode:'THROTTLED'
 })
 assert.deepEqual(score(b).rows,[
  {id:'Gemini',gross:500,cost:10,net:490},
  {id:'Claude',gross:200,cost:5,net:195,apiToday:0,apiCap:2.5,wins:0,losses:0,entries:0,cycles:10,profitFactor:0,bestTrade:-12.35,openPositions:0,budgetMode:'THROTTLED'}
 ])
})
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
test('SEO guide page is linked, listed in sitemap, and preserves presenters and disclosures',async()=>{
 const guide=await readFile(new URL('../public/guide.html',import.meta.url),'utf8')
 const sitemap=await readFile(new URL('../public/sitemap.xml',import.meta.url),'utf8')
 const index=await readFile(new URL('../public/index.html',import.meta.url),'utf8')
 assert.ok(sitemap.includes('https://ai-arena.live/guide'))
 assert.ok(!sitemap.includes('/guide.html'))
 assert.ok(index.includes('href="/guide"'))
 assert.ok(guide.includes(youtube.liveUrl))
 for(const host of ['Cole','Miller','Kin','Jane'])assert.ok(guide.includes(`<td>${host}</td>`))
 assert.ok(!guide.includes('<script>')&&!guide.includes('demo-agent'))
 assert.ok(guide.includes('not owned or operated by Exness')&&guide.includes('18+ only'))
})

const ORIGIN='https://ai-arena.live'
const readPublic=p=>readFile(new URL('../public/'+p,import.meta.url),'utf8')
const readPublicBuf=p=>readFile(new URL('../public/'+p,import.meta.url))

test('build-pages.mjs generates deterministic static HTML and sitemap without changing timestamps',async()=>{
 const targets=[
  'index.html','th/index.html',
  'guide.html','th/guide.html',
  'replay.html','th/replay.html',
  'methodology.html','th/methodology.html',
  'terms.html','th/terms.html',
  'sitemap.xml'
 ]
 const before=await Promise.all(targets.map(readPublic))
 await execFileAsync(process.execPath,[new URL('../scripts/build-pages.mjs',import.meta.url).pathname])
 const after=await Promise.all(targets.map(readPublic))
 for(let i=0;i<targets.length;i++)assert.equal(after[i],before[i],`${targets[i]} changed across deterministic rebuild`)
})

test('all 8 indexable bilingual pages satisfy SEO, hreflang, font preload, favicon, JSON-LD and CSP rules',async()=>{
 const routes=[
  {file:'index.html',lang:'en',enUrl:ORIGIN+'/',thUrl:ORIGIN+'/th/'},
  {file:'th/index.html',lang:'th',enUrl:ORIGIN+'/',thUrl:ORIGIN+'/th/'},
  {file:'guide.html',lang:'en',enUrl:ORIGIN+'/guide',thUrl:ORIGIN+'/th/guide'},
  {file:'th/guide.html',lang:'th',enUrl:ORIGIN+'/guide',thUrl:ORIGIN+'/th/guide'},
  {file:'replay.html',lang:'en',enUrl:ORIGIN+'/replay',thUrl:ORIGIN+'/th/replay'},
  {file:'th/replay.html',lang:'th',enUrl:ORIGIN+'/replay',thUrl:ORIGIN+'/th/replay'},
  {file:'methodology.html',lang:'en',enUrl:ORIGIN+'/methodology',thUrl:ORIGIN+'/th/methodology'},
  {file:'th/methodology.html',lang:'th',enUrl:ORIGIN+'/methodology',thUrl:ORIGIN+'/th/methodology'}
 ]
 for(const {file,lang,enUrl,thUrl} of routes){
  const html=await readPublic(file)
  const selfUrl=lang==='th'?thUrl:enUrl
  assert.ok(html.includes(`<html lang="${lang}" data-page-lang="${lang}">`),`${file} lang/data-page-lang mismatch`)
  assert.ok(!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html),`${file} unexpectedly marked noindex`)
  assert.ok(html.includes(`<link rel="canonical" href="${selfUrl}">`),`${file} canonical mismatch`)
  assert.ok(html.includes(`<link rel="alternate" hreflang="en" href="${enUrl}">`),`${file} hreflang=en missing`)
  assert.ok(html.includes(`<link rel="alternate" hreflang="th" href="${thUrl}">`),`${file} hreflang=th missing`)
  assert.ok(html.includes(`<link rel="alternate" hreflang="x-default" href="${enUrl}">`),`${file} hreflang=x-default missing`)
  assert.ok(html.includes(`<meta property="og:locale" content="${lang==='th'?'th_TH':'en_US'}">`),`${file} og:locale mismatch`)
  assert.ok(html.includes(`<meta property="og:locale:alternate" content="${lang==='th'?'en_US':'th_TH'}">`),`${file} og:locale:alternate mismatch`)
  assert.match(html,/<meta property="og:image:alt" content="[^"]+">/,`${file} missing og:image:alt`)
  assert.ok(html.includes('<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" sizes="180x180">'),`${file} missing apple-touch-icon`)
  assert.ok(html.includes('<link rel="icon" href="/assets/favicon-48.png" type="image/png" sizes="48x48">'),`${file} missing favicon-48`)
  assert.ok(html.includes('<link rel="icon" href="/assets/favicon-96.png" type="image/png" sizes="96x96">'),`${file} missing favicon-96`)
  const fontPreloads=[...html.matchAll(/<link[^>]*data-lang-font="1"[^>]*>/g)].map(m=>m[0])
  assert.equal(fontPreloads.length,2,`${file} should have exactly 2 language-matched font preloads`)
  if(lang==='en'){
   assert.ok(fontPreloads.some(l=>l.includes('/assets/type/display.woff2'))&&fontPreloads.some(l=>l.includes('/assets/type/body.woff2')),`${file} missing EN fonts`)
   assert.ok(!fontPreloads.some(l=>l.includes('thai')),`${file} should not preload Thai fonts`)
  }else{
   assert.ok(fontPreloads.some(l=>l.includes('/assets/type/thai-heading.woff2'))&&fontPreloads.some(l=>l.includes('/assets/type/thai.woff2')),`${file} missing TH fonts`)
   assert.ok(!fontPreloads.some(l=>l.includes('display.woff2')||l.includes('body.woff2')),`${file} should not preload EN fonts`)
  }
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  let ldCount=0
  for(const [,attrs,body] of scripts){
   if(/type="application\/ld\+json"/.test(attrs)){
    ldCount++
    const parsed=JSON.parse(body)
    assert.equal(parsed['@context'],'https://schema.org',`${file} invalid JSON-LD context`)
    assert.ok(!/AggregateRating|FAQPage/.test(body),`${file} contains restricted JSON-LD type`)
   }else{
    assert.ok(/type="module"/.test(attrs)&&/src="[^"]+"/.test(attrs)&&body.trim()==='',`${file} has inline executable script`)
   }
  }
  assert.ok(ldCount>=1,`${file} missing JSON-LD`)
 }
 for(const [file,expected] of [['assets/favicon-48.png',48],['assets/favicon-96.png',96],['assets/apple-touch-icon.png',180]]){
  const buf=await readPublicBuf(file)
  assert.equal(buf.subarray(0,8).toString('hex'),'89504e470d0a1a0a',`${file} invalid PNG header`)
  assert.equal(buf.subarray(12,16).toString('ascii'),'IHDR',`${file} missing IHDR`)
  assert.equal(buf.readUInt32BE(16),expected,`${file} width mismatch`)
  assert.equal(buf.readUInt32BE(20),expected,`${file} height mismatch`)
 }
})

test('sitemap.xml includes lastmod and all 8 Pretty URLs with bidirectional xhtml:link alternates',async()=>{
 const sitemap=await readPublic('sitemap.xml')
 const pairs=[
  [ORIGIN+'/',ORIGIN+'/th/',ORIGIN+'/'],
  [ORIGIN+'/guide',ORIGIN+'/th/guide',ORIGIN+'/guide'],
  [ORIGIN+'/replay',ORIGIN+'/th/replay',ORIGIN+'/replay'],
  [ORIGIN+'/methodology',ORIGIN+'/th/methodology',ORIGIN+'/methodology']
 ]
 const urls=[...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m=>m[1])
 assert.equal(urls.length,8)
 for(const [en,th,xdef] of pairs){
  for(const loc of [en,th]){
   const block=urls.find(u=>u.includes(`<loc>${loc}</loc>`))
   assert.ok(block,`sitemap missing ${loc}`)
   assert.match(block,/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/,`sitemap ${loc} missing lastmod`)
   assert.ok(block.includes(`<xhtml:link rel="alternate" hreflang="en" href="${en}"/>`),`sitemap ${loc} missing en alternate`)
   assert.ok(block.includes(`<xhtml:link rel="alternate" hreflang="th" href="${th}"/>`),`sitemap ${loc} missing th alternate`)
   assert.ok(block.includes(`<xhtml:link rel="alternate" hreflang="x-default" href="${xdef}"/>`),`sitemap ${loc} missing x-default alternate`)
  }
 }
})

test('R1 fixes: guide icons/headings, ?v=2.0.1 alignment, login mode, sizes, terms links, tap targets, headers & docs',async()=>{
 for(const file of ['guide.html','th/guide.html']){
  const g=await readPublic(file)
  const watchMatch=g.match(/<a[^>]*class="btn topWatch"[^>]*>[\s\S]*?<\/a>/)
  assert.ok(watchMatch,`${file} missing .topWatch`)
  assert.ok(watchMatch[0].includes('aria-label=')&&watchMatch[0].includes('<svg'),`${file} .topWatch missing svg or aria-label`)
  const trouble=g.match(/<section[^>]*id="troubleshooting"[^>]*>([\s\S]*?)<\/section>/)
  assert.ok(trouble,`${file} missing #troubleshooting`)
  assert.equal((trouble[1].match(/<h2\b/g)||[]).length,1,`${file} #troubleshooting should have exactly 1 <h2>`)
 }
 const htmlFiles=['index.html','th/index.html','guide.html','th/guide.html','replay.html','th/replay.html','methodology.html','th/methodology.html','follow.html','review.html','terms.html','th/terms.html']
 for(const file of htmlFiles){
  const html=await readPublic(file)
  for(const m of html.matchAll(/(?:href|src)="(\/(?:styles\.css|follow\.css|js\/[^"]+\.mjs)[^"]*)"/g)){
   assert.ok(m[1].endsWith('?v=2.0.1'),`${file} asset ${m[1]} missing ?v=2.0.1`)
  }
 }
 const jsFiles=['app.mjs','guide.mjs','replay-preview.mjs','follow.mjs','membership.mjs','review.mjs','trade-history.mjs','candle-chart.mjs','candle-worker.mjs']
 for(const file of jsFiles){
  const code=await readPublic('js/'+file)
  for(const m of code.matchAll(/(?:from\s+['"]|new Worker\(['"])([^'"]+\.mjs(?:\?[^'"]*)?)['"]/g)){
   if(m[1].includes('gotrue.mjs'))assert.ok(m[1].endsWith('?v=1.0.2'))
   else assert.ok(m[1].endsWith('?v=2.0.1'),`js/${file} import ${m[1]} missing ?v=2.0.1`)
  }
 }
 const membership=await readPublic('js/membership.mjs')
 assert.ok(membership.includes("new URLSearchParams(location.search).get('mode')")&&membership.includes("queryMode==='login'?'login'"))
 const followHtml=await readPublic('follow.html')
 assert.ok(followHtml.includes('sizes="(max-width:740px) 100vw, min(60vw, 960px)"'))
 for(const [file,homeHref] of [['terms.html','/?lang=en'],['th/terms.html','/th/']]){
  const terms=await readPublic(file)
  assert.ok(terms.includes('<meta name="robots" content="noindex">'))
  assert.ok(terms.includes(`href="${homeHref}"`),`${file} missing back link to ${homeHref}`)
 }
 for(const file of ['index.html','guide.html','replay.html','methodology.html','follow.html']){
  const f=await readPublic(file)
  const footer=f.slice(f.indexOf('<footer>'))
  assert.ok(footer.includes('/terms.html'),`${file} footer missing /terms.html`)
 }
 for(const file of ['th/index.html','th/guide.html','th/replay.html','th/methodology.html']){
  const f=await readPublic(file)
  const footer=f.slice(f.indexOf('<footer>'))
  assert.ok(footer.includes('/th/terms.html'),`${file} footer missing /th/terms.html`)
 }
 const css=await readPublic('styles.css')
 for(const rule of [
  /\.footlink\{[^}]*min-height:\s*44px/,
  /\.topWatch\{[^}]*min-height:\s*44px/,
  /\.x\{[^}]*min-width:\s*44px[^}]*height:\s*44px/,
  /\.langs button\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/,
  /\.returningShortcut\{[^}]*min-height:\s*44px/,
  /\.trialActions \.footlink\{[^}]*min-height:\s*44px/,
  /@media\(max-width:590px\)\{[^\n]*\.topWatch\{[^}]*min-width:\s*44px;width:\s*44px;min-height:\s*44px/,
  /@media\(max-width:380px\)\{[^\n]*\.langs button\{[^}]*min-width:\s*44px;min-height:\s*44px\}[^\n]*\.topWatch\{[^}]*min-width:\s*44px;width:\s*44px;min-height:\s*44px/
 ])assert.match(css,rule)
 const ytDoc=await readFile(new URL('../docs/YouTube.md',import.meta.url),'utf8')
 assert.ok(ytDoc.includes(`[AI Trading Arena](https://www.youtube.com/channel/${youtube.channelId})`))
 assert.ok(!ytDoc.includes('[AI Arena Trades](https://www.youtube.com/channel/'))
 assert.ok(ytDoc.includes(youtube.videoId)&&ytDoc.includes(youtube.channelId))
 const headers=await readPublic('_headers')
 for(const block of ['/th\n','/th/\n','/follow\n','/follow.html\n','/follow.css\n']){
  assert.ok(headers.includes(block),`_headers missing ${block.trim()}`)
 }
 const followBlock=headers.slice(headers.indexOf('/follow\n'))
 assert.ok(followBlock.includes('X-Robots-Tag: noindex')&&followBlock.includes('Cache-Control: private, no-store')&&followBlock.includes('Referrer-Policy: no-referrer'))
})

test('R2/R3 conversion flow, replay preview, methodology profiles, Mode 1 example, standings fallback & language.mjs',async()=>{
 for(const lang of ['en','th']){
  const prefix=lang==='th'?'th/':''
  const index=await readPublic(prefix+'index.html')
  assert.ok(index.indexOf('id="standings"')>0&&index.indexOf('id="standings"')<index.indexOf('class="wrap trialCall"'),`${prefix}index.html #standings should precede .trialCall`)
  const mobileBar=index.slice(index.indexOf('id="mobileBar"'),index.indexOf('id="mobileBar"')+500)
  assert.ok(mobileBar.includes('id="mobileRegister"'),`${prefix}index.html missing #mobileRegister inside #mobileBar`)
  const trialCall=index.slice(index.indexOf('class="wrap trialCall"'),index.indexOf('</section>',index.indexOf('class="wrap trialCall"')))
  assert.ok(trialCall.includes('M5')&&trialCall.includes('M15')&&trialCall.includes('H1')&&trialCall.includes('500'))
  assert.ok(trialCall.includes(lang==='th'?'จำลอง':'simulated only'))
  const statusIdx=index.indexOf('<div id="status"')
  const statusEnd=index.indexOf('</div>',statusIdx)
  const guidanceIdx=index.indexOf('<div id="handoffGuidance"')
  assert.ok(statusIdx>0&&guidanceIdx>statusEnd,`${prefix}index.html #handoffGuidance must be outside #status`)
  assert.ok(index.includes('id="handoffFallback"')&&index.includes('action="/api/register"'))
  assert.ok(index.includes(lang==='th'?'placeholder="เช่น 123456789"':'placeholder="e.g. 123456789"')&&index.includes('class="mt5Tip"'))
  assert.ok(index.includes('class="upfrontNote"')&&index.includes('Windows x64')&&index.includes('Python 3.11')&&index.includes('Gemini API key'))
  const fallback=index.slice(index.indexOf('class="panel neutralCard standingsFallback"'),index.indexOf('</article>',index.indexOf('class="panel neutralCard standingsFallback"')))
  assert.ok(!/[+-]\$\d/.test(fallback)&&!/win\s*rate|roi/i.test(fallback),`${prefix}index.html static fallback must not fabricate profit numbers`)
  const replay=await readPublic(prefix+'replay.html')
  assert.ok(!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(replay))
  assert.ok(replay.includes(lang==='th'?'สมมติ':'Fictional'))
  const method=await readPublic(prefix+'methodology.html')
  const profiles=method.slice(method.indexOf('id="profiles"'),method.indexOf('</section>',method.indexOf('id="profiles"')))
  const cards=[...profiles.matchAll(/<article class="teamProfileCard"[\s\S]*?<\/article>/g)].map(m=>m[0])
  assert.equal(cards.length,4,`${prefix}methodology.html must have 4 team profile cards`)
  const expectedTeams=lang==='th'
   ?[['Claude','โคล'],['OpenAI','มิลเลอร์'],['Gemini','คิน'],['Grok','เจน']]
   :[['Claude','Cole'],['OpenAI','Miller'],['Gemini','Kin'],['Grok','Jane']]
  for(const [id,host] of expectedTeams){
   assert.ok(cards.some(c=>c.includes(id)&&c.includes(host)),`${prefix}methodology.html missing ${host}/${id}`)
  }
  for(const card of cards){
   assert.ok(!/%|[+-]\$\d|win\s*rate|\bROI\b/i.test(card),`${prefix}methodology.html card must not include P&L/ROI/win-rate numbers`)
  }
  const guide=await readPublic(prefix+'guide.html')
  const mode1=guide.slice(guide.indexOf('id="mode1"'),guide.indexOf('</section>',guide.indexOf('id="mode1"')))
  assert.ok(mode1.includes(lang==='th'?'สมมติ':'Fictional')&&mode1.includes('Orders sent: 0'))
 }
 const replayJs=await readPublic('js/replay-preview.mjs')
 assert.ok(!replayJs.includes('/api/follow')&&!replayJs.includes('ticks.ex2archive.com'))
 const followHtml=await readPublic('follow.html')
 const followJs=await readPublic('js/follow.mjs')
 assert.ok(followHtml.includes('id="authStarterBanner"')&&followHtml.includes('id="memberStarterBanner"'))
 assert.ok(followJs.includes('/#register-exness')&&followJs.includes('/#demo')&&followJs.includes('not owned or operated by Exness')&&followJs.includes('18+ only'))
 registerTranslations({'__m5_probe__':'__m5_th__'})
 assert.equal(t('__m5_probe__','__m5_th__'),'__m5_probe__')
 const langJs=await readPublic('js/language.mjs')
 assert.ok(langJs.includes('export function registerTranslations('))
 assert.ok(langJs.includes('u.pathname+u.search+u.hash'))
 assert.ok(langJs.includes("pageLang==='th'")&&langJs.includes("altUrl('en','en')")&&langJs.includes('location.origin'))
})

test('netlify.toml redirects public HTML pages from default Netlify host to ai-arena.live safely',async()=>{
 const toml=await readFile(new URL('../netlify.toml',import.meta.url),'utf8')
 const blocks=[...toml.matchAll(/\[\[redirects\]\]([\s\S]*?)(?=\[\[redirects\]\]|$)/g)].map(m=>m[1])
 assert.ok(blocks.length>=21,'expected redirects for all public HTML routes')
 for(const block of blocks){
  const from=block.match(/from\s*=\s*"([^"]+)"/)?.[1]
  const to=block.match(/to\s*=\s*"([^"]+)"/)?.[1]
  assert.ok(from?.startsWith('https://ai-arena-trades.netlify.app/'),`unexpected redirect source ${from}`)
  assert.ok(to?.startsWith(ORIGIN+'/'),`unexpected redirect target ${to}`)
  assert.match(block,/status\s*=\s*301/)
  assert.match(block,/force\s*=\s*true/)
  assert.ok(!/\/(?:api\/|\.netlify\/|follow|review|google4e2fa427c9e2eacc\.html)/.test(from),`protected path redirected: ${from}`)
 }
 const pairs=[
  ['/','/'],['/th/','/th/'],['/th','/th/'],
  ['/guide','/guide'],['/th/guide','/th/guide'],
  ['/replay','/replay'],['/th/replay','/th/replay'],
  ['/methodology','/methodology'],['/th/methodology','/th/methodology'],
  ['/terms.html','/terms.html'],['/th/terms.html','/th/terms.html']
 ]
 for(const [src,dst] of pairs){
  assert.ok(toml.includes(`from = "https://ai-arena-trades.netlify.app${src}"\n  to = "${ORIGIN}${dst}"`),`missing redirect ${src} -> ${dst}`)
 }
})
