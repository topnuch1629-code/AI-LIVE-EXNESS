import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { arenaSnapshot } from '../public/js/core.mjs'
import { preferred } from '../public/js/language.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'
import { handleAuth } from '../netlify/functions/auth.mjs'
import { handleIngest } from '../netlify/functions/copier-ingest.mjs'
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
    accounts: () => ({ data: [{ client_account: '257001111', partner_code: 'mockib', client_uid: 'cid_1', total_deposits: 150, currency: 'USD' }] }),
  })

  // Unauthenticated ingest rejected
  const badIngest = await handleIngest(new Request(`${BASE}/api/copier/ingest`, { method: 'POST', body: '{}' }), { repo, env, now: NOW })
  assert.equal(badIngest.status, 401)

  const sigPayload = {
    seq_id: 12,
    signal_id: 'Gemini:3120506304:OPEN:1734912100000',
    event: 'OPEN',
    ts_utc: '2026-12-23T02:20:00.123Z',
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

  // Telemetry strips accidental account number / secret fields!
  const telPost = await handleTelemetry(
    new Request(`${BASE}/api/copier/master-telemetry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.INGEST_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        account_label: '257667157',
        expected_login: 257667157,
        equity_usd: 119.26,
        balance_usd: 119.26,
        open_positions_count: 1,
        daily_pnl_pct: 1.25,
        active_top2: ['Gemini', 'Claude'],
        updated_utc: new Date(NOW).toISOString(),
      }),
    }),
    { repo, env, now: NOW },
  )
  assert.equal(telPost.status, 200)
  const telGetText = await (await handleTelemetry(new Request(`${BASE}/api/copier/master-telemetry`), { repo, env, now: NOW })).text()
  assert.ok(!telGetText.includes('257667157'), 'Master Live account number must NEVER leak publicly')
  assert.ok(telGetText.includes('Master Live (Real Cent)'))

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

  // Correct login gets 200 with clean MQ5-compatible JSON
  const sigRes = await handleSignals(
    new Request(`${BASE}/api/copier/signals?since=0&login=257001111`, { headers: { 'x-license-key': vd.license_key, 'x-ea-version': '1.00' } }),
    { repo, now: NOW },
  )
  assert.equal(sigRes.status, 200)
  const rawBody = await sigRes.text()
  for (const k of ['seq_id', 'event', 'provider', 'rank_snapshot', 'demo_position_id', 'symbol', 'side', 'demo_volume', 'stop_loss', 'take_profit']) {
    mql5FindValue(rawBody, k)
  }

  // Since=12 -> 204 No Content
  const emptyRes = await handleSignals(
    new Request(`${BASE}/api/copier/signals?since=12&login=257001111`, { headers: { 'x-license-key': vd.license_key } }),
    { repo, now: NOW },
  )
  assert.equal(emptyRes.status, 204)

  // Upload EA to mocked private Netlify Blobs via /api/review, then download requires active account
  const memBlobs = new Map()
  const mockBlobStore = () => ({
    async set(k, v, opts) { memBlobs.set(k, { data: v, metadata: opts?.metadata || {} }) },
    async getWithMetadata(k) { return memBlobs.get(k) || null },
  })
  const eaBytes = readFileSync('private/AIArenaCopier.ex5')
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
  assert.equal(upJson.size, 74058)

  const dl = await handleCopierMember(
    new Request(`${BASE}/api/copier/download`, { method: 'POST', headers: { origin: BASE, cookie } }),
    {},
    { repo, env, send, blobStore: mockBlobStore, now: NOW },
  )
  assert.equal(dl.status, 200)
  assert.equal(dl.headers.get('x-ea-sha256'), upJson.sha256)
  assert.equal(dl.headers.get('x-ea-source'), 'netlify_blobs')
  assert.equal((await dl.arrayBuffer()).byteLength, 74058)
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
        return { data: [{ client_account: '257002222', partner_code: 'mockib', client_uid: 'cid_222', total_deposits: apiMode === 'funded' ? 120 : 40, currency: 'USD' }] }
      }
      if (login === '257003333') {
        return { data: [{ client_account: '257003333', partner_code: 'mockib', client_uid: 'cid_333', total_deposits: 100, currency: 'USD' }] }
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
    accounts: () => ({ data: [{ client_account: '257004444', partner_code: 'mockib', client_uid: 'secret-uid-value', total_deposits: 250 }] }),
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
  assert.ok(!indexHtml.includes('257667157'), 'Master Live account login must stay hidden on public homepage')
})
