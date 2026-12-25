import test from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryRepo } from '../netlify/lib/db.mjs'
import { hmacHex } from '../netlify/lib/http.mjs'
import { handlePerformance } from '../netlify/functions/copier-master-performance.mjs'
import { handleTelemetry } from '../netlify/functions/copier-telemetry.mjs'
import { capitalSimulations, liveResult } from '../public/js/master-results.mjs'

const now = Date.parse('2026-01-12T12:00:00Z')
const url = 'https://test.invalid/api/copier/master-performance'
const tel = 'https://test.invalid/api/copier/master-telemetry'
const env = {INGEST_SECRET: 'mock-local-ingest-key-for-fixtures'}
const digest = raw => hmacHex(env.INGEST_SECRET, 'arena-master-performance-v1\n' + raw)
const report = {first_fill_ms: now - 7*86400000, checked_ms: now-4000, balance_cents: 12000,
  equity_cents: 11801, net_pnl_cents: 1801, open_count: 2}
const account = {updated_utc:new Date(now-1000).toISOString(), currency:'USC', copier_mode:'LIVE',
  balance_usd:120, equity_usd:118.03, daily_pnl_usd:-0.83, daily_pnl_pct:-0.71, max_daily_loss_pct:4, open_positions_count:2}
function push(repo, b, sign = digest) {
  const raw = typeof b === 'string' ? b : JSON.stringify(b)
  return handlePerformance(new Request(url,{method:'POST',body:raw,headers:{
    authorization: 'Bearer ' + env.INGEST_SECRET,'x-master-performance-signature':sign(raw),
  }}),{repo,env,now})
}
async function send(repo, m) {
  const res = await handleTelemetry(new Request(tel,{method:'POST',body:JSON.stringify(m),
    headers:{authorization: 'Bearer ' + env.INGEST_SECRET}}),{repo,env,now})
  assert.equal(res.status,200)
}
async function get(repo, t=now) {
  return (await handleTelemetry(new Request(tel),{repo,env,now:t})).json()
}

test('Reconciled MT5 summary and daily result remain independent through the public endpoint and cards',async()=>{
  for (const pnl of [1801,0,-753]) {
    const repo=createMemoryRepo()
    await send(repo,{...account,performance:report,cumulative_pnl_usd:12,login:'private'})
    const prev=await get(repo)
    assert.equal(prev.performance,null)
    assert.equal((await push(repo,{...report,net_pnl_cents:pnl})).status,200)
    const view=await get(repo)
    assert.deepEqual(view.telemetry,prev.telemetry)
    assert.deepEqual(view.stats,prev.stats)
    assert.deepEqual(view.history,prev.history)
    assert.doesNotMatch(JSON.stringify(view),/balance_cents|equity_cents|private|performance_basis_ready|net_pnl_cents/)
    const result=liveResult(view,now)
    assert.equal(result.cumulative.amount,pnl/100)
    assert.equal(result.cumulative.pct,pnl*100/(report.equity_cents-pnl))
    assert.equal(result.amount,-0.83)
    assert.deepEqual(capitalSimulations(result).tiers.map(t=>t.cumulative.amount),[pnl/10,pnl,pnl*10])
    assert.equal((await get(repo,now+116000)).performance,null)
  }
})

test('Only a route-specific signed, fresh, minimal integer summary can be stored',async()=>{
  const repo=createMemoryRepo()
  for (const sign of [()=>'',()=>digest('other'),raw=>hmacHex(env.INGEST_SECRET,'arena-master-fill-v1\n'+raw)]) {
    assert.equal((await push(repo,report,sign)).status,401)
  }
  for (const update of [{login:'secret'}, {first_fill_ms:0}, {checked_ms:now+1}, {checked_ms:now-120000},
    {open_count:-1}, {open_count:0}, {net_pnl_cents:0.2}, {equity_cents:0}, {net_pnl_cents:'3'}, {balance_cents:null}]) {
    assert.equal((await push(repo,{...report,...update})).status,400)
  }
  assert.equal((await push(repo,'{')).status,400)
  assert.equal((await push(repo,'X'.repeat(1025))).status,413)
  assert.equal((await handlePerformance(new Request(url),{repo,env,now})).status,405)
  assert.equal((await handlePerformance(new Request(url,{method:'POST'}),{repo,env:{},now})).status,503)
  assert.equal(await repo.getPerformanceBasis(),null)
})

