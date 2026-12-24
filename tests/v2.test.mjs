import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { arenaSnapshot } from '../public/js/core.mjs'
import { preferred } from '../public/js/language.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'
import { handleAuth } from '../netlify/functions/auth.mjs'
import { handleIngest } from '../netlify/functions/copier-ingest.mjs'
import { handleMasterFill } from '../netlify/functions/copier-master-fill.mjs'
import { hmacHex, sha256Hex } from '../netlify/lib/http.mjs'
import { handleTelemetry } from '../netlify/functions/copier-telemetry.mjs'
import { handleSignals } from '../netlify/functions/copier-signals.mjs'
import { handlePostback } from '../netlify/functions/exness-postback.mjs'
import { handleCopierMember } from '../netlify/functions/copier-member.mjs'
import { handleReview } from '../netlify/functions/review.mjs'
import { runRecheckSweep } from '../netlify/functions/copier-recheck.mjs'

const BASE = 'https://ai-arena.live'
const NOW = Date.parse('2026-12-23T02:45:00Z')

function makeEnv(extra = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const env = {
    PUBLIC_BASE_URL: BASE,
    EXNESS_PARTNER_URL: 'https://one.toexness.com/a/mockib',
    EXNESS_COPY_STRATEGY_URL: 'https://social-trading.exness.com/strategy/mock',
    COPIER_MIN_DEPOSIT_USD: '100',
    COPIER_MAX_DAILY_LOSS_PCT: '5',
    ARENA_SESSION_KEY: 's'.repeat(40),
    ARENA_REVIEW_KEY: 'r'.repeat(40),
    INGEST_SECRET: 'i'.repeat(32),
    EXNESS_POSTBACK_TOKEN: 'p'.repeat(32),
    EXNESS_REPORT_ID: 'key-id',
    EXNESS_REPORT_ORIGIN: 'https://reports.example',
    EXNESS_REPORT_PKCS8: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    TELEGRAM_BOT_TOKEN: '123:mock',
    TELEGRAM_ADMIN_CHAT_ID: '99999',
    RESEND_API_KEY: 're_mock',
    MAIL_FROM: 'AI Arena Live <no-reply@ai-arena.live>',
    ALLOW_TEST_OTP_ECHO: '1',
    ...extra,
  }
  return { env, publicKey }
}

// Mirrors AIArenaCopier.mq5 FindJsonValuePos(json, key) behavior to catch key collisions!
function mql5FindValue(jsonText, key) {
  const pat = `"${key}"`
  const idx = jsonText.indexOf(pat)
  assert.ok(idx >= 0, `EA key missing: ${key}`)
  assert.equal(jsonText.indexOf(pat, idx + pat.length), -1, `Duplicate key collision in EA JSON: ${key}`)
  let p = idx + pat.length
  while (p < jsonText.length && /[\s:]/.test(jsonText[p])) p++
  return jsonText.slice(p)
}

function makeMockSend(publicKey, handlers = {}) {
  const tgMessages = []
  const emails = []
  const send = async (url, init = {}) => {
    const u = new URL(url)
    if (u.hostname === 'api.telegram.org') {
      tgMessages.push(JSON.parse(init.body))
      return Response.json({ ok: true })
    }
    if (u.hostname === 'api.resend.com') {
      emails.push(JSON.parse(init.body))
      return Response.json({ id: 'mock-email' })
    }
    if (u.hostname === 'reports.example') {
      const payload = Buffer.from(init.headers['EXN-DATA'], 'base64url')
      const sigOk = verify(null, payload, publicKey, Buffer.from(init.headers['EXN-SIGN'], 'base64url'))
      assert.equal(sigOk, true, 'Exness API Ed25519 signature must verify')
      if (u.pathname.endsWith('/clients/accounts')) {
        const res = handlers.accounts ? handlers.accounts(u) : { data: [] }
        if (res === 'offline') throw new Error('network down')
        return Response.json(res)
      }
      if (u.pathname.endsWith('/clients')) {
        const res = handlers.clients ? handlers.clients(u) : { data: [] }
        if (res === 'offline') throw new Error('network down')
        return Response.json(res)
      }
    }
    throw new Error(`Unexpected fetch to ${url}`)
  }
  return { send, tgMessages, emails }
}

async function signInMember(repo, env, send, email = 'trader@example.com', at = NOW) {
  const r1 = await handleAuth(
    new Request(`${BASE}/api/auth/request`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ email, terms_accepted: true, newsletter_opt_in: true, marketing_opt_in: false }),
    }),
    { ip: '198.51.100.1' },
    { repo, env, send, now: at },
  )
  assert.equal(r1.status, 200)
  const d1 = await r1.json()
  assert.ok(/^[0-9]{6}$/.test(d1.test_otp))

  const r2 = await handleAuth(
    new Request(`${BASE}/api/auth/verify`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ email, code: d1.test_otp }),
    }),
    { ip: '198.51.100.1' },
    { repo, env, send, now: at },
  )
  assert.equal(r2.status, 200)
  const cookie = r2.headers.get('set-cookie').split(';')[0]
  return { cookie, email }
}

test('arenaSnapshot ranks all 4 teams, marks Top-2 activeCopy, and rejects malformed feeds', () => {
  const feed = {
    updated_at_utc: new Date(NOW).toISOString(),
    engine_version: 'v5.6',
    bots: [
      { id: 'Grok', balance: 9885.69, floating: 0, apiTotal: 20.57, wins: 2, losses: 7, profitFactor: 0.75, history: [10000, 9885.69], rationale: 'Flat wait' },
      { id: 'Gemini', balance: 10362.62, floating: -12.6, apiTotal: 29.114, wins: 43, losses: 38, profitFactor: 1.12, history: [10000, 10350.02], rationale: 'Sell UKOIL' },
      { id: 'Claude', balance: 10174.29, floating: 0, apiTotal: 26.29, wins: 14, losses: 14, profitFactor: 1.19, history: [10000, 10174.29], rationale: 'Wait XAU' },
      { id: 'OpenAI', balance: 9966.51, floating: 0, apiTotal: 18.03, wins: 5, losses: 4, profitFactor: 0.81, history: [10000, 9966.51], rationale: 'Flat' },
    ],
    recent_trades: [{ provider: 'Gemini', symbol: 'UKOIL', side: 'SELL', volume: 0.2, pnl: -12.6, outcome: 'LIVE', time_utc: 'OPEN NOW' }],
  }
  const snap = arenaSnapshot(feed)
  assert.deepEqual(snap.activeTop2, ['Gemini', 'Claude'])
  assert.equal(snap.rows.length, 4)
  assert.equal(snap.rows[0].rank, 1)
  assert.equal(snap.rows[0].activeCopy, true)
  assert.equal(snap.rows[2].activeCopy, false)
  assert.equal(snap.recentTrades.length, 1)
  assert.throws(() => arenaSnapshot({ ...feed, bots: feed.bots.slice(0, 3) }))
})

