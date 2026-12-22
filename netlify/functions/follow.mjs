import {contactStore,accountMethod,preferences} from '../lib/contacts.mjs'
import {historyFor,historyStore} from '../lib/history.mjs'
import {getStore} from '@netlify/blobs'
import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {teams} from '../../public/js/core.mjs'
import {month,readSummary,replayStore} from '../lib/replay.mjs'

const headers={'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const reply=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}})
const fail=status=>reply({state:'unavailable'},status)
const sign=(secret,body)=>createHmac('sha256',secret).update('arena-replay-v1/'+body).digest('base64url')
function pass(req,name,secret,now){
  const value=req.headers.get('cookie')?.split(';').find(v=>v.trim().startsWith(name+'='))?.trim().slice(name.length+1)
  if(!value)return null
  const [team,issued,flag,sig,extra]=value.split('.')
  if(extra!==undefined||!Object.hasOwn(teams,team)||!/^\d{13}$/.test(issued)||Number(issued)>now||
    !['on','off'].includes(flag)||!sig||!/^[\w-]{43}$/.test(sig))return null
  const expected=sign(secret,[team,issued,flag].join('.'))
  if(!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null
  return {team,start:Number(issued),paused:flag==='off'}
}

// The Identity service validates the session. Never use a browser-supplied
// profile, decoded claims or an MT5 download cookie as membership proof.
export async function verifiedUser(req,request=fetch){
  const authorization=req.headers.get('authorization')
  if(!authorization||authorization.length>8192||!/^Bearer [\w.-]+$/i.test(authorization))return null
  const response=await request('https://ai-arena-trades.netlify.app/.netlify/identity/user',{
    headers:{authorization},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)
  })
  if([400,401,403,404].includes(response.status))return null
  if(!response.ok)throw Error('Identity unavailable')
  const profile=await response.json()
  const {id,email,confirmed_at}=profile
  if(typeof id!=='string'||!id||typeof email!=='string'||!/^[^@\s]+@[^@\s]+$/.test(email)||
    !Number.isFinite(Date.parse(confirmed_at)))return null
  return {id,email,method:accountMethod(profile)}
}

const memberStore=()=>getStore({name:'arena-members-v1',consistency:'strong'})
const digest=value=>createHash('sha256').update(value).digest('hex')
function mailbox(address){
  const [name,domain]=address.trim().toLowerCase().split('@')
  // Other providers can assign dots or plus signs to distinct mailboxes.
  if(domain==='gmail.com'||domain==='googlemail.com')return name.split('+')[0].replaceAll('.','')+'@gmail.com'
  return name+'@'+domain
}
async function reserve(db,key,owner){
  const saved=await db.setJSON(key,{owner},{onlyIfNew:true})
  if(saved.modified)return true
  const existing=await db.get(key,{type:'json'})
  if(!existing?.owner)throw Error('Missing receipt')
  return existing.owner===owner
}

export async function follow(req,secret,{identify=verifiedUser,members=memberStore,summary=replayStore,history=historyStore,now=Date.now()}={}){
  if(!secret||secret.length<32)return fail(503)
  const url=new URL(req.url)
  const post=req.method==='POST'
  if(!post&&req.method!=='GET')return fail(405)
  if(post&&req.headers.get('origin')!==url.origin)return fail(403)
  const user=await identify(req)
  if(!user)return reply({state:'anonymous'},401)
  const db=members()
  const owner=digest('identity/'+user.id)
  const key='trial/'+owner
  const mail='mail/'+sign(secret,'mailbox/'+mailbox(user.email))
  const record=await db.getWithMetadata(key,{type:'json'})
  let trial=record?.data
  const name=url.hostname==='127.0.0.1'?'arena_trial':'__Host-arena_trial'
  let guest=pass(req,name,secret,now)
  const claim=guest&&'guest/'+sign(secret,'claim/'+guest.team+'/'+guest.start)
  const extra={}
  if(!record){
    const receipt=await db.get(mail,{type:'json'})
    if(receipt&&receipt.owner!==owner)return reply({state:'used'})
    if(guest&&!post){
      const transfer=await db.get(claim,{type:'json'})
      if(transfer&&transfer.owner!==owner)guest=null
    }
    if(!post)return reply(guest?{state:'new',previous:{team:guest.team,expires:guest.start+month}}:{state:'new'})
  }
  if(post){
    const action=req.headers.get('x-arena-action')
    if(action==='start'){
      if(record)return fail(409)
      const team=req.headers.get('x-arena-team')
      if(!Object.hasOwn(teams,team))return fail(400)
      if(!await reserve(db,mail,owner))return reply({state:'used'})
      if(guest){
        // A paused and an unpaused copy of the same guest pass share a claim.
        if(!await reserve(db,claim,owner))guest=null
        extra['Set-Cookie']=name+'=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure'
      }
      trial=guest||{team,start:now,paused:false}
      if(!(await db.setJSON(key,trial,{onlyIfNew:true})).modified)return fail(409)
    }else if((action==='pause'||action==='resume')&&trial&&trial.start+month>now){
      trial={...trial,paused:action==='pause'}
      if(!(await db.setJSON(key,trial,{onlyIfMatch:record.etag})).modified)return fail(409)
    }else return fail(403)
  }
  if(!Number.isSafeInteger(trial?.start)||!Object.hasOwn(teams,trial.team)||typeof trial.paused!=='boolean')return fail(503)
  const expires=trial.start+month
  const state=now>=expires?'expired':trial.paused?'paused':'active'
  const result={state,expires,team:trial.team,now}
  if(state==='active'){
    const [recap,archive]=await Promise.allSettled([
      Promise.resolve().then(()=>readSummary(summary(),trial.team,now)),
      Promise.resolve().then(()=>historyFor(history(),trial.team,now))
    ])
    result.summary=recap.value??null
    if(recap.status==='rejected')result.waiting=true
    result.history=archive.value??null
  }
  return reply(result,200,extra)
}
// All public traffic passes this gate, including direct POSTs from an old client.
export async function memberRequest(req,secret,{identify=verifiedUser,contacts=contactStore,now=Date.now(),...stores}={}){
  if(!secret||secret.length<32)return fail(503)
  if(!['POST','GET'].includes(req.method))return fail(405)
  if(req.method==='POST'&&req.headers.get('origin')!==new URL(req.url).origin)return fail(403)
  const user=await identify(req)
  if(!user)return reply({state:'anonymous'},401)
  if(!['google','email'].includes(user.method))return reply({state:'googleRequired'})
  const gate=await preferences(req,user,contacts(),now)
  if(gate.code)return reply({state:gate.state||'invalid'},gate.code)
  if(gate.state!=='ready')return reply(gate)
  const response=await follow(req,secret,{...stores,now,identify:()=>user})
  if(!response.ok)return response
  const data=await response.json()
  return reply({...data,preferences:gate.preferences},200,Object.fromEntries(response.headers))
}
export default async function handler(req){
  try{return await memberRequest(req,process.env.ARENA_SESSION_KEY)}catch{return fail(503)}
}
export const config={path:'/api/follow'}
