import { createHash, createPrivateKey, sign } from 'node:crypto'
import { ACCOUNT_RE, sha256Hex } from './http.mjs'

const ACCOUNTS_ROUTE = '/v1/partnership/reports/clients/accounts'
const CLIENTS_ROUTE = '/v1/partnership/reports/clients'

const CLIENT_UID_FIELDS = ['aff_client', 'client_uid', 'client_id', 'user_id']
const DEPOSIT_FIELDS = [
  'total_deposits',
  'total_deposit',
  'total_deposits_usd',
  'deposits_usd',
  'first_deposit_amount',
  'first_deposit_usd',
  'ftd_amount',
  'ftd_usd',
  'deposits_last_24h',
  'deposit_amount',
  'deposits',
]
const BALANCE_FIELDS = ['balance', 'balance_usd', 'account_balance']

export function reportReady(cfg) {
  return Boolean(cfg?.exnessReportPkcs8 && cfg?.exnessReportId && cfg?.exnessReportOrigin)
}

function pickFirst(obj, fields) {
  for (const f of fields) {
    if (obj && obj[f] !== undefined && obj[f] !== null && obj[f] !== '') {
      return { field: f, value: obj[f] }
    }
  }
  return null
}

function toUsdAmount(value, currency = 'USD') {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  const c = String(currency || 'USD').toUpperCase()
  if (c === 'USC' || c === 'CNT') return Math.floor(n) / 100
  if (c === 'USD') return Math.floor((n + Number.EPSILON * n) * 100) / 100
  // Non-USD currency requires manual/FX verification; do not guess FX rate.
  return null
}

// Only server-side account evidence counts. A deposit in USD alone cannot identify the account.
export function reportAccountType(row) {
  const labels = [row.account_type, row.client_account_type, row.account_type_name]
    .map(v => String(v ?? '').toLowerCase().replace(/[ _-]/g, '')).filter(Boolean)
  if (labels.some(v => ['standard', 'pro', 'zero', 'rawspread'].includes(v))) return 'non_cent'
  if (labels.length) return labels.every(v => ['cent', 'standardcent', 'exnesscent'].includes(v)) ? 'cent' : 'unknown'
  return ['USC', 'CNT'].includes(String(row.account_currency || row.currency || '').toUpperCase()) ? 'cent' : 'unknown'
}

export function extractRowMetrics(row) {
  if (!row || typeof row !== 'object') {
    return { affClient: null, depositUsd: null, depositField: null, balanceUsd: null, rawFields: [] }
  }
  const currency = row.deposit_currency || row.currency || 'UNKNOWN'
  const uidMatch = pickFirst(row, CLIENT_UID_FIELDS)
  const uid = String(uidMatch?.value ?? '').trim()
  const depMatch = pickFirst(row, DEPOSIT_FIELDS)
  const balMatch = pickFirst(row, BALANCE_FIELDS)
  return {
    affClient: /^[a-zA-Z0-9_-]{1,64}$/.test(uid) ? uid : null,
    depositUsd: depMatch ? toUsdAmount(depMatch.value, depMatch.field.endsWith('_usd') ? 'USD' : currency) : null,
    depositField: depMatch ? depMatch.field : null,
    balanceUsd: balMatch ? toUsdAmount(balMatch.value, balMatch.field.endsWith('_usd') ? 'USD' : currency) : null,
    rawFields: Object.keys(row).sort(),
  }
}