test('ingest + telemetry + EA signals enforce auth, idempotency, login lock, privacy, and MQ5 JSON safety', async () => {
  const repo = createMemoryRepo()
  const { env, publicKey } = makeEnv()
  const { send } = makeMockSend(publicKey, {
    accounts: () => ({ data: [{ client_account: '257001111', partner_code: 'mockib', account_type: 'Standard Cent', client_uid: 'cid_1', total_deposits: 150, currency: 'USD' }] }),
  })

  // Unauthenticated ingest rejected
  const badIngest = await handleIngest(new Request(`${BASE}/api/copier/ingest`, { method: 'POST', body: '{}' }), { repo, env, now: NOW })
  assert.equal(badIngest.status, 401)

  const sigPayload = {
    seq_id: 12,
    signal_id: 'Gemini:3120506304:OPEN:1734912100000',
    event: 'OPEN',
    ts_utc: new Date(NOW + 1000).toISOString(),
    provider: 'Gemini',
    provider_magic: 20261120,
    rank_snapshot: ['Gemini', 'Claude'],
    demo_position_id: 3120506304,
    symbol: 'XAUUSDm',
    side: 'SELL',
    demo_volume: 0.04,
    demo_contract_size: 100.0,
    demo_digits: 3,
    demo_equity_usd: 10362.62,
    entry_price: 3599.27,
    stop_loss: 3613.27,
    take_profit: 3571.27,
    close_volume_ratio: null,
    sig_hmac_sha256: 'abc123',
  }

  const ok1 = await handleIngest(
    new Request(`${BASE}/api/copier/ingest`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.INGEST_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify(sigPayload),
    }),
    { repo, env, now: NOW },
  )
  assert.equal(ok1.status, 200)
  assert.equal((await ok1.json()).duplicate, false)

  const okDup = await handleIngest(
    new Request(`${BASE}/api/copier/ingest`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.INGEST_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify(sigPayload),
    }),
    { repo, env, now: NOW },
  )
  assert.equal((await okDup.json()).duplicate, true)
  assert.equal((await confirmFill({ repo, env, now: NOW + 1000 }, sigPayload)).status, 200)

  // Telemetry strips accidental account number / secret fields!
  const telPost = await handleTelemetry(
    new Request(`${BASE}/api/copier/master-telemetry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.INGEST_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        account_label: '800099',
        expected_login: 800099,
        account_type: '800099',
        currency: '800099',
        rankings: [{ provider: '800099' }, { provider: 'Gemini' }],
        copier_mode: 'LIVE',
        equity_usd: 119.26,
        balance_usd: 119.26,
        open_positions_count: 1,
        daily_pnl_pct: 1.25,
        max_daily_loss_pct: 5,
        active_top2: ['800099', 'Gemini', 'Claude'],
        updated_utc: new Date(NOW).toISOString(),
      }),
    }),
    { repo, env, now: NOW },
  )
  assert.equal(telPost.status, 200)
  const telGetText = await (await handleTelemetry(new Request(`${BASE}/api/copier/master-telemetry`), { repo, env, now: NOW })).text()
  assert.ok(!telGetText.includes('800099'), 'Master Live account number must NEVER leak publicly')
  assert.ok(telGetText.includes('Master Live (Real Cent)'))
  assert.deepEqual(JSON.parse(telGetText).telemetry.active_top2, ['Gemini', 'Claude'])

  // Auto-approve member and test signals lock + MQ5 parser compatibility
  const { cookie } = await signInMember(repo, env, send)
  const ver = await handleCopierMember(
    new Request(`${BASE}/api/copier/verify`, {
      method: 'POST',
      headers: { origin: BASE, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ exness_login: '257001111', account_type: 'cent', service_path: 'mt5_vps_ea', consent: true }),
    }),
    { ip: '198.51.100.1' },
    { repo, env, send, now: NOW },
  )
  const vd = await ver.json()
  assert.equal(vd.account.status, 'active')
  assert.ok(vd.license_key.startsWith('aa_live_'))

  // Wrong account login must be 403 Forbidden
  const wrongLogin = await handleSignals(
    new Request(`${BASE}/api/copier/signals?since=0&login=999999999`, { headers: { 'x-license-key': vd.license_key } }),
    { repo, now: NOW },
  )
  assert.equal(wrongLogin.status, 403)

  const poll = () => handleSignals(new Request(BASE + '/api/copier/signals?since=0&login=257001111',
    { headers: { 'x-license-key': vd.license_key } }), { repo, now: NOW })
  assert.equal((await poll()).status, 204)
  const enable = await handleCopierMember(new Request(BASE + '/api/copier/signal-choice', {
    method: 'POST', headers: { origin: BASE, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ account_id: Number(vd.account.id), enable: true, consent: true, version: 'signals-v1', revision: vd.account.signal_revision }),
  }), {}, { repo, env, send, now: NOW })
  assert.equal(enable.status, 200)

  // Correct login gets 200 with clean MQ5-compatible JSON
  const sigRes = await handleSignals(
    new Request(`${BASE}/api/copier/signals?since=0&login=257001111`, { headers: { 'x-license-key': vd.license_key, 'x-ea-version': '1.00' } }),
    { repo, now: NOW + 1000 },
  )
  assert.equal(sigRes.status, 200)
  const rawBody = await sigRes.text()
  assert.doesNotMatch(rawBody, /master_filled|fill_ref|filled_ms|master_ticket/)
  for (const k of ['seq_id', 'event', 'provider', 'rank_snapshot', 'demo_position_id', 'symbol', 'side', 'demo_volume', 'stop_loss', 'take_profit']) {
    mql5FindValue(rawBody, k)
  }

  // Since=12 -> 204 No Content
  const emptyRes = await handleSignals(
    new Request(`${BASE}/api/copier/signals?since=12&login=257001111`, { headers: { 'x-license-key': vd.license_key } }),
    { repo, now: NOW },
  )
  assert.equal(emptyRes.status, 204)

  // Upload mock EA binary to mocked private Netlify Blobs via /api/review (never depends on private/ in public CI)
  const memBlobs = new Map()
  const mockBlobStore = () => ({
    async set(k, v, opts) { memBlobs.set(k, { data: v, metadata: opts?.metadata || {} }) },
    async getWithMetadata(k) { return memBlobs.get(k) || null },
  })
  const eaBytes = Buffer.alloc(4096, 0x42)
  const up = await handleReview(
    new Request(`${BASE}/api/review`, {
      method: 'POST',
      headers: { origin: BASE, authorization: `Bearer ${env.ARENA_REVIEW_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'upload-ea', base64: eaBytes.toString('base64'), version: '1.00' }),
    }),
    { repo, env, send, blobStore: mockBlobStore, now: NOW },
  )
  assert.equal(up.status, 200)
  const upJson = await up.json()
  assert.equal(upJson.size, 4096)

  const dl = await handleCopierMember(
    new Request(`${BASE}/api/copier/download`, { method: 'POST', headers: { origin: BASE, cookie } }),
    {},
    { repo, env, send, blobStore: mockBlobStore, now: NOW },
  )
  assert.equal(dl.status, 200)
  assert.equal(dl.headers.get('x-ea-sha256'), upJson.sha256)
  assert.equal(dl.headers.get('x-ea-source'), 'netlify_blobs')
  assert.equal((await dl.arrayBuffer()).byteLength, 4096)
  const saved = [...memBlobs.values()][0]
  saved.data = Buffer.alloc(4096, 0x43).toString('base64')
  const corrupt = await handleCopierMember(
    new Request(`${BASE}/api/copier/download`, { method: 'POST', headers: { origin: BASE, cookie } }),
    {},
    { repo, env, send, blobStore: mockBlobStore, now: NOW },
  )
  assert.equal(corrupt.status, 503)
  const { getEaBinaryInfo } = await import('../netlify/lib/ea-store.mjs')
  assert.equal((await getEaBinaryInfo({ blobStore: mockBlobStore })).present, false)
})

