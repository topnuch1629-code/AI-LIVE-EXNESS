import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { liveResult, equityWindow, plotEquity } from '../public/js/master-results.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'
import { handleTelemetry } from '../netlify/functions/copier-telemetry.mjs'
import { handleCopierMember } from '../netlify/functions/copier-member.mjs'

const now = Date.parse('2026-12-21T12:00:00Z')
const stamp = seconds => new Date(now - seconds * 1000).toISOString()
const sample = (overrides = {}) => ({
  ok: true, online: true, telemetry: {
    updated_utc: stamp(0), account_type: 'cent', copier_mode: 'LIVE', entry_guard_ready: true,
    daily_pnl_usd: 2, daily_pnl_pct: 1, equity_usd: 202, open_positions_count: 0,
    active_top2: ['Grok', 'OpenAI'], ...overrides,
  },
})

test('The team photo and Master Live precede standings and the EA steps keep the existing referral form', () => {
  const html = readFileSync('public/index.html','utf8')
  assert.doesNotMatch(html, /challenge|gameStart|playChallenge|gameAuth/i)
  for (const file of ['challenge.css','js/challenge.mjs','js/challenge-chart.mjs','js/challenge-core.mjs']) {
    assert.equal(existsSync('public/' + file), false)
  }
  const hero = html.slice(html.indexOf('<section class="hero"'), html.indexOf('<section class="wrap" id="highlights"'))
  assert.match(hero, /id="masterFigures" hidden/)
  assert.match(hero, /class="poster"[^]*class="cast"[^>]*fetchpriority="high"[^]*id="masterProof"[^]*id="standings"/)
  const layout = readFileSync('public/arena.css','utf8')
  assert.match(layout, /grid-template-areas:"art account" "info info"/)
  assert.doesNotMatch(layout, /\.arenaGrid \.poster\s*\{[^}]*display:\s*none/)
  const ea = html.slice(html.indexOf('id="arena-ea"'), html.indexOf('id="exness-copy"'))
  assert.match(ea, /id="heroRegister"[^>]+disabled/)
  assert.match(ea, /id="heroMember" href="#portal"/)
  assert.match(ea, /referral commission/)
  assert.doesNotMatch(hero, /trialPicks|trialValue|trialJoin/)
  assert.match(html, /id="handoff" method="post" action="\/api\/register"/)
  assert.match(html, /<div class="copyInfo">[\s\S]*Copying AI trades on MT5[\s\S]*id="handoffStatus"[^>]*><\/p>\s*<\/div>/)
  assert.match(html, /Registration and deposits do not start copying automatically/)
  assert.match(html, /id="eligibility" name="eligible" value="yes" required form="handoff"/)
  assert.match(html, /<details id="trialDetails"[^>]*>[\s\S]*id="trialPicks"/)
})

test('Gains, losses and flat days use reported values without projecting a member return', () => {
  for (const n of [-1,0,1]) {
    const m = liveResult(sample({ daily_pnl_pct:n, daily_pnl_usd:2*n }), now)
    assert.equal(m.pct,n)
    assert.equal(m.amount, n ? 2*n : null)
    assert.equal(m.positions,0)
    assert.deepEqual(m.pair,['Grok','OpenAI'])
  }
  for (const amount of [0,null,undefined,-3,NaN,'3']) {
    assert.equal(liveResult(sample({daily_pnl_usd:amount}), now).amount,null)
  }
})

test('Delayed, simulated, incomplete and future reports cannot appear as live results', () => {
  const d = sample()
  for (const body of [null, {}, {...d, ok:false}, {...d, online:false}, ...[
    {account_type:'standard'}, {copier_mode:'DRY_RUN'}, {entry_guard_ready:false},
    {updated_utc:stamp(120)}, {updated_utc:stamp(-1)}, {updated_utc:'invalid'},
    {daily_pnl_pct:null}, {equity_usd:0}, {equity_usd:Infinity},
  ].map(sample)]) assert.equal(liveResult(body,now),null)
  assert.ok(liveResult(sample({updated_utc:stamp(119)}), now))
  assert.equal(liveResult(d,now+120000),null)
})

test('Only a distinct pair reported by the real account appears in the hero', () => {
  for (const ids of [null,[],['Claude'],['Claude','Claude'],['Other','Grok'],['constructor','Grok']]) {
    assert.deepEqual(liveResult(sample({active_top2:ids}), now).pair,[])
  }
})

