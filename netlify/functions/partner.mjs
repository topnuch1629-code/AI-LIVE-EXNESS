import {verifyReferral,accountPattern,reportReady,probeReport} from '../lib/exness.mjs'
import {getStore} from '@netlify/blobs'
import {randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto'
import kit from '../lib/kit.mjs'
import {attributionSources,normalizeSource} from '../../public/js/core.mjs'
// Exness evaluates the applicant. The arena validates only the configured destination.
const partnerFormat=url=>/^https:\/\/one\.toexness\.com\/a\/[a-zA-Z0-9_-]{4,64}$/.test(url||'')
const headers={'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const json=(body,status=200,extra={})=>Response.json(body,{status,headers:{...headers,...extra}})
const no=(status=403)=>json({error:'Unavailable'},status)
const days=30*86400
function equal(a,b){
  if(!a||!b)return false
  const A=Buffer.from(a),B=Buffer.from(b)
  return A.length===B.length&&timingSafeEqual(A,B)
}
export const getDB=()=>getStore({name:'arena-access-v1',consistency:'strong'})
export const getMetricsDB=()=>getStore({name:'arena-metrics-v1',consistency:'strong'})
const key=id=>'requests/'+id
const hash=(k,s)=>createHmac('sha256',k).update(s).digest('hex')
function readSession(req,name,secret,now) {
  const c=req.headers.get('cookie')?.split(';').map(p=>p.trim()).find(p=>p.startsWith(name+'='))
  if(!c)return
  const [id,time,signature]=c.slice(name.length+1).split('.')
  if(!/^[a-f0-9]{32}$/.test(id)||!/^\d{13}$/.test(time)||!equal(signature,hash(secret,id+'.'+time)))return
  if(Number(time)>now||Number(time)+days*1000<=now)return
  return {id,issued:Number(time)}
}
export async function purge(db,now) {
  for(const prefix of ['requests/','limits/']){
    const res=db.list({prefix,paginate:true})
    const pages=res&&typeof res[Symbol.asyncIterator]==='function'?res:[await res]
    for await(const {blobs} of pages){
      for(let i=0;i<blobs.length;i+=16){
        await Promise.all(blobs.slice(i,i+16).map(async ({key:k})=>{
          const row=await db.get(k,{type:'json'})
          if(row&&row.expires<=now)await db.delete(k)
        }))
      }
    }
  }
}
// Limit online guesses without retaining addresses or account identifiers.
async function allowAttempt(db,ctx,req,secret,now){
  const bucket=Math.floor(now/900000)
  const ip=ctx?.ip||req.headers.get('x-nf-client-connection-ip')||'local'
  const id=hash(secret,'ip:'+bucket+':'+ip)
  for(let i=0;i<3;i++){
    const k='limits/'+id
    const row=await db.getWithMetadata(k,{type:'json'})
    const count=row?.data?.count||0
    if(count>=6)return false
    const saved=await db.setJSON(k,{count:count+1,expires:(bucket+1)*900000},row?{onlyIfMatch:row.etag}:{onlyIfNew:true})
    if(saved.modified)return true
  }
  return false
}
async function readBodyLimit(req,limit=2048){
  if(Number(req.headers.get('content-length'))>limit)return null
  if(!req.body)return req
  const reader=req.body.getReader()
  const chunks=[]
  let total=0
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    total+=value.byteLength
    if(total>limit){await reader.cancel().catch(()=>{});return null}
    chunks.push(value)
  }
  return new Request(req.url,{method:req.method,headers:req.headers,body:Buffer.concat(chunks)})
}
const fingerprint=(secret,code,account)=>hash(secret,'partner:'+code+':'+account)
const indexKey=code=>'roster/'+code
const metricFields=['register','verify_match','verify_unmatched','verify_limited','verify_offline','request','kit']
async function readSource(req){
  const ct=req.headers.get('content-type')||''
  if(ct.includes('application/json')){
    try{const d=await req.json();return typeof d?.source==='string'?d.source:null}catch{return null}
  }
  if(ct.includes('application/x-www-form-urlencoded')||ct.includes('multipart/form-data')){
    try{const f=await req.formData();const s=f.get('source');return typeof s==='string'?s:null}catch{return null}
  }
  return null
}
async function recordMetric(metricsDb,now,field,source=null){
  if(!metricsDb||!metricFields.includes(field))return
  try{
    const k='daily/'+new Date(now).toISOString().slice(0,10)
    for(let i=0;i<3;i++){
      const row=await metricsDb.getWithMetadata(k,{type:'json'})
      const counts={}
      for(const f of metricFields){
        const v=row?.data?.[f]
        counts[f]=Number.isInteger(v)&&v>=0?v:0
      }
      counts[field]+=1
      const sources={}
      for(const s of attributionSources){
        const v=row?.data?.sources?.[s]
        sources[s]=Number.isInteger(v)&&v>=0?v:0
      }
      if(field==='register')sources[normalizeSource(source)]+=1
      counts.sources=sources
      const saved=await metricsDb.setJSON(k,counts,row?.etag?{onlyIfMatch:row.etag}:{onlyIfNew:true})
      if(saved?.modified)return
    }
  }catch{}
}
async function review(req,db,secret,now,url,env,send,archive,metricsDb=null) {
  if(!equal(req.headers.get('authorization'),'Bearer '+secret))return no(401)
  const body=await req.json()
  const code=partnerFormat(url)?url.split('/').at(-1):null
  if(body.action==='kit-status'){
    if(!archive)return no(503)
    const data=Buffer.from(archive,'base64')
    return json({bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')})
  }
  if(body.action==='probe'){
    if(!code)return no(503)
    return json(await probeReport(env,code,send,now))
  }
  if(body.action==='roster'){
    if(!code||!Array.isArray(body.accounts)||body.accounts.length>40||body.checked!==true||
       !body.accounts.every(a=>typeof a==='string'&&accountPattern.test(a)))return no(400)
    const hashes=[...new Set(body.accounts.map(a=>fingerprint(env.ARENA_SESSION_KEY,code,a)))]
    await db.setJSON(indexKey(code),{hashes,updated:now})
    return json({count:hashes.length})
  }
  if(body.action==='metrics'){
    if(!metricsDb)return json({available:false,days:[]})
    try{
      const {blobs}=await metricsDb.list({prefix:'daily/'})
      const recent=blobs.filter(b=>/^daily\/\d{4}-\d{2}-\d{2}$/.test(b.key)).sort((a,b)=>b.key.localeCompare(a.key)).slice(0,90)
      const days=[]
      const sources=Object.fromEntries(attributionSources.map(s=>[s,0]))
      for(let i=0;i<recent.length;i+=16){
        await Promise.all(recent.slice(i,i+16).map(async ({key:k})=>{
          const row=await metricsDb.get(k,{type:'json'})
          if(!row||typeof row!=='object')return
          const counts={}
          for(const f of metricFields)counts[f]=Number.isInteger(row[f])&&row[f]>=0?row[f]:0
          days.push({date:k.slice(6),...counts})
          for(const s of attributionSources){
            const v=row.sources?.[s]
            if(Number.isInteger(v)&&v>=0)sources[s]+=v
          }
        }))
      }
      days.sort((a,b)=>b.date.localeCompare(a.date))
      return json({available:true,days,sources})
    }catch{
      return json({available:false,days:[]})
    }
  }
  if(body.action==='list'){
    const {blobs}=await db.list({prefix:'requests/'})
    const items=[]
    for(let i=0;i<blobs.length;i+=16){
      await Promise.all(blobs.slice(i,i+16).map(async ({key:k})=>{
        const item=await db.get(k,{type:'json'})
        if(item?.state==='pending'&&item.expires>now)items.push({...item,id:k.slice(9)})
      }))
    }
    const roster=code?await db.get(indexKey(code),{type:'json'}):null
    return json({online:reportReady(env),listed:roster?.hashes?.length||0,destination:partnerFormat(url)?url:null,items:items.sort((a,b)=>a.created-b.created)})
  }
  if(!['approved','declined'].includes(body.action)||!/^[a-f0-9]{32}$/.test(body.id)||body.checked!==true)return no(400)
  const k=key(body.id)
  const row=await db.getWithMetadata(k,{type:'json'})
  if(!row||!row.etag||row.data.state!=='pending'||row.data.expires<=now)return no(409)
  const res=await db.setJSON(k,{state:body.action,expires:row.data.expires,reviewed:now},{onlyIfMatch:row.etag})
  return res.modified?json({saved:true}):no(409)
}
export async function handle(req,ctx,db,env=process.env,now=Date.now(),send=fetch,archive=kit,metricsDb=null){
  const here=new URL(req.url),path=here.pathname
  const secret=env.ARENA_SESSION_KEY,owner=env.ARENA_REVIEW_KEY
  if(!secret||secret.length<32||!owner||owner.length<32)return no(503)
  const url=env.EXNESS_PARTNER_URL
  const configured=partnerFormat(url)
  const local=here.hostname==='127.0.0.1'
  const name=local?'arena':'__Host-arena'
  const cookie=(token,age)=>name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(local?'':'; Secure')
  const sess=readSession(req,name,secret,now)
  if(req.method==='GET'&&path==='/api/access'){
    const item=sess?await db.get(key(sess.id),{type:'json'}):null
    const state=item?.expires>now?item.state:sess?'started':'none'
    return json({available:configured,state,erasable:!!item,configured})
  }
  if(req.method!=='POST'||req.headers.get('origin')!==here.origin)return no()
  const sizedReq=await readBodyLimit(req,2048)
  if(!sizedReq)return no(413)
  if(path==='/api/review')return review(sizedReq,db,owner,now,url,env,send,archive,metricsDb)
  if(path==='/api/erase'){
    if(sess)await db.delete(key(sess.id))
    return json({removed:true},200,{'Set-Cookie':cookie('',0)})
  }
  if(path==='/api/verify-account'){
    if(!configured)return no(503)
    if(!sizedReq.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return no(415)
    const form=await sizedReq.formData()
    const account=form.get('account'),source=form.get('source')
    if(typeof account!=='string'||!accountPattern.test(account)||form.get('consent')!=='on')return no(400)
    if(!await allowAttempt(db,ctx,sizedReq,secret,now)){await recordMetric(metricsDb,now,'verify_limited',source);return json({state:'limited'},429,{'Retry-After':'900'})}
    const code=url.split('/').at(-1)
    const roster=await db.get(indexKey(code),{type:'json'})
    const id=fingerprint(secret,code,account)
    const status=roster?.hashes?.includes(id)?'match':await verifyReferral(env,code,account,send,now)
    if(status!=='match'){await recordMetric(metricsDb,now,status==='offline'?'verify_offline':'verify_unmatched',source);return json({state:status},status==='offline'?503:200)}
    const newID=randomBytes(16).toString('hex')
    const signed=newID+'.'+now
    const result=await db.setJSON(key(newID),{state:'approved',expires:now+days*1000,reviewed:now,method:'report'},{onlyIfNew:true})
    if(!result.modified)return no(409)
    if(sess)await db.delete(key(sess.id))
    await recordMetric(metricsDb,now,'verify_match',source)
    return json({state:'approved'},200,{'Set-Cookie':cookie(signed+'.'+hash(secret,signed),days)})
  }
  if(path==='/api/register'){
    if(!configured)return no(503)
    const form=await sizedReq.formData()
    if(form.get('eligible')!=='yes')return no(400)
    await recordMetric(metricsDb,now,'register',form.get('source'))
    const s=randomBytes(16).toString('hex')+'.'+now
    return new Response(null,{status:303,headers:{...headers,Location:url,'Referrer-Policy':'no-referrer',
      ...(sess?{}:{'Set-Cookie':cookie(s+'.'+hash(secret,s),days)})}})
  }
  if(!sess)return no()
  const k=key(sess.id)
  if(path==='/api/request'){
    const form=await sizedReq.formData(),date=form.get('date'),suffix=form.get('suffix')
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^\d{6}$/.test(suffix)||form.get('consent')!=='on')return no(400)
    const t=Date.parse(date+'T00:00:00Z')
    if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date||t<sess.issued-2*86400000||t>now+86400000)return no(400)
    const saved=await db.setJSON(k,{created:now,expires:sess.issued+days*1000,date,suffix,state:'pending'},{onlyIfNew:true})
    if(saved.modified)await recordMetric(metricsDb,now,'request',form.get('source'))
    return saved.modified?json({state:'pending'},201):no(409)
  }
  if(path==='/api/kit'){
    const row=await db.get(k,{type:'json'})
    if(row?.state!=='approved'||row.expires<=now)return no()
    if(!archive)return no(503)
    const source=await readSource(sizedReq)
    await recordMetric(metricsDb,now,'kit',source)
    return new Response(Buffer.from(archive,'base64'),{headers:{...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="Gemini-MT5-Starter.zip"'}})
  }
  return no(404)
}
export default async function partner(req,ctx){
  let metricsDb=null
  try{metricsDb=getMetricsDB()}catch{}
  try{return await handle(req,ctx,getDB(),process.env,Date.now(),fetch,kit,metricsDb)}catch{return no(503)}
}
export const config={path:['/api/access','/api/verify-account','/api/register','/api/request','/api/erase','/api/kit','/api/review']}