test('3-layer Auto-Approve: pending deposit -> postback promotes to active; cron recovers offline API', async () => {
  const repo = createMemoryRepo()
  const { env, publicKey } = makeEnv()
  let apiMode = 'ib_only'
  const { send, tgMessages, emails } = makeMockSend(publicKey, {
    accounts: (u) => {
      if (apiMode === 'offline') return 'offline'
      const login = u.searchParams.get('client_account')
      if (login === '257002222') {
        return { data: [{ client_account: '257002222', partner_code: 'mockib', account_type: 'Standard Cent', client_uid: 'cid_222', total_deposits: apiMode === 'funded' ? 120 : 40, currency: 'USD' }] }
      }
      if (login === '257003333') {
        return { data: [{ client_account: '257003333', partner_code: 'mockib', account_type: 'Standard Cent', client_uid: 'cid_333', total_deposits: 100, currency: 'USD' }] }
      }
      return { data: [] }
    },
  })

  // Member 1 submits account with only $40 -> Fallback Queue (pending_deposit)
  const m1 = await signInMember(repo, env, send, 'm1@example.com')
  const r1 = await handleCopierMember(
    new Request(`${BASE}/api/copier/verify`, {
      method: 'POST',
      headers: { origin: BASE, cookie: m1.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ exness_login: '257002222', consent: true }),
    }),
    { ip: '198.51.100.2' },
    { repo, env, send, now: NOW },
  )
  const d1 = await r1.json()
  assert.equal(d1.account.status, 'pending_deposit')
  assert.equal(d1.license_key, null)
  assert.ok(tgMessages.some((m) => m.text.includes('Fallback Queue')))

  // Second member cannot hijack 257002222 (409 conflict)
  const m2 = await signInMember(repo, env, send, 'm2@example.com')
  const conflict = await handleCopierMember(
    new Request(`${BASE}/api/copier/verify`, {
      method: 'POST',
      headers: { origin: BASE, cookie: m2.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ exness_login: '257002222', consent: true }),
    }),
    { ip: '198.51.100.3' },
    { repo, env, send, now: NOW },
  )
  assert.equal(conflict.status, 409)

  // Invalid postback token rejected (403)
  const badPb = await handlePostback(
    new Request(`${BASE}/api/exness/postback?token=wrong&event=deposit&aff_client=cid_222&aff_value=100`),
    { repo, env, send, now: NOW },
  )
  assert.equal(badPb.status, 403)

  // Valid Exness Aggregated Deposit postback ($105) promotes 257002222 immediately!
  const okPb = await handlePostback(
    new Request(`${BASE}/api/exness/postback?token=${env.EXNESS_POSTBACK_TOKEN}&aff_cid=evt_1&event=aggregated_deposit&aff_client=cid_222&aff_value=105`),
    { repo, env, send, now: NOW + 60_000 },
  )
  assert.equal(okPb.status, 200)
  const pbJson = await okPb.json()
  assert.equal(pbJson.reevaluated, 1)
  const updatedAcc = await repo.getCopierAccountByLogin('257002222')
  assert.equal(updatedAcc.status, 'active')
  assert.ok(emails.some((e) => e.to.includes('m1@example.com') && e.subject.includes('อนุมัติ')))

  // Member 1 rotates key -> gets plaintext key once
  const rot = await handleCopierMember(
    new Request(`${BASE}/api/copier/license/rotate`, {
      method: 'POST',
      headers: { origin: BASE, cookie: m1.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ account_id: updatedAcc.id }),
    }),
    {},
    { repo, env, send, now: NOW + 120_000 },
  )
  const rotJson = await rot.json()
  assert.ok(rotJson.license_key.startsWith('aa_live_'))

  // API offline -> enters pending_verification -> cron promotes once API recovers!
  apiMode = 'offline'
  const r2 = await handleCopierMember(
    new Request(`${BASE}/api/copier/verify`, {
      method: 'POST',
      headers: { origin: BASE, cookie: m2.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ exness_login: '257003333', consent: true }),
    }),
    { ip: '198.51.100.3' },
    { repo, env, send, now: NOW },
  )
  assert.equal((await r2.json()).account.status, 'pending_verification')

  apiMode = 'funded'
  const sweep = await runRecheckSweep({ repo, env, send, now: NOW + 10 * 60_000 })
  assert.equal(sweep.checked, 1)
  assert.equal(sweep.approved, 1)
})