test('Report alone cannot bring a Master online or replace a more recent reading',async()=>{
  const repo=createMemoryRepo()
  await push(repo,report)
  for(const back of [0,1000]) await push(repo,{...report,checked_ms:report.checked_ms-back,net_pnl_cents:0})
  const empty=await get(repo)
  assert.equal(empty.online,false)
  assert.equal(empty.performance,null)
  assert.equal(empty.history.length,0)
  await send(repo,account)
  assert.equal((await get(repo)).performance.cumulative_pnl_usd,18.01)
  assert.equal((await get(repo,now+120000)).performance,null)
  repo.getPerformanceBasis=async()=>{throw new Error('unavailable')}
  const partial=await get(repo)
  assert.equal(partial.performance,null)
  assert.equal(partial.telemetry.daily_pnl_usd,-0.83)
})

test('Wrong account basis, unavailable readings or inconsistent flat equity withhold totals',async()=>{
  for (const change of [{balance_usd:121},{open_positions_count:0},{currency:'USD'},{copier_mode:'DRY_RUN'},
    {daily_pnl_pct:null},{max_daily_loss_pct:0},{updated_utc:new Date(now-120000).toISOString()}]) {
    const repo=createMemoryRepo()
    await push(repo,report)
    await send(repo,{...account,...change})
    assert.equal((await get(repo)).performance,null)
  }
  for(const open_positions_count of [undefined,0]){
    const repo=createMemoryRepo()
    await push(repo,{...report,open_count:0,equity_cents:12000})
    await send(repo,{...account,open_positions_count,equity_usd:120})
    assert.equal(Boolean((await get(repo)).performance),open_positions_count===0)
  }
})

const curveReport = {
  ...report, first_fill_ms:report.checked_ms-2.5*3600000, booked_cents:[-1,-50,1234,2000],
}
function pushCurve(repo, data, version = '2', signed = '2') {
  const raw = JSON.stringify(data)
  return handlePerformance(new Request(url, { method:'POST',body:raw,headers:{
    'x-master-performance-version':version,
    'x-master-performance-signature':hmacHex(env.INGEST_SECRET,'arena-master-performance-v'+signed+'\n'+raw),
  }}), {repo,env,now})
}

test('Complete series starts with the actual first execution cost, ending at the matching mark', async () => {
  const { masterCurve } = await import('../public/js/master-curve.mjs')
  const repo = createMemoryRepo()
  await send(repo,account)
  assert.equal((await pushCurve(repo,curveReport)).status,200)
  const data = await get(repo)
  const result = liveResult(data, now)
  const { booked,latest } = masterCurve(data.performance,result)
  assert.deepEqual(booked.map(p=>p.time - result.cumulative.since),[0,3600000,7200000,9000000])
  assert.deepEqual(booked.map(p=>p.value),[-0.01,-0.5,12.34,20])
  assert.deepEqual(latest,{ time:result.cumulative.checked, value:18.01 })
  assert.equal(latest.value, result.cumulative.amount)
  assert.equal(result.amount,-0.83)
  assert.equal(masterCurve({...data.performance,booked_cents:[100]},result),null)
  assert.equal(masterCurve({...data.performance,checked_utc:account.updated_utc},result),null)
  assert.equal(masterCurve(data.performance,liveResult(data,now+116000)),null)
  assert.equal((await get(repo,now+116000)).performance,null)
  assert.doesNotMatch(JSON.stringify(data),/curve_ref|net_pnl_cents|equity_cents|balance_cents/)
  // A rollback to a fresh v1 summary must not reuse a previously stored graph.
  await push(repo,{...report,checked_ms:now-1000})
  const older = await get(repo)
  assert.equal(masterCurve(older.performance,liveResult(older,now)),null)
  assert.equal(older.performance.cumulative_pnl_usd,18.01)
})

