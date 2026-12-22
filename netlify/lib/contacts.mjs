import {createHash} from 'node:crypto'
import {getStore} from '@netlify/blobs'

export const version='2026-12-22.1'
export const contactStore=()=>getStore({name:'arena-contacts-v1',consistency:'strong'})
const keyFor=id=>'member-'+createHash('sha256').update('arena-account/'+id).digest('hex')
const legacyCutoff=Date.parse('2026-12-22T01:50:00Z')

// Provider is assigned by Netlify Identity. User-editable metadata is ignored.
export function accountMethod(profile){
  const meta=profile.app_metadata
  if(meta?.provider==='google'||(Array.isArray(meta?.providers)&&meta.providers.includes('google')))return 'google'
  if(Date.parse(profile.created_at)<legacyCutoff)return 'email'
  return null
}
function view(record,email){
  const latest=record?.events.at(-1)
  const accepted=!!latest&&latest.version===version&&latest.email===email&&latest.terms
  return {version,revision:record?.events.length??0,accepted,
    news:accepted&&latest.news,marketing:accepted&&latest.marketing}
}
async function save(db,key,old,event){
  const events=[...(old?.data.events??[]),event]
  const condition=old?{onlyIfMatch:old.etag}:{onlyIfNew:true}
  const result=await db.setJSON(key,{events},condition)
  return result.modified?{events}:null
}
export async function preferences(req,user,db,now=Date.now()){
  const key=keyFor(user.id)
  const email=user.email.trim().toLowerCase()
  const old=await db.getWithMetadata(key,{type:'json'})
  if(old&&(!Array.isArray(old.data?.events)||!old.data.events.length||!old.etag))throw Error('Invalid consent record')
  const last=old?.data.events.at(-1)
  const status=view(old?.data,email)
  const isWrite=req.method==='POST'&&req.headers.get('x-arena-action')==='preferences'
  const conflict={state:'conflict',code:409}
  // An email change never carries subscriptions over to the new mailbox.
  if(last&&last.email!==email&&last.terms){
    const revoked=await save(db,key,old,{...last,at:now,terms:false,news:false,marketing:false,action:'address_changed'})
    if(!revoked||isWrite)return conflict
    return {state:'consent',preferences:view(revoked,email)}
  }
  if(isWrite){
    if(req.headers.get('origin')!==new URL(req.url).origin)return {code:403}
    if(req.headers.get('content-type')!=='application/json'||Number(req.headers.get('content-length'))>512)return {code:400}
    const body=await req.text()
    if(body.length>512)return {code:400}
    let data
    try{data=JSON.parse(body)}catch{return {code:400}}
    if(data?.terms!==true||data.version!==version||typeof data.news!=='boolean'||
       typeof data.marketing!=='boolean'||Object.keys(data).some(k=>!['terms','news','marketing','revision','version'].includes(k)))return {code:400}
    if(data.revision!==status.revision)return conflict
    if(status.accepted&&data.news===status.news&&data.marketing===status.marketing)return {state:'saved',preferences:status}
    const event={email,at:now,version,terms:true,news:data.news,marketing:data.marketing,
      method:user.method,action:status.accepted?'updated':'accepted'}
    const result=await save(db,key,old,event)
    return result?{state:'saved',preferences:view(result,email)}:conflict
  }
  return {state:status.accepted?'ready':'consent',preferences:status}
}
