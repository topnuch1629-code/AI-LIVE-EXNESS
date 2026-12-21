import {createPrivateKey,createHash,sign} from 'node:crypto'
const route='/v1/partnership/reports/clients/accounts'
export const accountPattern=/^[1-9][0-9]{4,19}$/
export function reportReady(env){
  return Boolean(env.EXNESS_REPORT_PKCS8&&env.EXNESS_REPORT_ID&&env.EXNESS_REPORT_ORIGIN)
}
// This is the only upstream operation. Its host is configured by the owner,
// never supplied by the applicant. Redirects are rejected.
async function readReport(env,code,account,send,now){
  const offline={status:0}
  if(!reportReady(env)||!code||!/^[a-zA-Z0-9_-]{4,64}$/.test(code))return offline
  try{
    const origin=new URL(env.EXNESS_REPORT_ORIGIN)
    if(origin.protocol!=='https:'||origin.port||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)return offline
    const query=new URLSearchParams({limit:account?'10':'1',offset:'0',partner_code:code})
    if(account)query.set('client_account',account)
    const path=route+'?'+query
    const privateKey=createPrivateKey({key:Buffer.from(env.EXNESS_REPORT_PKCS8,'base64'),format:'der',type:'pkcs8'})
    if(privateKey.asymmetricKeyType!=='ed25519')return offline
    const apiKey=env.EXNESS_REPORT_ID
    const payload=Buffer.from(JSON.stringify({api_key:apiKey,idempotency_key:'',timestamp:now,sign_version:1,method:'GET',path,body_hash:createHash('sha256').update('').digest('base64url')}))
    const headers={'Accept':'application/json','EXN-API-KEY':apiKey,'EXN-TIMESTAMP':String(now),'EXN-SIGN-VERSION':'1','EXN-DATA':payload.toString('base64url'),'EXN-SIGN':sign(null,payload,privateKey).toString('base64url')}
    const res=await send(origin.origin+path,{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500),headers})
    const body=await res.json().catch(()=>null)
    if(!res.ok||!Array.isArray(body?.data))return {status:res.status}
    return {status:res.status,rows:body.data}
  }catch{return offline}
}
export async function verifyReferral(env,code,account,send=fetch,now=Date.now()){
  if(typeof account!=='string'||!accountPattern.test(account))return 'offline'
  const {rows}=await readReport(env,code,account,send,now)
  if(!rows)return 'offline'
  const exact=rows.filter(row=>row?.client_account===account&&row?.partner_code===code)
  return exact.length===1?'match':'unmatched'
}
// Authenticated operator check. Never return report data or create a visitor session.
export async function probeReport(env,code,send=fetch,now=Date.now()){
  const {status,rows}=await readReport(env,code,null,send,now)
  return {status,connected:Array.isArray(rows),hasReferrals:rows?rows.some(r=>r?.partner_code===code):null}
}
