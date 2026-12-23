import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleReview } from '../netlify/functions/review.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'
import { beginOwnerLogin, finishOwnerLogin } from '../public/js/review-login.mjs'

const base = 'https://console.example'
const profile = { id:'fixture', email:'first@example.com', confirmed_at:'2026-03-10T12:00:00Z', app_metadata:{provider:'google'} }
const settings = { ARENA_REVIEW_GOOGLE_EMAILS: 'first@example.com, second@example.com', ARENA_REVIEW_KEY: 'x'.repeat(44) }
const auth = 'Identity test.fixture.identity'
async function check({authorization=auth, origin=base, env=settings, user=profile, send, action='list', which, cookie=''}={}) {
  const request = new Request(base+'/api/review', { method:'POST', headers:{ authorization, origin, cookie, 'content-type':'application/json' }, body:JSON.stringify({ action, which, email:profile.email }) })
  return handleReview(request, { repo:createMemoryRepo(), env, blobStore:()=>({getWithMetadata:async()=>null}), send:send || (async (url, opts)=>{
    assert.equal(url, 'https://ai-arena-trades.netlify.app/.netlify/identity/user')
    assert.equal(opts.headers.Authorization, 'Bearer test.fixture.identity')
    assert.equal(opts.redirect,'error')
    return Response.json(user)
  }) })
}
test('both confirmed Google owners can use review and are checked on every request',async()=>{
  for (const email of ['FIRST@example.com','second@example.com']) {
    const r=await check({user:{...profile,email}})
    assert.equal(r.status,200)
    assert.match(r.headers.get('cache-control'),/no-store/)
    assert.ok(!(await r.text()).includes('example.com'))
  }
  assert.equal((await check({action:'export-csv'})).status,200)
  assert.equal((await check({env:{...settings,ARENA_REVIEW_GOOGLE_EMAILS:'new@example.org,second@example.com'}})).status,403)
})
test('Google membership, spoofed client claims and password accounts cannot grant owner access',async()=>{
  for(const edit of [{email:'outsider@example.com'},{email:'first+trial@example.com'},{email:'first@example.com.other'},{email:'f.irst@example.com'},
    {id:''},{confirmed_at:null},{confirmed_at:'bad'},{email_change:'next@example.com'},{banned:true},{app_metadata:{provider:'email',providers:['google']}},
    {app_metadata:null,user_metadata:{provider:'google'}}]) {
    assert.equal((await check({user:{...profile,...edit}})).status,403)
  }
  for(const action of ['upload-ea','probe','export-csv','approve','suspend','recheck','reactivate','decline']){
    assert.equal((await check({action,user:{...profile,email:'member@example.org'}})).status,403)
  }
  for(const emails of ['', 'first@example.com,*','first@example.com,first@example.com','first@example.com,second@example.com,other@example.org']) {
    assert.equal((await check({env:{...settings,ARENA_REVIEW_GOOGLE_EMAILS:emails}})).status,403)
  }
  assert.equal((await check({authorization:'',cookie:'arena_sid=fixture'})).status,401)
  assert.equal((await check({origin:'https://other.example'})).status,403)
})
test('invalid session or unavailable service fails closed and key fallback never forwards the key',async()=>{
  assert.equal((await check({send:async()=>new Response(null,{status:401})})).status,403)
  assert.equal((await check({send:async()=>{throw Error('Offline')}})).status,503)
  let attempts=0
  const send=async()=>{attempts++;return Response.json(profile)}
  assert.equal((await check({authorization:'Bearer '+settings.ARENA_REVIEW_KEY,send})).status,200)
  assert.equal((await check({authorization:'Bearer test.fixture.identity',send})).status,401)
  assert.equal((await check({authorization:'Identity malformed',send})).status,403)
  assert.equal(attempts,0)
})
function browser() {
  const values=new Map()
  const location={origin:base, href:base+'/review.html', assign(url){this.outbound=new URL(url)}}
  const history={replaceState(a,b,url){location.href=new URL(url,base).href}}
  const sessionStorage={setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k),removeItem:k=>values.delete(k)}
  return {values,location,history,sessionStorage}
}
test('Google sign-in returns to the initiating tab, clears fragment, consumes one intent and never persists tokens',()=>{
  const win=browser()
  beginOwnerLogin(win,123)
  const dest=win.location.outbound
  assert.equal(dest.origin,base)
  assert.equal(dest.pathname,'/.netlify/identity/authorize')
  assert.equal(dest.searchParams.get('provider'),'google')
  assert.equal(dest.searchParams.get('redirect_to'),win.location.href)
  const back=win.location.href+'#access_token=test.fixture.identity&refresh_token=unused'
  win.location.href=back
  assert.equal(finishOwnerLogin(win,200),'test.fixture.identity')
  assert.equal(win.location.href,base+'/review.html')
  assert.equal(win.values.size,0)
  win.location.href=back
  assert.throws(()=>finishOwnerLogin(win,210))
})
test('VPS batch link is navigation only and restores the fixed section after a valid owner login',()=>{
  const win=browser()
  const target=base+'/review.html#vpsBatches'
  win.location.href=target
  assert.equal(finishOwnerLogin(win,100),null)
  assert.equal(win.location.href,target)
  beginOwnerLogin(win,123)
  assert.equal(win.location.outbound.hash,'')
  win.location.href+='#access_token=test.fixture.identity'
  assert.equal(finishOwnerLogin(win,200),'test.fixture.identity')
  assert.equal(win.location.href,target)
  assert.equal(win.values.size,0)
  assert.equal(finishOwnerLogin(win,201),null)
  for(const suffix of ['?owner_state=other#vpsBatches','#vpsBatches&access_token=test.fixture.identity']){
    win.location.href=base+'/review.html'+suffix
    assert.throws(()=>finishOwnerLogin(win,210))
    assert.equal(win.location.href,base+'/review.html')
  }
})

test('reject uninitiated, mismatched, expired, duplicate or cancelled callbacks',()=>{
  for (const mode of ['uninitiated','other','expired','duplicate','cancelled']) {
    const win=browser()
    if(mode!=='uninitiated')beginOwnerLogin(win,100)
    if(mode==='other')win.location.href=base+'/review.html?owner_state=other'
    win.location.href+='#access_token=test.fixture.identity'
    if(mode==='duplicate')win.location.href+='&access_token=other.fixture.identity'
    if(mode==='cancelled')win.location.href+='&error=access_denied'
    assert.throws(()=>finishOwnerLogin(win,mode==='expired'?700000:180))
    assert.equal(win.values.size,0)
    assert.equal(win.location.href,base+'/review.html')
  }
})

test('both protected exports work with owner Google access even without the fallback key',async()=>{
  const env={ARENA_REVIEW_GOOGLE_EMAILS:settings.ARENA_REVIEW_GOOGLE_EMAILS}
  for (const [which,filename] of [['members','members.csv'],['consent','consent-history.csv']]) {
    const r=await check({env,action:'export-csv',which})
    assert.equal(r.status,200)
    assert.equal(r.headers.get('content-disposition'),`attachment; filename="${filename}"`)
    assert.match(r.headers.get('cache-control'),/no-store/)
    assert.equal((await check({env,action:'export-csv',which,user:{...profile,email:'visitor@example.org'}})).status,403)
  }
  assert.equal((await check({env,authorization:''})).status,503)
})