async function signedGet(cfg, route, queryObj, send = fetch, now = Date.now()) {
  if (!reportReady(cfg)) return { status: 0, offline: true, reason: 'not_configured' }
  try {
    const origin = new URL(cfg.exnessReportOrigin)
    if (
      origin.protocol !== 'https:' ||
      origin.port ||
      origin.username ||
      origin.password ||
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash
    ) {
      return { status: 0, offline: true, reason: 'invalid_origin' }
    }
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(queryObj)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
    }
    const path = `${route}?${qs.toString()}`
    const privateKey = createPrivateKey({
      key: Buffer.from(cfg.exnessReportPkcs8, 'base64'),
      format: 'der',
      type: 'pkcs8',
    })
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      return { status: 0, offline: true, reason: 'invalid_key_type' }
    }
    const apiKey = cfg.exnessReportId
    const bodyHash = createHash('sha256').update('').digest('base64url')
    const payload = Buffer.from(JSON.stringify({
      api_key: apiKey,
      idempotency_key: '',
      timestamp: now,
      sign_version: 1,
      method: 'GET',
      path,
      body_hash: bodyHash,
    }))
    const headers = {
      Accept: 'application/json',
      'EXN-API-KEY': apiKey,
      'EXN-TIMESTAMP': String(now),
      'EXN-SIGN-VERSION': '1',
      'EXN-DATA': payload.toString('base64url'),
      'EXN-SIGN': sign(null, payload, privateKey).toString('base64url'),
    }
    const res = await send(origin.origin + path, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
      headers,
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !Array.isArray(body?.data)) {
      return { status: res.status, offline: true, reason: `http_${res.status}` }
    }
    return { status: res.status, offline: false, rows: body.data }
  } catch (err) {
    return { status: 0, offline: true, reason: err?.name === 'TimeoutError' ? 'timeout' : 'network_error' }
  }
}

export async function lookupClientAccount(cfg, partnerCode, account, send = fetch, now = Date.now()) {
  if (!ACCOUNT_RE.test(String(account || ''))) {
    return { status: 'invalid_account', ibVerified: false, affClient: null, depositUsd: null }
  }
  if (!partnerCode || !/^[a-zA-Z0-9_-]{4,64}$/.test(partnerCode)) {
    return { status: 'offline', reason: 'partner_not_configured', ibVerified: false, affClient: null, depositUsd: null }
  }
  const resp = await signedGet(
    cfg,
    ACCOUNTS_ROUTE,
    { limit: 10, offset: 0, partner_code: partnerCode, client_account: account },
    send,
    now,
  )
  if (resp.offline) {
    return { status: 'offline', reason: resp.reason, httpStatus: resp.status, ibVerified: false, affClient: null, depositUsd: null }
  }
  const exact = resp.rows.filter((r) => String(r?.client_account) === String(account) && String(r?.partner_code) === String(partnerCode))
  if (exact.length !== 1) {
    return { status: 'unmatched', ibVerified: false, affClient: null, depositUsd: null, httpStatus: resp.status }
  }
  const metrics = extractRowMetrics(exact[0])
  return {
    status: 'match',
    ibVerified: true,
    reportType: reportAccountType(exact[0]),
    httpStatus: resp.status,
    affClient: metrics.affClient,
    depositUsd: metrics.depositUsd,
    depositField: metrics.depositField,
    balanceUsd: metrics.balanceUsd,
    rawFields: metrics.rawFields,
  }
}

export async function lookupClientReport(cfg, partnerCode, affClient, send = fetch, now = Date.now()) {
  if (!partnerCode) return { status: 'offline', depositUsd: null }
  const resp = await signedGet(
    cfg,
    CLIENTS_ROUTE,
    { limit: 100, offset: 0, partner_code: partnerCode },
    send,
    now,
  )
  if (resp.offline) return { status: 'offline', reason: resp.reason, depositUsd: null }
  if (!affClient) return { status: 'no_uid', depositUsd: null, rowCount: resp.rows.length }
  const matches = resp.rows.filter((r) => {
    const m = extractRowMetrics(r)
    return String(r.partner_code) === String(partnerCode) && m.affClient && m.affClient === String(affClient)
  })
  if (matches.length !== 1) return { status: 'unmatched', depositUsd: null }
  const metrics = extractRowMetrics(matches[0])
  return {
    status: 'match',
    affClient: metrics.affClient,
    depositUsd: metrics.depositUsd,
    depositField: metrics.depositField,
    balanceUsd: metrics.balanceUsd,
    rawFields: metrics.rawFields,
  }
}

