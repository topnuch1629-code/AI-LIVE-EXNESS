export const TERMS_VERSION = '2026-12-v1'
export const PARTNER_URL_RE = /^https:\/\/one\.toexness\.com\/a\/[a-zA-Z0-9_-]{4,64}$/

export function readEnv(env) {
  if (env && typeof env === 'object') return (k) => (env[k] ?? '')
  return (k) => {
    try {
      if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
        const v = Netlify.env.get(k)
        if (v !== undefined) return v
      }
    } catch { /* fall through */ }
    return (typeof process !== 'undefined' && process.env) ? (process.env[k] ?? '') : ''
  }
}

export function getConfig(env) {
  const get = readEnv(env)
  const partnerUrl = get('EXNESS_PARTNER_URL').trim()
  const partnerConfigured = PARTNER_URL_RE.test(partnerUrl)
  const partnerCode = partnerConfigured ? partnerUrl.split('/').at(-1) : ''

  const copyRaw = get('EXNESS_COPY_STRATEGY_URL').trim()
  let copyStrategyUrl = ''
  if (copyRaw) {
    try {
      const u = new URL(copyRaw)
      if (u.protocol === 'https:' && !u.username && !u.password && !u.port && /(^|[.])exness[.]com$/i.test(u.hostname) && u.pathname !== '/') copyStrategyUrl = u.toString()
    } catch { /* ignore invalid */ }
  }

  const minDepositRaw = Number(get('COPIER_MIN_DEPOSIT_USD') || '100')
  const minDepositUsd = Number.isFinite(minDepositRaw) && minDepositRaw >= 100 ? minDepositRaw : 100

  const maxDailyLossRaw = Number(get('COPIER_MAX_DAILY_LOSS_PCT') || '5')
  const maxDailyLossPct = Number.isFinite(maxDailyLossRaw) && maxDailyLossRaw > 0 ? maxDailyLossRaw : 5

  const sessionKey = get('ARENA_SESSION_KEY')
  const reviewKey = get('ARENA_REVIEW_KEY')
  const ingestSecret = get('INGEST_SECRET')
  const postbackToken = get('EXNESS_POSTBACK_TOKEN')
  const exnessReportPkcs8 = get('EXNESS_REPORT_PKCS8')
  const exnessReportId = get('EXNESS_REPORT_ID')
  const exnessReportOrigin = get('EXNESS_REPORT_ORIGIN')
  const resendApiKey = get('RESEND_API_KEY')
  const emailWebhookUrl = get('EMAIL_WEBHOOK_URL')
  const mailFrom = get('MAIL_FROM') || 'AI Arena Live <no-reply@ai-arena.live>'
  const tgToken = get('TELEGRAM_BOT_TOKEN')
  const tgChatId = get('TELEGRAM_ADMIN_CHAT_ID')
  const publicBaseUrl = (get('PUBLIC_BASE_URL') || 'https://ai-arena.live').replace(/\/+$/, '')

  return {
    partnerUrl,
    partnerConfigured,
    partnerCode,
    copyStrategyUrl,
    // Existing links can outlive the provider's ability to accept new investors.
    copyEnrollmentOpen: !!copyStrategyUrl && get('EXNESS_COPY_ENROLLMENT_OPEN') === 'true',
    minDepositUsd,
    maxDailyLossPct,
    termsVersion: get('TERMS_VERSION') || TERMS_VERSION,
    sessionKey,
    reviewKey,
    ingestSecret,
    postbackToken,
    exnessReportPkcs8,
    exnessReportId,
    exnessReportOrigin,
    exnessApiConfigured: Boolean(exnessReportPkcs8 && exnessReportId && exnessReportOrigin),
    resendApiKey,
    emailWebhookUrl,
    mailFrom,
    mailConfigured: Boolean((resendApiKey && mailFrom) || emailWebhookUrl),
    tgToken,
    tgChatId,
    telegramConfigured: Boolean(tgToken && tgChatId),
    publicBaseUrl,
    allowTestOtpEcho: env != null && env !== process.env && env.ALLOW_TEST_OTP_ECHO === '1',
    sessionReady: sessionKey.length >= 32,
    reviewReady: reviewKey.length >= 32,
    ingestReady: ingestSecret.length >= 24,
    postbackReady: postbackToken.length >= 24,
  }
}