test('Curve cannot come from a v1 signature, arbitrary extra fields or incomplete and inconsistent data',async()=>{
  const repo=createMemoryRepo()
  assert.equal((await pushCurve(repo,curveReport,'2','1')).status,401)
  assert.equal((await pushCurve(repo,curveReport,'3')).status,400)
  assert.equal((await pushCurve(repo,report)).status,400)
  assert.equal((await push(repo,curveReport)).status,400)
  assert.equal((await pushCurve(repo,{...curveReport,notes:'x'.repeat(8192)})).status,413)
  for (const change of [{login:1},{first_fill_ms:report.checked_ms},
    {open_count:0,equity_cents:12000}, {open_count:0,equity_cents:12000,net_pnl_cents:1999},
    ...[[],null,[0,0,2000],[0,1,2,3,2000],[1,2,null,2000],[1,'2',3,2000],
      [1,2,0.1,2000],[1,2,1e14,2000],[1,2,3,2005]].map(booked_cents=>({booked_cents}))]) {
    assert.equal((await pushCurve(repo,{...curveReport,...change})).status,400)
  }
  assert.equal(await repo.getPerformanceBasis(),null)
})

test('Bounded samples always retain the first and last point for short and long accounts',async()=>{
  const { checkpointStep,validCheckpoints } = await import('../public/js/master-curve.mjs')
  for (const duration of [1,3600000,3600001,360*3600000,360*3600000+1,3650*86400000]) {
    const n = Math.ceil(duration/checkpointStep(duration))+1
    assert.ok(n<=361 && n>=2)
    assert.ok(validCheckpoints(Array(n).fill(0),duration))
    assert.equal(validCheckpoints(Array(n-1).fill(0),duration),false)
    assert.equal(validCheckpoints(Array(n),duration),false)
  }
})

test('Signed P&L uses net deposits and the same cumulative percentage at every scale', async () => {
  for (const pnl of [1801, 0, -753]) {
    for (const funding of [10000, 20000, 1000]) {
      const repo = createMemoryRepo()
      const balance = funding + 2000
      const equity = funding + pnl
      // A new price and cent rounding can change open equity between snapshots.
      await send(repo, {...account, balance_usd:balance/100, equity_usd:(equity+3)/100})
      const signed = {...curveReport, balance_cents:balance, equity_cents:equity+1, net_pnl_cents:pnl}
      assert.equal((await pushCurve(repo, signed)).status, 200)
      const data = await get(repo)
      const result = liveResult(data, now)
      const expected = pnl * 100 / funding
      assert.equal(data.performance.cumulative_pnl_pct, expected)
      assert.equal(result.cumulative.pct, expected)
      assert.equal(result.pct, account.daily_pnl_pct)
      assert.deepEqual(capitalSimulations(result).tiers.map(t=>t.cumulative.pct), [expected,expected,expected])
      assert.equal(liveResult(data, now+116000).cumulative, null)
    }
  }
})

test('Zero or negative net deposits omit only the percentage across both report versions', async () => {
  for (const funding of [0, -100]) {
    for (const v2 of [true,false]) {
      const repo = createMemoryRepo()
      await send(repo,account)
      const pnl = report.equity_cents - funding
      const receipt = v2
        ? await pushCurve(repo,{...curveReport,net_pnl_cents:pnl,booked_cents:[0,0,0,report.balance_cents-funding]})
        : await push(repo,{...report,net_pnl_cents:pnl})
      assert.equal(receipt.status,200)
      const data = await get(repo)
      assert.equal(Object.hasOwn(data.performance,'cumulative_pnl_pct'),false)
      const result = liveResult(data,now)
      assert.equal(result.cumulative.amount,pnl/100)
      assert.ok(capitalSimulations(result).tiers.every(t=>t.cumulative.pct===undefined))
      assert.equal(result.pct,account.daily_pnl_pct)
    }
  }
})