test('Separate mixed live and practice history without revealing additional account fields', async () => {
  const repo = createMemoryRepo()
  for (const [seconds,mode] of [[90,'LIVE'],[70,'DRY_RUN'],[40,'LIVE'],[10,'LIVE'],[0,'LIVE']]) {
    const m = sample({updated_utc:stamp(seconds),copier_mode:mode,equity_usd:200-seconds}).telemetry
    await repo.saveTelemetry(m,m.updated_utc)
  }
  const response = await handleTelemetry(new Request('https://example.invalid/api/copier/master-telemetry'),{repo,env:{},now})
  const data = await response.json()
  assert.deepEqual(Object.keys(data.history[0]).sort(), ['daily_pnl_pct','equity_usd','is_live','updated_utc'])
  assert.deepEqual(data.history.map(p=>p.is_live),[true,false,true,true,true])
  const points = equityWindow(data.history,liveResult(data,now))
  assert.deepEqual(points.map(p=>p.value),[160,190,200])
  assert.equal(plotEquity(points,100,50),'0.00,50.00 75.00,12.50 100.00,0.00')
})

test('Chart breaks at data gaps and stays flat for unchanged equity', () => {
  const m = liveResult(sample(),now)
  const point = {is_live:true,updated_utc:stamp(10),equity_usd:m.equity}
  assert.equal(plotEquity(equityWindow([point],m),100,50),'0.00,25.00 100.00,25.00')
  for (const p of [{updated_utc:stamp(120)}, {is_live:undefined},{equity_usd:null},{equity_usd:0},{updated_utc:'bad'}]) {
    assert.equal(plotEquity(equityWindow([{...point,...p}],m),100,50),'')
  }
  assert.deepEqual(equityWindow([point],null),[])
})

test('Guest registration keeps the age check, partner attribution and EA route without signing anyone up', async () => {
  const origin = 'https://example.invalid'
  const env = { PUBLIC_BASE_URL:origin, EXNESS_PARTNER_URL:'https://one.toexness.com/a/mockib', ARENA_SESSION_KEY:'x'.repeat(40) }
  const seen = []
  const repo = { recordReferralClick: async item => seen.push(item) }
  const submit = params => handleCopierMember(new Request(origin+'/api/register', {
    method:'POST', headers:{origin}, body:new URLSearchParams(params),
  }), {}, {env,repo,now})
  assert.equal((await submit({})).status,400)
  assert.equal((await submit({eligible:'yes',service_path:'exness_copy'})).status,409)
  assert.equal(seen.length,0)
  const r = await submit({eligible:'yes',service_path:'mt5_vps_ea'})
  assert.equal(r.status,303)
  const next = new URL(r.headers.get('location'))
  assert.equal(next.origin + next.pathname, 'https://one.exnessonelink.com/a/mockib/')
  assert.equal(next.searchParams.get('campaign'), '46094')
  assert.equal(seen.length,1)
  assert.equal(seen[0].memberId,null)
  assert.equal(seen[0].servicePath,'mt5_vps_ea')
  assert.equal(next.searchParams.get('clickid'),seen[0].clickId)
})

test('FAQ is followed by the footer disclosure without a duplicate capital example', () => {
  const html = readFileSync('public/index.html', 'utf8')
  const app = readFileSync('public/js/app.mjs', 'utf8')
  assert.doesNotMatch(html + app, /capitalExample|capitalActual|capitalSimulation\b/)
  assert.match(html, /id="faq"[^]*?<\/section>\s*<\/main>\s*<footer>[^]*?IB \/ Affiliate Disclosure &amp; Risk Warning/)
})