test('admin console probe returns field names only, exports exact Thai CSV headers, and handles PDPA erase', async () => {
  const repo = createMemoryRepo()
  const { env, publicKey } = makeEnv()
  const { send } = makeMockSend(publicKey, {
    accounts: () => ({ data: [{ client_account: '257004444', partner_code: 'mockib', account_type: 'Standard Cent', client_uid: 'secret-uid-value', total_deposits: 250 }] }),
    clients: () => ({ data: [{ client_id: 'secret-uid-value', first_deposit_amount: 250 }] }),
  })
  const { cookie } = await signInMember(repo, env, send, 'csv@example.com')

  // Unauthorized blocked
  const unauth = await handleReview(
    new Request(`${BASE}/api/review`, { method: 'POST', headers: { origin: BASE }, body: JSON.stringify({ action: 'probe' }) }),
    { repo, env, send, now: NOW },
  )
  assert.equal(unauth.status, 401)

  // Probe discovers field names WITHOUT leaking values!
  const probe = await handleReview(
    new Request(`${BASE}/api/review`, {
      method: 'POST',
      headers: { origin: BASE, authorization: `Bearer ${env.ARENA_REVIEW_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'probe' }),
    }),
    { repo, env, send, now: NOW },
  )
  const probeText = await probe.text()
  assert.ok(!probeText.includes('257004444'))
  assert.ok(!probeText.includes('secret-uid-value'))
  const pd = JSON.parse(probeText)
  assert.equal(pd.hasDepositField, true)
  assert.equal(pd.hasClientUidField, true)

  // Export members.csv & consent-history.csv match Drive Thai column headers
  const mCsv = await (await handleReview(
    new Request(`${BASE}/api/review`, {
      method: 'POST',
      headers: { origin: BASE, authorization: `Bearer ${env.ARENA_REVIEW_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'export-csv', which: 'members' }),
    }),
    { repo, env, send, now: NOW },
  )).text()
  assert.ok(mCsv.includes('"อีเมล","วิธีสมัคร","ยอมรับเงื่อนไข","รับข่าวสาร","รับการตลาด","เวอร์ชันเงื่อนไข","แก้ไขล่าสุด UTC","วันที่ยอมรับ UTC"'))
  assert.ok(mCsv.includes('csv@example.com'))

  const cCsv = await (await handleReview(
    new Request(`${BASE}/api/review`, {
      method: 'POST',
      headers: { origin: BASE, authorization: `Bearer ${env.ARENA_REVIEW_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'export-csv', which: 'consent' }),
    }),
    { repo, env, send, now: NOW },
  )).text()
  assert.ok(cCsv.includes('"อีเมล","วิธีสมัคร","ยอมรับเงื่อนไข","รับข่าวสาร","รับการตลาด","เวอร์ชันเงื่อนไข","แก้ไขล่าสุด UTC","เหตุการณ์"'))

  // PDPA erase removes member & invalidates session
  const er = await handleCopierMember(
    new Request(`${BASE}/api/copier/erase`, { method: 'POST', headers: { origin: BASE, cookie } }),
    {},
    { repo, env, send, now: NOW },
  )
  assert.equal(er.status, 200)
  const meAfter = await (await handleAuth(new Request(`${BASE}/api/me`, { headers: { cookie } }), {}, { repo, env, send, now: NOW })).json()
  assert.equal(meAfter.authenticated, false)
})

test('language preference helper and no binary leaked in public/', () => {
  assert.equal(preferred(null, ['th-TH'], false), 'th')
  assert.equal(preferred(null, ['en-US'], true), 'th')
  assert.equal(preferred('en', ['th-TH'], true), 'en')
  const indexHtml = readFileSync('public/index.html', 'utf8')
  assert.ok(!indexHtml.includes('Gemini-MT5-Starter'), 'Legacy Gemini starter download must be removed')
  assert.ok(!indexHtml.includes('800099'), 'Master Live account login must stay hidden on public homepage')
})

const fixtureLogin = '800001'
async function portalCase({ amount = 100, currency = 'USD', type = 'cent', partner = 'mockib', url = '', uid = 'fixture', repo = createMemoryRepo() } = {}) {
  const { env, publicKey } = makeEnv({ EXNESS_COPY_STRATEGY_URL: url })
  const report = { client_account: fixtureLogin, account_type: type, partner_code: partner, currency, client_uid: uid, total_deposits: amount }
  const { send, tgMessages, emails } = makeMockSend(publicKey, { accounts: () => ({ data: [report] }) })
  const ctx = { env, repo, send, now: NOW }
  const { cookie } = await signInMember(repo, env, send)
  const request = (path, body, session = cookie) => new Request(BASE + '/api/' + path, {
    method: 'POST', headers: { origin: BASE, cookie: session, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const post = (path, body = {}, session) => handleCopierMember(request(path, body, session), { ip: '192.0.2.111' }, ctx)
  const verifyAccount = (extra = {}) => post('copier/verify', { exness_login: fixtureLogin, consent: true, ...extra })
  const me = async (session = cookie) => (await handleAuth(new Request(BASE + '/api/me', { headers: { cookie: session } }), {}, ctx)).json()
  const review = payload => {
    const req = request('review', payload)
    req.headers.set('authorization', 'Bearer ' + env.ARENA_REVIEW_KEY)
    return handleReview(req, ctx)
  }
  const read = (key, since = 0, login = fixtureLogin) => handleSignals(
    new Request(BASE + '/api/copier/signals?since=' + since + '&login=' + login, { headers: { 'x-license-key': key } }), ctx)
  return { ctx, report, verifyAccount, post, me, review, read, tgMessages, emails }
}

test('Cent threshold, IB and report evidence are enforced on the server', async () => {
  for (const [params, status] of [
    [{ amount: 99.99 }, 'pending_deposit'], [{ amount: 99.999 }, 'pending_deposit'],
    [{ amount: 100 }, 'active'], [{ amount: 100.01 }, 'active'],
    [{ amount: 9999, currency: 'USC' }, 'pending_deposit'], [{ amount: 10000, currency: 'USC', type: null }, 'active'],
    [{ amount: 10000, currency: 'USC', type: 'Standard' }, 'pending_verification'],
    [{ partner: 'other' }, 'pending_ib'], [{ amount: null }, 'pending_deposit'],
    [{ type: null }, 'pending_verification'], [{ type: 'standard' }, 'pending_verification'],
    [{ currency: 'EUR' }, 'pending_deposit'],
  ]) {
    const { verifyAccount, post, me } = await portalCase(params)
    const d = await (await verifyAccount({ account_type: 'cent' })).json()
    assert.equal(d.account.status, status)
    assert.equal(Boolean(d.license_key), status === 'active')
    assert.equal(Object.hasOwn((await me()).accounts[0], 'api_deposit_usd'), false)
    if (status !== 'active') {
      assert.equal((await post('copier/download')).status, 403)
      assert.equal((await post('copier/license/rotate', { account_id: d.account.id })).status, 403)
    }
  }
  const { verifyAccount } = await portalCase()
  assert.equal((await verifyAccount({ account_type: 'standard' })).status, 422)
  assert.equal((await verifyAccount({ service_path: 'unknown' })).status, 422)
})

test('Exness strategy is approval-only and never grants an EA key, download or VPS support', async () => {
  for (const url of ['', 'https://exness.com.example.invalid/strategy', 'http://exness.com/strategy']) {
    const { verifyAccount, post } = await portalCase({ url })
    assert.equal((await verifyAccount({ service_path: 'exness_copy' })).status, 422)
    assert.equal((await post('register', { eligible: true, service_path: 'exness_copy' })).status, 409)
  }
  const url = 'https://social-trading.exness.com/strategy/mock'
  const { verifyAccount, me, post, ctx } = await portalCase({ url })
  assert.equal((await me()).config.copyEnrollmentOpen, false)
  assert.equal((await verifyAccount({ service_path: 'exness_copy' })).status, 422)
  assert.equal((await post('register', { eligible: true, service_path: 'exness_copy' })).status, 409)
  ctx.env.EXNESS_COPY_ENROLLMENT_OPEN = 'true' // Simulate a provider accepting new enrollments.
  assert.ok(!(await me('')).config.copyStrategyUrl)
  assert.ok(!(await me()).config.copyStrategyUrl)
  const { account, license_key } = await (await verifyAccount({ service_path: 'exness_copy' })).json()
  assert.equal(account.approved, true)
  assert.equal(account.ea_allowed, false)
  assert.equal(license_key, null)
  assert.equal((await me()).config.copyStrategyUrl, url)
  for (const path of ['download', 'license/rotate', 'vps-setup']) {
    assert.equal((await post('copier/' + path, { account_id: account.id, action: 'request', consent: true })).status, 403)
  }
  assert.equal((await verifyAccount()).status, 409)
  ctx.env.EXNESS_COPY_ENROLLMENT_OPEN = 'false'
  assert.equal((await me()).config.copyStrategyUrl, url)
  assert.equal((await me()).config.copyEnrollmentOpen, false)
  ctx.env.EXNESS_COPY_STRATEGY_URL = ''
  assert.equal((await me()).config.copyStrategyUrl, null)
})

test('VPS help requires consent, is idempotent, and does not set connection status', async () => {
  const { ctx, verifyAccount, post, review, me, tgMessages, read } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  const payload = { account_id: account.id, action: 'request', consent: true }
  const other = await signInMember(ctx.repo, ctx.env, ctx.send, 'other@example.com')
  assert.equal((await post('copier/vps-setup', payload, other.cookie)).status, 404)
  assert.equal((await post('copier/vps-setup', { ...payload, consent: false })).status, 400)
  const count = tgMessages.length
  for (let i = 0; i < 2; i++) assert.equal((await post('copier/vps-setup', payload)).status, 200)
  assert.equal(tgMessages.length, count + 1)
  assert.equal(tgMessages.at(-1).text.includes(fixtureLogin), false)
  assert.equal((await me()).accounts[0].vps_setup, 'requested')
  const act = action => review({ account_id: account.id, checked: true, action })
  assert.equal((await act('vps-complete')).status, 409)
  assert.equal((await act('vps-assist')).status, 200)
  assert.equal((await act('vps-complete')).status, 200)
  assert.equal((await me()).accounts[0].ea_connected, false)
  assert.equal((await read(license_key)).status, 204)
  assert.equal((await me()).accounts[0].ea_connected, true)
  ctx.now += 121000
  assert.equal((await me()).accounts[0].ea_connected, false)
  assert.equal((await act('suspend')).status, 200)
  assert.equal((await read(license_key)).status, 403)
  assert.equal((await post('copier/download')).status, 403)
  assert.equal((await post('copier/vps-setup', payload)).status, 403)
})

test('Trade stream skips expired and pre-license opens, preserves management events and honors the cursor', async () => {
  const { ctx, verifyAccount, read, post } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  await readyForSignals(ctx, read, post, account, license_key)
  async function event(seq, kind, offset) {
    const signal = { ...mockEntry, seq_id: seq, signal_id: 'fixture-' + seq, demo_position_id: seq === 1 ? 456 : 123, event: kind, ts_utc: new Date(NOW + offset).toISOString(), symbol: 'MOCK' }
    const result = await handleIngest(new Request(BASE + '/api/copier/ingest', {
      method: 'POST', headers: { authorization: 'Bearer ' + ctx.env.INGEST_SECRET, 'content-type': 'application/json' },
      body: JSON.stringify(signal),
    }), ctx)
    assert.equal(result.status, 200)
  }
  await event(1, 'OPEN', -1000)
  await event(2, 'OPEN', 1)
  ctx.now += 1000
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(2))).status, 200)
  const events = async since => (await (await read(license_key, since)).json()).signals.map(s => s.event)
  assert.deepEqual(await events(0), ['OPEN'])
  await event(3, 'MODIFY', 1)
  await event(4, 'REDUCE', 2)
  await event(5, 'CLOSE', 3)
  assert.deepEqual(await events(2), ['MODIFY', 'REDUCE', 'CLOSE'])
  ctx.now += 60000
  assert.deepEqual(await events(0), ['MODIFY', 'CLOSE'])
  assert.deepEqual(await events(4), ['CLOSE'])
  assert.equal((await read(license_key, 5)).status, 204)
  const rotated = await post('copier/license/rotate', { account_id: account.id })
  assert.equal(rotated.status, 200)
  assert.equal((await read(license_key)).status, 401)
})

test('Click alone, another client and stale approval jobs cannot promote a pending account', async () => {
  const { ctx, verifyAccount, post, me, review } = await portalCase({ amount: 20 })
  const reg = await post('register', { eligible: true })
  const click = new URL(reg.headers.get('location')).searchParams.get('clickid')
  const { account } = await (await verifyAccount()).json()
  const repo = ctx.repo
  const stale = await repo.getCopierAccountById(account.id)
  const event = await handlePostback(new Request(BASE + '/api/exness/postback?event=aggregated_deposit&aff_client=other&aff_value=150&clickid=' + click, {
    headers: { 'x-postback-token': ctx.env.EXNESS_POSTBACK_TOKEN },
  }), ctx)
  assert.equal(event.status, 200)
  assert.equal((await me()).accounts[0].status, 'pending_deposit')
  assert.equal((await review({ action: 'approve', checked: true, account_id: account.id })).status, 400)
  assert.equal((await review({ action: 'decline', checked: true, account_id: account.id })).status, 200)
  assert.equal(await repo.updateCopierAccount(account.id, { status: 'active' }, stale), null)
  assert.equal((await me()).accounts[0].status, 'declined')
})

test('OTP and magic link have one atomic redemption between both paths', async () => {
  const { env, publicKey } = makeEnv()
  const { send } = makeMockSend(publicKey)
  const ctx = { repo: createMemoryRepo(), env, send, now: NOW }
  const email = 'mock@example.com'
  const make = (path, data) => handleAuth(new Request(BASE + '/api/auth/' + path, {
    method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(data),
  }), {}, ctx)
  const info = await (await make('request', { email, terms_accepted: true })).json()
  const magic = () => handleAuth(new Request(info.test_magic_url), {}, ctx)
  const results = await Promise.all([magic(), make('verify', { email, code: info.test_otp }), magic()])
  assert.equal(results.filter(r => r.headers.has('set-cookie')).length, 1)
  assert.ok(!(await magic()).headers.has('set-cookie'))
})

test('Telemetry needs a valid source time and a fresh heartbeat, independent of signal delivery', async () => {
  const { ctx, verifyAccount } = await portalCase()
  const url = BASE + '/api/copier/master-telemetry'
  const push = updated_utc => handleTelemetry(new Request(url, {
    method: 'POST', headers: { authorization: 'Bearer ' + ctx.env.INGEST_SECRET },
    body: JSON.stringify({ updated_utc, equity_usd: 100 }),
  }), ctx)
  const get = async () => (await handleTelemetry(new Request(url), ctx)).json()
  for (const stamp of [undefined, 'invalid', new Date(NOW + 61_000).toISOString()]) {
    assert.equal((await push(stamp)).status, 400)
  }
  assert.equal((await get()).online, false)
  assert.equal((await push(new Date(NOW).toISOString())).status, 200)
  assert.equal((await get()).online, true)
  assert.equal((await get()).stats.total_signals, 0)
  const { account } = await (await verifyAccount()).json()
  assert.equal((await get()).stats.active_members, 1)
  await ctx.repo.updateCopierAccount(account.id, { expires_at: new Date(NOW + 60_000).toISOString() })
  ctx.now += 180_000
  assert.equal((await get()).online, false)
  assert.equal((await get()).stats.active_members, 0)
  assert.equal((await get()).history.length, 1)
})

test('Only an exact reported client can qualify a postback and retries are idempotent', async () => {
  const { ctx, verifyAccount, report, me } = await portalCase({ amount: 0 })
  report.aff_client = 'confirmed-client'
  await verifyAccount()
  const post = (id, uid, value) => handlePostback(new Request(BASE + '/api/exness/postback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-postback-token': ctx.env.EXNESS_POSTBACK_TOKEN },
    body: JSON.stringify({ event: 'aggregated_deposit', aff_client: uid, aff_cid: id, aff_value: value }),
  }), ctx)
  assert.equal((await post('invalid', '{aff_client}', 100)).status, 400)
  assert.equal((await post('badvalue', 'confirmed-client', '1e3')).status, 400)
  assert.equal((await post('other', report.client_uid, 101)).status, 200)
  assert.equal((await post('low', 'confirmed-client', 99.999)).status, 200)
  assert.equal((await me()).accounts[0].status, 'pending_deposit')
  assert.equal((await (await post('low', 'confirmed-client', 99.999)).json()).duplicate, true)
  assert.equal((await post('exact', 'confirmed-client', 100)).status, 200)
  assert.equal((await me()).accounts[0].status, 'active')
})

test('One client-wide deposit cannot unlock two MT5 numbers, direct account proof can', async () => {
  const { ctx, verifyAccount, post, report } = await portalCase({ amount: 0 })
  await ctx.repo.insertPostbackEvent({
    event_id: 'pool', aff_client: 'fixture', click_id: null, event_type: 'aggregated_deposit',
    amount_usd: 100, currency: 'USD', raw_json: {},
  }, new Date(NOW).toISOString())
  assert.equal((await (await verifyAccount()).json()).account.approved, true)
  report.client_account = '800002'
  const second = await (await verifyAccount({ exness_login: report.client_account })).json()
  assert.equal(second.account.last_verify_error, 'account_deposit_unverified')
  assert.equal(second.account.approved, false)
  assert.equal(second.license_key, null)
  report.total_deposits = 100
  const outcome = await (await post('copier/recheck', { account_id: second.account.id })).json()
  assert.equal(outcome.account.approved, true)
  assert.equal((await ctx.repo.getPublicStats(NOW)).active_members, 1)
})

test('The recheck queue recovers a submission interrupted after creation', async () => {
  const { ctx, me } = await portalCase()
  const { member } = await me()
  const { row } = await ctx.repo.createOrGetCopierAccount({
    memberId: member.id, exnessLogin: fixtureLogin, accountType: 'cent', clickId: null,
    servicePath: 'mt5_vps_ea', nowIso: new Date(NOW).toISOString(),
  })
  assert.ok(row.next_check_at)
  assert.equal((await runRecheckSweep(ctx)).checked, 0)
  const result = await runRecheckSweep({ ...ctx, now: NOW + 15 * 60_000 })
  assert.equal(result.approved, 1)
  const { accounts } = await me()
  assert.equal(accounts[0].ea_allowed, true)
  assert.equal(accounts[0].has_license_key, false)
})

test('VPS interest is member-only, requires consent and never grants a license or reveals other requests', async () => {
  const { ctx, post, me, review, tgMessages } = await portalCase()
  const path = 'copier/vps-waitlist'
  const consent = { action: 'join', consent: true }
  const other = await signInMember(ctx.repo, ctx.env, ctx.send, 'other@example.invalid')
  assert.equal((await post(path, consent, '')).status, 401)
  assert.equal((await post(path, { action: 'join' })).status, 400)
  const count = tgMessages.length
  const duplicate = await Promise.all([post(path, consent), post(path, consent)])
  const [a, b] = await Promise.all(duplicate.map(r => r.json()))
  assert.equal(a.vpsRequest.state, 'waiting')
  assert.equal(a.vpsRequest.id, b.vpsRequest.id)
  assert.equal(tgMessages.length, count + 1)
  assert.equal(tgMessages.at(-1).text.includes('@'), false)
  assert.equal((await me(other.cookie)).vpsRequest, null)
  assert.equal((await me()).accounts.length, 0)
  assert.equal((await post('copier/download')).status, 403)
  const withdrawal = { action: 'withdraw', request_id: a.vpsRequest.id }
  assert.equal((await post(path, withdrawal, other.cookie)).status, 409)
  assert.equal((await post(path, withdrawal)).status, 200)
  assert.equal((await me()).vpsRequest, null)
  const fresh = await (await post(path, consent)).json()
  assert.notEqual(fresh.vpsRequest.id, a.vpsRequest.id)
  assert.equal((await post(path, withdrawal)).status, 409)
  const csv = await (await review({ action: 'export-csv', which: 'consent' })).text()
  assert.ok(csv.includes('vps_contact_requested') && csv.includes('vps_contact_withdrawn'))
  assert.equal((await post('copier/erase')).status, 200)
  const result = await (await review({ action: 'vps-list', state: 'waiting' })).json()
  assert.equal(result.items.length, 0)
})

test('VPS batches require owner access and cannot partially change a stale selection', async () => {
  const { ctx, post, me, review } = await portalCase()
  const other = await signInMember(ctx.repo, ctx.env, ctx.send, 'next@example.invalid')
  const join = async session => Number((await (await post('copier/vps-waitlist', { action: 'join', consent: true }, session)).json()).vpsRequest.id)
  const a = await join()
  const b = await join(other.cookie)
  const action = { action: 'vps-batch', request_ids: [a,b], batch_no: 32, to: 'scheduled', checked: true }
  const unauth = new Request(BASE+'/api/review', { method:'POST', headers:{ origin:BASE }, body:JSON.stringify(action) })
  assert.equal((await handleReview(unauth, ctx)).status, 401)
  for (const bad of [{ batch_no: -1 }, { checked: false }, { request_ids: [] }, { request_ids: [a,a] }, { to: 'unknown' }]) {
    assert.equal((await review({ ...action, ...bad })).status, 400)
  }
  assert.equal((await review({ ...action, to: 'completed' })).status, 409)
  assert.equal((await review(action)).status, 200)
  assert.equal((await me()).vpsRequest.batch_no, 32)
  assert.equal((await me(other.cookie)).vpsRequest.state, 'scheduled')
  const listed = await (await review({ action: 'vps-list', state: 'scheduled', batch_no: 32 })).json()
  assert.equal(listed.items.length, 2)
  assert.equal((await review({ ...action, to:'waiting', batch_no: 99 })).status, 409)
  assert.equal((await review({ ...action, to:'waiting' })).status, 200)
  assert.equal((await me()).vpsRequest.batch_no, null)
  await review(action)
  const cancel = await post('copier/vps-waitlist', { action:'withdraw', request_id: b }, other.cookie)
  assert.equal(cancel.status, 200)
  assert.equal((await review({ ...action, to: 'completed' })).status, 409)
  assert.equal((await me()).vpsRequest.state, 'scheduled')
  assert.equal((await review({ ...action, to: 'completed', request_ids:[a] })).status, 200)
  assert.equal((await me()).vpsRequest.state, 'completed')
  assert.equal((await me()).accounts.length, 0)
  assert.equal((await me(other.cookie)).vpsRequest, null)
})

const mockEntry = {
  provider: 'Gemini', symbol: 'MOCK', demo_position_id: 123, side: 'BUY', demo_contract_size: 100,
  demo_volume: 0.01, demo_equity_usd: 10000, entry_price: 100, stop_loss: 99, take_profit: 102,
}
function confirmFill(ctx, event, changes = {}, key = ctx.env.INGEST_SECRET) {
  const body = JSON.stringify({
    seq_id: event.seq_id, signal_id: event.signal_id, provider: event.provider, side: event.side,
    symbol: event.symbol, demo_position_id: event.demo_position_id, ts_ms: Date.parse(event.ts_utc),
    entry_price: event.entry_price, stop_loss: event.stop_loss, take_profit: event.take_profit,
    demo_volume: event.demo_volume, demo_contract_size: event.demo_contract_size, demo_equity_usd: event.demo_equity_usd,
    filled_ms: Date.parse(event.ts_utc), fill_ref: sha256Hex('fixture-' + event.seq_id),
    status: 'FILLED', mode: 'LIVE', ...changes,
  })
  return handleMasterFill(new Request(BASE + '/api/copier/master-fill', {
    method: 'POST', body, headers: { 'x-master-fill-signature': hmacHex(key, 'arena-master-fill-v1\n' + body) },
  }), ctx)
}
const consent = (account, enable = true) => ({
  account_id: Number(account.id), enable, consent: enable, version: 'signals-v1', revision: account.signal_revision,
})
const snapshot = (time, overrides = {}) => ({
  updated_utc: new Date(time).toISOString(), copier_mode: 'LIVE', active_top2: ['Gemini','Claude'],
  daily_pnl_pct: 0, max_daily_loss_pct: 5, entry_guard_ready: true, ...overrides,
})
async function readyForSignals(ctx, read, post, account, key) {
  assert.equal((await read(key)).status, 204)
  await ctx.repo.saveTelemetry(snapshot(ctx.now), new Date(ctx.now).toISOString())
  const res = await post('copier/signal-choice', consent(account))
  assert.equal(res.status, 200)
  return (await res.json()).account
}

test('Signal choice belongs to a connected member, starts off and cannot be replayed after pause or key change', async () => {
  const { ctx, verifyAccount, read, post, me } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  const path = 'copier/signal-choice'
  const request = consent(account)
  assert.equal(account.signal_enabled, false)
  assert.equal((await post(path, request, '')).status, 401)
  assert.equal((await post(path, { ...request, account_id: 9999 })).status, 404)
  assert.equal((await post(path, { ...request, consent: false })).status, 400)
  assert.equal((await post(path, request)).status, 409)
  const current = await readyForSignals(ctx, read, post, account, license_key)
  assert.equal(current.signal_enabled, true)
  assert.equal((await me()).accounts[0].signal_enabled, true)
  const put = (seq, patch) => ctx.repo.insertSignal({ ...mockEntry, seq_id: seq, signal_id: 'signal-' + seq, demo_position_id: 100 + seq,
    event: 'OPEN', ts_utc: new Date(NOW + seq).toISOString(), ...patch }, new Date(ctx.now).toISOString())
  ctx.now += 500
  await put(1, { ts_utc: new Date(NOW).toISOString() })
  await put(2, { provider: 'Grok' })
  await put(3, { stop_loss: 0 })
  await put(4, { side: 'SELL' })
  await put(5, {})
  await put(6, { event: 'CLOSE' })
  for (let i = 1; i <= 5; i++) assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(i))).status, 200)
  const received = async () => (await (await read(license_key)).json()).signals.map(ev => ev.seq_id)
  assert.deepEqual(await received(), [5,6])
  ctx.now += 500
  const paused = await (await post(path, consent(current, false))).json()
  assert.equal(paused.account.signal_enabled, false)
  assert.deepEqual(await received(), [6])
  assert.equal((await post(path, request)).status, 409)
  assert.equal((await post(path, consent(paused.account))).status, 200)
  assert.deepEqual(await received(), [6])
  const rotated = await post('copier/license/rotate', { account_id: account.id })
  assert.equal((await rotated.json()).account.signal_enabled, false)
  assert.equal((await read(license_key)).status, 401)
})

test('Stale, future, simulated or loss-limited master blocks opens without losing management events', async () => {
  const { ctx, verifyAccount, read, post } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  await readyForSignals(ctx, read, post, account, license_key)
  const event = (seq, kind) => ctx.repo.insertSignal({ ...mockEntry, seq_id: seq, signal_id: 'check-' + seq, demo_position_id: seq === 1 ? 321 : 123,
    event: kind, ts_utc: new Date(NOW + 55000).toISOString() }, new Date(ctx.now).toISOString())
  await event(1,'OPEN')
  await event(2,'REDUCE')
  await event(3,'CLOSE')
  ctx.now = NOW + 55000
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(1))).status, 200)
  for (const [offset, patch] of [[0,{}],[2,{copier_mode:'DRY_RUN'}],[3,{daily_pnl_pct:-5}],[4,{active_top2:[]}],[5,{}]]) {
    ctx.now = NOW + 61000
    const when = offset ? ctx.now + offset - 4 : NOW
    await ctx.repo.saveTelemetry(snapshot(when, patch), new Date(when).toISOString())
    const d = await (await read(license_key)).json()
    assert.deepEqual(d.signals.map(s => s.event), offset === 0 ? ['REDUCE','CLOSE'] : ['CLOSE'])
  }
})


test('Magic link honors the requested UI language on another device without changing consents', async () => {
  const { env, publicKey } = makeEnv()
  const { send } = makeMockSend(publicKey)
  const ctx = { env, send, now: NOW, repo: createMemoryRepo() }
  const request = new Request(BASE + '/api/auth/request', {
    method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'locale@example.invalid', terms_accepted: true, lang: 'ko-KR' }),
  })
  const info = await (await handleAuth(request, { ip: '192.0.2.180' }, ctx)).json()
  assert.equal(new URL(info.test_magic_url).searchParams.get('lang'), 'ko')
  const response = await handleAuth(new Request(info.test_magic_url), {}, ctx)
  assert.equal(response.headers.get('location'), '/?lang=ko#portal')
  assert.ok(/HttpOnly/i.test(response.headers.get('set-cookie')))
  const replay = await handleAuth(new Request(info.test_magic_url), {}, ctx)
  assert.equal(replay.headers.get('location'), '/?auth=expired&lang=ko#portal')
  assert.ok(!replay.headers.has('set-cookie'))
})

test('Incomplete telemetry does not grant live entry from display defaults', async () => {
  const { ctx, verifyAccount, read, post } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  assert.equal((await read(license_key)).status, 204)
  const res = await handleTelemetry(new Request(BASE + '/api/copier/master-telemetry', {
    method: 'POST', headers: { authorization: 'Bearer ' + ctx.env.INGEST_SECRET, 'content-type': 'application/json' },
    body: JSON.stringify({ updated_utc: new Date(NOW).toISOString(), active_top2: ['Gemini','Claude'], copier_mode:'LIVE', entry_guard_ready:true }),
  }), ctx)
  assert.equal(res.status, 200)
  assert.equal((await post('copier/signal-choice', consent(account))).status, 409)
})

test('50 invalid entries cannot hide a later exit, and suspending clears permission', async () => {
  const { ctx, verifyAccount, read, post, review, me } = await portalCase()
  const { account, license_key } = await (await verifyAccount()).json()
  await readyForSignals(ctx, read, post, account, license_key)
  ctx.now += 1000
  for (let i = 1; i <= 51; i++) await ctx.repo.insertSignal({
    ...mockEntry, seq_id:i, event: i === 51 ? 'CLOSE' : 'OPEN', signal_id:'cursor-'+i,
    stop_loss:null, ts_utc:new Date(ctx.now).toISOString(),
  }, new Date(ctx.now).toISOString())
  // Keep 50 receipt-backed but unprotected entries visible to the page filter.
  for (let i = 1; i <= 50; i++) assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(i))).status, 200)
  const packet = await (await read(license_key)).json()
  assert.deepEqual(packet.signals.map(x => x.seq_id), [51])
  assert.equal((await review({ action:'suspend', account_id:account.id })).status, 400)
  assert.equal((await review({ action:'suspend', account_id:account.id, checked:true })).status, 200)
  assert.equal((await me()).accounts[0].signal_enabled, false)
  assert.equal((await read(license_key)).status, 403)
})

async function relayFixture() {
  const {ctx, verifyAccount, read, post} = await portalCase()
  const {account, license_key} = await (await verifyAccount()).json()
  const enabled = await readyForSignals(ctx, read, post, account, license_key)
  ctx.now += 1000
  const ingest = (seq, patch = {}) => handleIngest(new Request(BASE + '/api/copier/ingest', {
    method: 'POST', headers: { authorization: 'Bearer ' + ctx.env.INGEST_SECRET, 'content-type': 'application/json' },
    body: JSON.stringify({ ...mockEntry, seq_id: seq, signal_id: 'dispatch-' + seq,
      event: 'OPEN', ts_utc: new Date(NOW + seq).toISOString(), ...patch }),
  }),ctx)
  const send = async (seq, patch = {}) => {
    const response = await ingest(seq, patch)
    const e = await ctx.repo.signalBySeq(seq)
    if (response.ok && e.event === 'OPEN') {
      const result = await confirmFill(ctx, e)
      assert.equal(result.status, ctx.now - Date.parse(e.ts_utc) > 15000 ? 410 : 200)
    }
    return response
  }
  const poll = async (cursor = 0) => {
    const response = await read(license_key, cursor)
    if (response.status === 204) return []
    assert.equal(response.status,200)
    return (await response.json()).signals.map(s => s.seq_id)
  }
  return {ctx, enabled, post, send, poll, ingest}
}

test('Exact producer retries succeed but conflicting IDs do not acknowledge unsaved events', async () => {
  const {send, poll} = await relayFixture()
  assert.equal((await (await send(8)).json()).duplicate,false)
  assert.equal((await (await send(8)).json()).duplicate,true)
  assert.equal((await send(8, {event:'CLOSE'})).status,409)
  assert.equal((await send(9, {signal_id:'dispatch-8'})).status,409)
  assert.deepEqual(await poll(),[8])
})

test('Overlapping terminals, repeated OPEN for one position and a lost response cannot repeat entry or reduction', async () => {
  const {send, poll} = await relayFixture()
  await send(8)
  await send(9)
  const many = () => Promise.all(Array.from({length:12}, () => poll()))
  assert.deepEqual((await many()).flat(),[8])
  assert.deepEqual(await poll(),[])
  await send(10, {event:'REDUCE', close_volume_ratio:0.5})
  assert.deepEqual((await many()).flat(),[10])
  await send(11, {event:'REDUCE', close_volume_ratio:0.25})
  assert.deepEqual(await poll(10),[11])
  await send(12, {event:'CLOSE'})
  assert.deepEqual(await poll(),[12])
  assert.deepEqual(await poll(11),[12])
})

test('A position already closed or reduced, even on the next page, never starts a new copy', async () => {
  const {send, poll} = await relayFixture()
  await send(8)
  await send(9, {demo_position_id:124})
  for (let i=10; i<58; i++) await send(i, {demo_position_id:200+i,stop_loss:null})
  await send(58, {event:'CLOSE'})
  await send(59, {event:'REDUCE',demo_position_id:124,close_volume_ratio:0.5})
  await send(60, {demo_position_id:125})
  assert.deepEqual(await poll(),[58,59,60])
  assert.deepEqual(await poll(),[58])
})

test('An expired OPEN cannot become fresh by changing the signal ID or restarting since=0', async () => {
  const {send, poll, ctx} = await relayFixture()
  ctx.now = NOW + 20000
  await send(8)
  await send(9, {ts_utc:new Date(ctx.now).toISOString()})
  await send(10, {demo_position_id:900,ts_utc:new Date(ctx.now-15001).toISOString()})
  await send(11, {demo_position_id:901,ts_utc:new Date(ctx.now-14999).toISOString()})
  assert.deepEqual(await poll(),[11])
  assert.deepEqual(await poll(),[])
})

test('A simultaneous pause takes effect before the OPEN claim and does not prevent exit management', async () => {
  const {send,poll,ctx,post,enabled} = await relayFixture()
  await send(8)
  await send(9,{event:'CLOSE',demo_position_id:456})
  const reserve = ctx.repo.reserveDeliveries
  ctx.repo.reserveDeliveries = async (...args) => {
    ctx.repo.reserveDeliveries = reserve
    assert.equal((await post('copier/signal-choice',consent(enabled,false))).status,200)
    return reserve(...args)
  }
  assert.deepEqual(await poll(),[9])
  assert.deepEqual(await poll(),[9])
})

test('Only a matched, signed LIVE fill can release an OPEN. Hub flags, skipped orders and their closes cannot', async () => {
  const {ctx, ingest, poll} = await relayFixture()
  const pending = {...mockEntry, event:'OPEN', signal_id:'dispatch-9', seq_id:9, ts_utc:new Date(NOW + 9).toISOString()}
  assert.equal((await confirmFill(ctx, pending)).status, 425)
  await ingest(9, {status:'FILLED', master_filled:true, fill_ref:'f'.repeat(64)})
  const signal = await ctx.repo.signalBySeq(9)
  assert.equal((await confirmFill(ctx, signal, {}, 'wrong')).status, 401)
  for (const status of ['SKIPPED', 'PARTIAL', 'PLACED', 'FAILED', 'PENDING', 'IGNORED', 'filled', '']) {
    assert.equal((await confirmFill(ctx, signal, {status})).status, 400)
  }
  for (const patch of [{mode:'DRY_RUN'}, {filled_ms:NOW}, {filled_ms:ctx.now+1}, {fill_ref:''}, {extra:'reject'}]) {
    assert.equal((await confirmFill(ctx, signal, patch)).status, 400)
  }
  for (const patch of [{signal_id:'wrong'}, {demo_position_id:543}, {side:'SELL'}, {symbol:'OTHER'},
    {provider:'Claude'}, {entry_price:111}, {ts_ms:NOW+1}, {demo_volume:1}, {stop_loss:97}]) {
    assert.equal((await confirmFill(ctx, signal, patch)).status, 409)
  }
  await ingest(10, {event:'MODIFY'})
  await ingest(11, {event:'CLOSE'})
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(10))).status, 409)
  assert.deepEqual(await poll(), [])
  await ingest(13, {demo_position_id:991})
  const entry = await ctx.repo.signalBySeq(13)
  assert.deepEqual(await poll(), [])
  const attempts = await Promise.all(Array.from({length:10}, () => confirmFill(ctx, entry)))
  const receipts = await Promise.all(attempts.map(r => r.json()))
  assert.equal(receipts.filter(r => r.ok && !r.duplicate).length, 1)
  assert.equal(receipts.filter(r => r.duplicate).length, 9)
  assert.equal((await confirmFill(ctx, entry, {fill_ref:'e'.repeat(64)})).status, 409)
  await ingest(14, {demo_position_id:992})
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(14), {fill_ref:sha256Hex('fixture-13')})).status, 409)
  assert.deepEqual((await Promise.all(Array.from({length:20}, () => poll()))).flat(), [13])
  assert.deepEqual(await poll(), [])
})

test('Late confirmation cannot revive stale or closed opens. Existing exits are still available', async () => {
  const {ctx, ingest, poll} = await relayFixture()
  await ingest(1)
  await ingest(2, {event:'CLOSE'})
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(1))).status, 200)
  assert.deepEqual(await poll(), [2])
  await ingest(3, {demo_position_id:990})
  ctx.now += 16000
  assert.equal((await confirmFill(ctx, await ctx.repo.signalBySeq(3))).status, 410)
  await ingest(4, {event:'CLOSE',demo_position_id:432})
  assert.deepEqual(await poll(), [2,4])
})

for (const channel of ['code', 'link']) {
  test(`Member sign-in by ${channel} requires email proof, never registers, and preserves opt-ins`, async () => {
    const repo = createMemoryRepo()
    const { env, publicKey } = makeEnv()
    const { send } = makeMockSend(publicKey)
    const ctx = { ip: '198.51.100.5' }
    const deps = { repo, env, send, now: NOW }
    const email = 'returning@example.invalid'
    const post = (path, data) => handleAuth(new Request(BASE + '/api/auth/' + path, {
      method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ email, ...data }),
    }), ctx, deps)
    const request = (intent) => post('request', { intent, terms_accepted: true,
      newsletter_opt_in: intent === 'join', marketing_opt_in: intent !== 'join', lang: 'th' })
    const redeem = proof => channel === 'code'
      ? post('verify', { code: proof.test_otp, intent: 'join' })
      : handleAuth(new Request(proof.test_magic_url), ctx, deps)
    assert.equal((await post('request', { intent: 'sign_in' })).status, 400)
    assert.equal((await request('unsupported')).status, 400)
    const unknown = await (await request('sign_in')).json()
    assert.equal(unknown.sent, true)
    assert.equal(repo._debug.members.length, 0)
    const result = await redeem(unknown)
    if (channel === 'code') {
      assert.equal(result.status, 409)
      assert.equal((await result.json()).error, 'member_missing')
    } else {
      assert.equal(result.status, 303)
      assert.equal(result.headers.get('location'), '/?auth=member_missing&lang=th#portal')
    }
    assert.equal(result.headers.has('set-cookie'), false)
    assert.equal(repo._debug.members.length, 0)
    assert.equal(repo._debug.consentEvents.length, 0)
    const registration = await (await request('join')).json()
    assert.ok((await redeem(registration)).headers.has('set-cookie'))
    const id = repo._debug.members[0].id
    const existing = await (await request('sign_in')).json()
    assert.equal(existing.sent, unknown.sent)
    assert.deepEqual(Object.keys(existing), Object.keys(unknown))
    const [one, two] = await Promise.all([redeem(existing), redeem(existing)])
    assert.equal([one, two].filter(r => r.headers.has('set-cookie')).length, 1)
    assert.equal(repo._debug.members.length, 1)
    assert.equal(repo._debug.members[0].id, id)
    for (const row of [repo._debug.members[0], repo._debug.consentEvents.at(-1)]) {
      assert.equal(row.newsletter_opt_in, true)
      assert.equal(row.marketing_opt_in, false)
    }
    assert.equal(repo._debug.consentEvents.length, 2)
    const pending = await (await request('sign_in')).json()
    await repo.deleteMember(id)
    assert.equal((await redeem(pending)).headers.has('set-cookie'), false)
    assert.equal(repo._debug.members.length, 0)
  })
}