// Operator schema discovery probe — returns field NAMES ONLY, zero client values/PII.
export async function probePartnershipApi(cfg, partnerCode, send = fetch, now = Date.now()) {
  if (!partnerCode) {
    return {
      accounts: { status: 0, connected: false, hasReferrals: null, fields: [] },
      clients: { status: 0, connected: false, hasReferrals: null, fields: [] },
      hasDepositField: false,
      hasClientUidField: false,
      depositFieldsFound: [],
      uidFieldsFound: [],
    }
  }
  const [accResp, cliResp] = await Promise.all([
    signedGet(cfg, ACCOUNTS_ROUTE, { limit: 1, offset: 0, partner_code: partnerCode }, send, now),
    signedGet(cfg, CLIENTS_ROUTE, { limit: 1, offset: 0, partner_code: partnerCode }, send, now),
  ])
  const accFields = accResp.rows?.[0] ? Object.keys(accResp.rows[0]).sort() : []
  const cliFields = cliResp.rows?.[0] ? Object.keys(cliResp.rows[0]).sort() : []
  const allFields = [...new Set([...accFields, ...cliFields])]
  const depositFieldsFound = allFields.filter((f) => DEPOSIT_FIELDS.includes(f))
  const uidFieldsFound = allFields.filter((f) => CLIENT_UID_FIELDS.includes(f))
  return {
    accounts: {
      status: accResp.status,
      connected: !accResp.offline,
      hasReferrals: accResp.offline ? null : accResp.rows.some((r) => String(r?.partner_code) === String(partnerCode)),
      fields: accFields,
    },
    clients: {
      status: cliResp.status,
      connected: !cliResp.offline,
      hasReferrals: cliResp.offline ? null : cliResp.rows.length > 0,
      fields: cliFields,
    },
    hasDepositField: depositFieldsFound.length > 0,
    hasClientUidField: uidFieldsFound.length > 0,
    depositFieldsFound,
    uidFieldsFound,
  }
}

export function normalizePostback(input = {}) {
  const get = (...keys) => {
    for (const k of keys) {
      const v = input[k]
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim()
    }
    return ''
  }

  const rawEvent = get('event', 'event_type', 'goal', 'action').toLowerCase()
  let eventType = 'other'
  if (rawEvent.includes('agg') && rawEvent.includes('dep')) eventType = 'aggregated_deposit'
  else if (rawEvent.includes('dep') || rawEvent.includes('ftd')) eventType = 'deposit'
  else if (rawEvent.includes('reg')) eventType = 'registration'
  else if (rawEvent.includes('qual') || rawEvent.includes('reward')) eventType = 'qualification'

  const affClient = get('aff_client', 'client_id', 'client_uid') || null
  if (affClient && !/^[a-zA-Z0-9_-]{1,64}$/.test(affClient)) return { ok: false, error: 'invalid_client' }
  const clickId = get('clickid', 'click_id', 'sub_id') || null
  const currency = (get('currency', 'aff_currency') || 'USD').toUpperCase().slice(0, 8)
  const rawVal = get('aff_value', 'amount', 'value')
  let amountUsd = 0
  if (eventType === 'deposit' || eventType === 'aggregated_deposit') {
    if (!/^\d+(?:\.\d+)?$/.test(rawVal) || !Number.isFinite(Number(rawVal))) {
      return { ok: false, error: 'invalid_amount' }
    }
    amountUsd = toUsdAmount(rawVal, currency) ?? 0
  }

  const explicitId = get('aff_cid', 'event_id', 'tx_id')
  const eventId = explicitId
    ? explicitId.slice(0, 128)
    : 'pb_' + sha256Hex(`${eventType}|${affClient || ''}|${clickId || ''}|${rawVal}|${currency}`).slice(0, 32)

  return {
    ok: true,
    event: {
      event_id: eventId,
      aff_client: affClient ? affClient.slice(0, 64) : null,
      click_id: clickId ? clickId.slice(0, 96) : null,
      event_type: eventType,
      amount_usd: amountUsd,
      currency,
      raw_json: {
        event_type: rawEvent || eventType,
        aff_client: affClient,
        click_id: clickId,
        amount_usd: amountUsd,
        currency,
      },
    },
  }
}
