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

test('New visitors recover the last confirmed amount, rate and curve without reviving stale data', async () => {
  const { createMasterDisplay } = await import('../public/js/master-results.mjs')
  const { masterCurve } = await import('../public/js/master-curve.mjs')
  const repo = createMemoryRepo()
  await pushCurve(repo,curveReport)
  await send(repo,account)
  const current = await get(repo)
  assert.equal(current.last_verified_performance, undefined)
  const later = now + 86400000
  const expired = await get(repo,later)
  assert.equal(expired.performance, null)
  assert.equal(expired.online, false)
  assert.equal(liveResult(expired,later), null)
  const display = createMasterDisplay()
  const { live, result, delayed, performance } = display(expired,later)
  assert.equal(live,null)
  assert.ok(delayed)
  assert.equal(result.equity,118.01)
  assert.equal(result.pct,undefined)
  assert.equal(result.positions,null)
  assert.equal(result.cumulative.checked,curveReport.checked_ms)
  assert.equal(result.cumulative.amount,18.01)
  assert.equal(result.cumulative.pct,18.01)
  assert.equal(masterCurve(performance,result).latest.value,18.01)
  assert.equal(capitalSimulations(result,[1000]).tiers[0].cumulative.amount,18010)
  assert.doesNotMatch(JSON.stringify(expired),/curve_ref|balance_cents|equity_cents|net_pnl_cents|performance_basis_ready/)
  assert.equal((await repo.getLatestTelemetry()).updated_utc,account.updated_utc)
})

test('A lagging history keeps the daily result current. Offline, recovery and reordered responses are independent', async () => {
  const { createMasterDisplay } = await import('../public/js/master-results.mjs')
  const repo=createMemoryRepo()
  const older = { ...curveReport,checked_ms:now-360000, first_fill_ms:curveReport.first_fill_ms }
  // An earlier receipt was already eligible when it was posted.
  await repo.saveTelemetry({ ...account, account_type:'cent', entry_guard_ready:true, performance_basis_ready:true,
    updated_utc:new Date(older.checked_ms).toISOString() },new Date(older.checked_ms).toISOString())
  await repo.savePerformanceBasis(older,new Date(older.checked_ms).toISOString())
  await send(repo,{...account,equity_usd:121,balance_usd:121,open_positions_count:0})
  const cold = await get(repo)
  assert.equal(cold.performance,null)
  const display = createMasterDisplay()
  const delayed=display(cold,now)
  assert.equal(delayed.result.amount,-0.83)
  assert.equal(delayed.result.equity,121)
  assert.equal(delayed.result.cumulative.amount,18.01)
  assert.equal(delayed.live.cumulative,null)
  assert.ok(delayed.delayed)
  const outage=display(null,now)
  assert.equal(outage.live,null)
  assert.equal(outage.result.cumulative.amount,18.01)
  const recovered = {...report,first_fill_ms:older.first_fill_ms,open_count:0,equity_cents:12100,balance_cents:12100,net_pnl_cents:-321}
  await push(repo,recovered)
  const data=await get(repo)
  const ready=display(data,now)
  assert.equal(ready.delayed,false)
  assert.equal(ready.result.cumulative.amount,-3.21)
  assert.equal(display(cold,now).result.cumulative.amount,-3.21)
  const stale = display(data,now+130000)
  assert.equal(stale.live,null)
  assert.equal(stale.delayed,true)
  assert.equal(stale.result.cumulative.amount,-3.21)
  const dry={...cold,telemetry:{...cold.telemetry,copier_mode:'DRY_RUN'}}
  assert.equal(display(dry,now).result,null)
  assert.equal(display(null,now).result,null)
})

test('Historical display needs an actual matching heartbeat and validated report, including for a zero result',async()=>{
  const { createMasterDisplay }=await import('../public/js/master-results.mjs')
  const repo=createMemoryRepo()
  await push(repo,{...report,net_pnl_cents:0})
  await send(repo,{...account,balance_usd:1000})
  const mismatch=await get(repo,now+900000)
  assert.equal(mismatch.last_verified_performance,undefined)
  await send(repo,{...account,updated_utc:new Date(now).toISOString()})
  const view=await get(repo,now+900000)
  const record=view.last_verified_performance
  assert.equal(createMasterDisplay()(view,now+900000).result.cumulative.amount,0)
  for (const change of [{checked_utc:new Date(now+900001).toISOString()}, {source:'untrusted'},
    {cash_flows_reconciled:false},{equity_usd:0},{cumulative_pnl_usd:null}]){
    assert.equal(createMasterDisplay()({...view,last_verified_performance:{...record,...change}},now+900000).result,null)
  }
  repo.getLastVerifiedPerformance=async()=>{throw Error('archive unavailable')}
  assert.equal((await get(repo,now+900000)).last_verified_performance,undefined)
})