test('Demo standings use the net sign after costs without a fixed green total', () => {
  const app = readFileSync('public/js/app.mjs', 'utf8')
  const css = readFileSync('public/styles.css', 'utf8')
  assert.match(app, /const net = card\.querySelector\('\.total strong'\)\s+net\.className = r\.net >= 0 \? 'up' : 'down'\s+net\.textContent = cash\(r\.net\)/)
  assert.match(css, /\.down\s*\{\s*color:\s*var\(--red\)/)
  assert.doesNotMatch(css, /\.total\s+strong\s*[,\{][^}]*color:\s*var\(--mint\)/)
})

test('Capital Simulator cards scale 10x, 100x and 1,000x accurately with clear labeling and keep Master Live unchanged', async () => {
  const { capitalSimulations } = await import('../public/js/master-results.mjs')
  const html = readFileSync('public/index.html', 'utf8')
  const simStart = html.indexOf('id="capitalSimulator"')
  const simSection = html.slice(simStart, html.indexOf('</section>', simStart))
  assert.ok(simStart > html.indexOf('id="masterProof"'))
  assert.ok(simStart > html.indexOf('id="live-feed"'))
  assert.deepEqual([...simSection.matchAll(/data-capital="(\d+)"/g)].map(m => Number(m[1])), [1, 10, 100, 1000])
  assert.match(simSection, /Simulation · Not actual/)
  assert.match(simSection, /Not real capital, not leverage, and not a prediction of returns/)
  assert.match(simSection, /Baseline \(1× actual\)/)
  assert.match(html, /href="#capitalSimulator" class="simJumpLink"/)

  const source = sample({ equity_usd: 117.83, daily_pnl_usd: -0.84, daily_pnl_pct: -0.71, open_positions_count: 2 })
  const result = Object.freeze(liveResult(source, now))
  const sim = capitalSimulations(result)
  assert.equal(sim.actualEquity, 117.83)
  assert.equal(sim.pct, -0.71)
  assert.equal(sim.positions, 2)
  assert.deepEqual(sim.pair, ['Grok', 'OpenAI'])
  assert.deepEqual(sim.tiers, [
    { scale: 10, equity: 1178.3, amount: -8.4 },
    { scale: 100, equity: 11783, amount: -84 },
    { scale: 1000, equity: 117830, amount: -840 },
  ])
  // Real Master Live object stays completely untouched.
  assert.equal(result.equity, 117.83)
  assert.equal(result.amount, -0.84)

  const noAmt = capitalSimulations(liveResult(sample({ equity_usd: 117.83, daily_pnl_usd: 0, daily_pnl_pct: 0 }), now))
  assert.deepEqual(noAmt.tiers.map(t => t.amount), [null, null, null])
  assert.equal(capitalSimulations(liveResult(source, now + 120000)), null)
  assert.equal(capitalSimulations({ equity: 1e14 }), null)
  assert.equal(capitalSimulations(result, [0]), null)
})

function verifiedPerformance(overrides = {}) {
  return {
    source: 'mt5_history', history_complete: true, cash_flows_reconciled: true,
    first_fill_utc: stamp(86400 * 8), checked_utc: stamp(5), cumulative_pnl_usd: 12.34,
    ...overrides,
  }
}

test('A positive lifetime result and a losing day remain separate at every simulated size', async () => {
  const { capitalSimulations } = await import('../public/js/master-results.mjs')
  const data = sample({daily_pnl_usd:-0.83, daily_pnl_pct:-0.73})
  data.performance = verifiedPerformance()
  const m = liveResult(data, now)
  Object.freeze(m.cumulative)
  assert.equal(m.cumulative.amount, 12.34)
  assert.equal(m.amount, -0.83)
  const tiers = capitalSimulations(m).tiers
  assert.deepEqual(tiers.map(t => t.cumulative.amount), [123.4,1234,12340])
  assert.deepEqual(tiers.map(t => t.amount), [-8.3,-83,-830])
  for (const tier of tiers) assert.equal(tier.cumulative.since, m.cumulative.since)
  for (const pnl of [0, -0.01, -150.35]) {
    const dayUp = liveResult({...sample(), performance:verifiedPerformance({cumulative_pnl_usd:pnl})},now)
    assert.equal(dayUp.cumulative.amount,pnl)
    assert.equal(dayUp.amount,2)
    assert.equal(capitalSimulations(dayUp).tiers.at(-1).cumulative.amount,Math.round(pnl*100)*10)
  }
})

test('Only a complete, fresh, reconciled Master MT5 report can supply cumulative P&L', async () => {
  const { capitalSimulations } = await import('../public/js/master-results.mjs')
  const bad = [
    {source:'partner'}, {source:'mt5'}, {history_complete:false}, {cash_flows_reconciled:false},
    {first_fill_utc:stamp(-1)}, {first_fill_utc:stamp(2)}, {first_fill_utc:'2026-02-30T00:00:00.000Z'},
    {checked_utc:stamp(-1)}, {checked_utc:stamp(120)}, {checked_utc:'bad'},
    ...[null,undefined,NaN,Infinity,1e14,0.123,'24'].map(cumulative_pnl_usd=>({cumulative_pnl_usd})),
  ]
  for (const performance of [null, undefined, {}, ...bad.map(verifiedPerformance)]) {
    const m = liveResult({...sample({ balance_usd: 30 }), performance, history:[{ equity_usd: 1 }]}, now)
    assert.equal(m.cumulative,null)
    assert.equal(m.amount,2)
    assert.ok(capitalSimulations(m).tiers.every(t => !t.cumulative))
  }
  const data = {...sample(), performance:verifiedPerformance()}
  assert.ok(liveResult(data, now+114999).cumulative)
  assert.equal(liveResult(data, now+115000).cumulative, null)
  assert.equal(liveResult(data, now+120000),null)
  assert.equal(liveResult({...sample({copier_mode:'DRY_RUN'}), performance:data.performance},now),null)
})

test('Legacy reports and invalid cumulative percentages never substitute the daily percentage', () => {
  for (const pct of [undefined, null, NaN, Infinity, '15.5', -12, 0]) {
    const data = {...sample(), performance: verifiedPerformance({cumulative_pnl_pct:pct})}
    const result = liveResult(data, now)
    assert.equal(result.cumulative.amount, 12.34)
    assert.equal(result.cumulative.pct, undefined)
    assert.equal(result.pct, 1)
  }
})
