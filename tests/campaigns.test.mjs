import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { campaignIds, landingSource } from '../public/js/campaigns.mjs'
import { handleCopierMember } from '../netlify/functions/copier-member.mjs'
import { handleAuth } from '../netlify/functions/auth.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'

const origin = 'https://example.invalid'
const env = {
  PUBLIC_BASE_URL: origin, EXNESS_PARTNER_URL: 'https://one.toexness.com/a/mockib',
  ARENA_SESSION_KEY: 's'.repeat(40), ALLOW_TEST_OTP_ECHO: '1',
}
const expected = {
  'yt-live':'46088', 'yt-shorts':'46089', facebook:'46090', tiktok:'46091',
  instagram:'46092', line:'46093', website:'46094',
}
const opts = (values, json, cookie) => ({
  method: 'POST',
  headers: { origin, ...(json ? { 'content-type':'application/json' } : {}), ...(cookie ? { cookie } : {}) },
  body: json ? JSON.stringify(values) : new URLSearchParams(values),
})
const register = (ctx, values, json = false, cookie) =>
  handleCopierMember(new Request(origin + '/api/register', opts(values, json, cookie)), {}, ctx)
const mock = () => ({ env, repo:createMemoryRepo(), send:async () => { throw Error('No outbound requests') } })
const tab = () => {
  const map = new Map()
  return {sessionStorage:{setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)}}
}

test('All public campaign links agree with the website and the seven fixed Exness campaigns', async () => {
  assert.deepEqual(campaignIds, expected)
  const guide = readFileSync('docs/promotion-links.md','utf8')
  const csv = readFileSync('docs/promotion-links.csv','utf8')
  const html = readFileSync('public/index.html','utf8')
  assert.match(html, /<form id="handoff"[^>]+action="\/api\/register"[^>]*>\s*<input type="hidden" name="utm_source" id="handoffSource"/)
  const ctx = mock()
  const seen = []
  ctx.repo.recordReferralClick = async row => { seen.push(row) }
  for (const [source,id] of Object.entries(expected)) {
    const url = 'https://ai-arena.live/?utm_source=' + source
    assert.ok(guide.includes(url) && csv.includes(url+','+id))
    for (const json of [false,true]) {
      const utm_source = landingSource(new URL(url).search, tab())
      const r = await register(ctx,{ eligible:'yes', utm_source, campaign:'99999', clickid:'spoof', redirect:'https://example.invalid/' },json)
      assert.equal(r.status,303)
      const to = new URL(r.headers.get('location'))
      assert.equal(to.origin + to.pathname, 'https://one.exnessonelink.com/a/mockib/')
      assert.deepEqual([...to.searchParams], [['campaign',id],['clickid',seen.at(-1).clickId]])
      assert.match(seen.at(-1).clickId, /^ck_/)
      assert.equal(seen.at(-1).partnerCode,'mockib')
    }
  }
  assert.equal(new Set(seen.map(x=>x.clickId)).size, 14)
  assert.equal(seen.length,14)
})

test('Tab attribution survives internal links and language changes, updates on explicit visits, and tolerates blocked storage', () => {
  const a = tab()
  const b = tab()
  assert.equal(landingSource('?utm_source=yt-desc',a),'yt-live')
  assert.equal(landingSource('?utm_source=Instagram&lang=th',a),'instagram')
  assert.equal(landingSource('?lang=en',a),'instagram')
  assert.equal(landingSource('?utm_source=guide',a),'instagram')
  assert.equal(landingSource('?utm_source=replay',a),'instagram')
  assert.equal(landingSource('',b),'website')
  assert.equal(landingSource('?utm_source=line',a),'line')
  assert.equal(landingSource('?utm_source=website',a),'website')
  assert.equal(landingSource('?utm_source=line&utm_source=facebook',a),'website')
  assert.equal(landingSource('?utm_source=tiktok',{get sessionStorage(){throw Error('blocked')}}),'tiktok')
  assert.equal(landingSource('?utm_source=constructor',a),'website')
})

test('Unknown, duplicate and untrusted inputs cannot pick an arbitrary ID or change partner checks', async () => {
  const ctx = mock()
  for (const raw of ['__proto__','constructor','46088','tiktok&campaign=5',['line'],null]) {
    const r = await register(ctx,{eligible:true,utm_source:raw},true)
    assert.equal(new URL(r.headers.get('location')).searchParams.get('campaign'),'46094')
  }
  const dup = await register(ctx,[['eligible','yes'],['utm_source','line'],['utm_source','tiktok']])
  assert.equal(new URL(dup.headers.get('location')).searchParams.get('campaign'),'46094')
  assert.equal((await register(ctx,{utm_source:'line'})).status,400)
  const untrusted = { ...ctx,env:{...env,EXNESS_PARTNER_URL:'https://example.invalid/a/mockib'} }
  assert.equal((await register(untrusted,{eligible:'yes',utm_source:'line'})).status,503)
  const cross = opts({eligible:'yes',utm_source:'line'})
  cross.headers.origin = 'https://elsewhere.invalid'
  assert.equal((await handleCopierMember(new Request(origin+'/api/register',cross),{},ctx)).status,403)
})

