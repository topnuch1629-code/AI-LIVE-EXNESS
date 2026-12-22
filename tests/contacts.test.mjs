import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {memberRequest} from '../netlify/functions/follow.mjs'
import {version,accountMethod} from '../netlify/lib/contacts.mjs'
import {mockDB} from '../scripts/mock.mjs'

const secret=randomBytes(32).toString('base64')
const origin='https://fixture.example'
const member={id:'mock-member',email:'test@example.org',method:'google'}
const accept={version,revision:0,terms:true,news:false,marketing:false}
function fixture(){
  const contacts=mockDB(),members=mockDB()
  const run=(action='',data,user=member,from=origin)=>memberRequest(new Request(origin+'/api/follow',{
    method:action?'POST':'GET',headers:{origin:from,'x-arena-action':action,'x-arena-team':'Gemini','content-type':'application/json'},
    body:data&&JSON.stringify(data)
  }),secret,{identify:()=>user,contacts:()=>contacts,members:()=>members,summary:()=>members,history:()=>members})
  const json=async(...args)=>(await run(...args)).json()
  return {run,json,contacts,members}
}
test('Google from Identity, legacy account dates and no browser provider assertions',async()=>{
  assert.equal(accountMethod({app_metadata:{provider:'google'}}),'google')
  assert.equal(accountMethod({app_metadata:{providers:['email','google']}}),'google')
  assert.equal(accountMethod({created_at:'2026-12-21T00:00:00Z'}),'email')
  assert.equal(accountMethod({created_at:'2026-12-23T00:00:00Z',user_metadata:{provider:'google'}}),null)
  const {run,json,contacts}=fixture()
  assert.equal((await run('preferences',accept,null)).status,401)
  assert.equal((await json('preferences',accept,{...member,method:null})).state,'googleRequired')
  assert.equal((await contacts.list()).blobs.length,0)
  assert.equal((await json('preferences',accept,{...member,method:'email'})).state,'saved')
})
test('terms are mandatory before trial access, opt-ins default off and only verified email is stored',async()=>{
  const {run,json,contacts,members}=fixture()
  for(const action of ['','start','resume','pause']){
    assert.deepEqual(await json(action),{state:'consent',preferences:{version,revision:0,accepted:false,news:false,marketing:false}})
  }
  assert.equal((await members.list()).blobs.length,0)
  for(const invalid of [{terms:false},{version:'old'},{email:'spoof@example.org'},{marketing:1},{news:'yes'},{news:undefined}]){
    assert.equal((await run('preferences',{...accept,...invalid})).status,400)
  }
  assert.equal((await run('preferences',accept,member,'https://foreign.example')).status,403)
  assert.equal((await contacts.list()).blobs.length,0)
  assert.equal((await json('preferences',accept)).state,'saved')
  const [{key}]=(await contacts.list()).blobs
  assert.match(key,/^member-[a-f0-9]{64}$/)
  const [first]=(await contacts.get(key)).events
  assert.equal(first.email,member.email)
  assert.equal(first.marketing,false)
  assert.equal(first.news,false)
  assert.equal((await json()).state,'new')
  assert.equal((await json('start')).state,'active')
  assert.equal((await json('',undefined,{...member,id:'other'})).state,'consent')
})
test('concurrent changes cannot overwrite a preference and never reset the trial',async()=>{
  const {run,json,contacts}=fixture()
  const results=await Promise.all([run('preferences',accept),run('preferences',{...accept,news:true})])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const {expires}=await json('start')
  const saved=await json('preferences',{...accept,revision:1,marketing:true})
  assert.equal(saved.preferences.marketing,true)
  assert.equal(saved.preferences.news,false)
  assert.equal((await json('preferences',{...accept,revision:2})).preferences.marketing,false)
  assert.equal((await run('preferences',{...accept,revision:2,marketing:true})).status,409)
  const result=await json()
  assert.equal(result.expires,expires)
  assert.equal(result.preferences.marketing,false)
  const updated={...member,email:'new@example.org'}
  assert.equal((await json('',undefined,updated)).state,'consent')
  const [{key}]=(await contacts.list()).blobs
  const last=(await contacts.get(key)).events.at(-1)
  assert.equal(last.action,'address_changed')
  assert.equal(last.terms,false)
  assert.equal(last.news||last.marketing,false)
  assert.equal((await json('preferences',{...accept,revision:4},updated)).state,'saved')
  assert.equal((await json('',undefined,updated)).expires,expires)
})
