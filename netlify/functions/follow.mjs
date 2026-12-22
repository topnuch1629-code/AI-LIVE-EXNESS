import {createHmac,timingSafeEqual} from 'node:crypto'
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

// Browser-scoped guest pass. It is never accepted for partner access or downloads.
export async function follow(req,secret,openStore=replayStore,now=Date.now()){
  if(!secret||secret.length<32)return fail(503)
  const url=new URL(req.url)
  const local=url.hostname==='127.0.0.1'
  const name=local?'arena_trial':'__Host-arena_trial'
  let trial=pass(req,name,secret,now)
  const extra={}
  if(req.method==='POST'){
    if(req.headers.get('origin')!==url.origin)return fail(403)
    const action=req.headers.get('x-arena-action')
    if(action==='start'){
      const team=req.headers.get('x-arena-team')
      if(!Object.hasOwn(teams,team))return fail(400)
      if(trial)return fail(409)
      trial={team,start:now,paused:false}
    }else if((action==='pause'||action==='resume')&&trial&&trial.start+month>now){
      trial.paused=action==='pause'
    }else return fail(403)
    const value=[trial.team,trial.start,trial.paused?'off':'on'].join('.')
    // Retain the expired marker so that reopening the page shows the end state.
    const seconds=Math.ceil((trial.start+2*month-now)/1000)
    extra['Set-Cookie']=name+'='+value+'.'+sign(secret,value)+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+seconds+(local?'':'; Secure')
  }else if(req.method!=='GET')return fail(405)
  if(!trial)return reply({state:'new'})
  const expires=trial.start+month
  const state=now>=expires?'expired':trial.paused?'paused':'active'
  const result={state,expires,team:trial.team}
  if(state==='active'){
    try{result.summary=await readSummary(openStore(),trial.team,now)}
    catch{result.summary=null;result.waiting=true}
  }
  return reply(result,200,extra)
}
export default async function handler(req){
  try{return await follow(req,process.env.ARENA_SESSION_KEY)}catch{return fail(503)}
}
export const config={path:'/api/follow'}