test('A verified Magic Link in a fresh tab keeps only the approved source and associates the referral with the member',async () => {
  const ctx = mock()
  const params = {email:'test@example.invalid',terms_accepted:true,lang:'th',utm_source:'yt-shorts'}
  const request = new Request(origin+'/api/auth/request',opts(params,true))
  const mail = await (await handleAuth(request,{},ctx)).json()
  const login = await handleAuth(new Request(mail.test_magic_url),{},ctx)
  assert.equal(login.status,303)
  assert.equal(login.headers.get('location'),'/?lang=th&utm_source=yt-shorts#portal')
  const source = landingSource(new URL(login.headers.get('location'),origin).search,tab())
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const r = await register(ctx,{eligible:'yes',utm_source:source},false,cookie)
  const to = new URL(r.headers.get('location'))
  assert.equal(to.searchParams.get('campaign'),'46089')
  const saved = await ctx.repo.getLatestClickForMember(ctx.repo._debug.members[0].id)
  assert.equal(saved.click_id,to.searchParams.get('clickid'))
  const bad = await handleAuth(new Request(origin+'/api/auth/magic?utm_source=arbitrary'),{},ctx)
  assert.equal(bad.headers.get('location'),'/?auth=invalid#portal')
})

test('The Exness demo link requires consent and keeps each partner campaign for form and JSON clicks', async () => {
  const ctx = mock()
  const seen = []
  ctx.repo.recordReferralClick = async click => seen.push(click)
  const demo = {service_path:'exness_demo'}
  assert.equal((await register(ctx, demo)).status, 400)
  assert.equal(seen.length, 0)
  for (const [source, id] of Object.entries(expected)) {
    for (const json of [false, true]) {
      const r = await register(ctx, {...demo, eligible:'yes', utm_source:source}, json)
      assert.equal(r.status, 303)
      const to = new URL(r.headers.get('location'))
      assert.equal(to.origin + to.pathname, 'https://one.exnessonelink.com/a/mockib/')
      assert.equal(to.searchParams.get('campaign'), id)
      assert.equal(to.searchParams.get('clickid'), seen.at(-1).clickId)
      assert.equal(seen.at(-1).servicePath, 'exness_demo')
      assert.equal(seen.at(-1).memberId, null)
    }
  }
  assert.equal(seen.length, 14)
  assert.equal(ctx.repo._debug.accounts.length, 0)
})

test('A signed-in demo visit never becomes a real copier referral or account', async () => {
  const ctx = mock()
  const req = new Request(origin+'/api/auth/request', opts({email:'demo@example.invalid',terms_accepted:true,lang:'en'}, true))
  const mail = await (await handleAuth(req, {}, ctx)).json()
  const login = await handleAuth(new Request(mail.test_magic_url), {}, ctx)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const member = ctx.repo._debug.members[0].id
  const click = service_path => register(ctx, {eligible:'yes', service_path}, false, cookie)
  assert.equal((await click('exness_demo')).status, 303)
  assert.equal(await ctx.repo.getLatestClickForMember(member), null)
  const real = await click('mt5_vps_ea')
  const realId = new URL(real.headers.get('location')).searchParams.get('clickid')
  assert.equal((await click('exness_demo')).status, 303)
  assert.equal((await ctx.repo.getLatestClickForMember(member)).click_id, realId)
  const verify = new Request(origin+'/api/copier/verify', opts({service_path:'exness_demo', consent:true}, true, cookie))
  const rejected = await handleCopierMember(verify, {}, ctx)
  assert.equal(rejected.status, 422)
  assert.equal(ctx.repo._debug.accounts.length, 0)
})

test('Magic links carry only a recognized member panel and keep campaign attribution', async () => {
  for (const goal of ['ea','vps','trial','//outside.invalid',['vps']]) {
    const ctx = mock()
    const params = {email:'test@example.invalid',terms_accepted:true,lang:'th',utm_source:'yt-shorts',goal}
    const mail = await (await handleAuth(new Request(origin+'/api/auth/request',opts(params,true)),{},ctx)).json()
    const url = new URL(mail.test_magic_url)
    const allowed = ['ea','vps','trial'].includes(goal)
    assert.equal(url.searchParams.get('goal'), allowed ? goal : null)
    if (goal === 'trial') url.searchParams.append('goal', 'ea')
    const login = await handleAuth(new Request(url),{},ctx)
    assert.equal(login.status,303)
    const suffix = allowed && goal !== 'trial' ? '&goal=' + goal : ''
    assert.equal(login.headers.get('location'),'/?lang=th&utm_source=yt-shorts'+suffix+'#portal')
  }
})
