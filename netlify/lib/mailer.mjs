import { supported } from '../../public/js/locale-config.mjs'
import th from '../../public/js/locales/th.mjs'
import zh from '../../public/js/locales/zh.mjs'
import vi from '../../public/js/locales/vi.mjs'
import ko from '../../public/js/locales/ko.mjs'
import ru from '../../public/js/locales/ru.mjs'
import hi from '../../public/js/locales/hi.mjs'
import lo from '../../public/js/locales/lo.mjs'

const messages = { th, zh, vi, ko, ru, hi, lo }

export async function sendAuthEmail({ cfg, to, otpCode, magicUrl, lang = 'th', send = fetch }) {
  const locale = supported(lang) || 'en'
  const t = key => messages[locale]?.[key] || key
  const code = t('Sign-in code')
  const login = t('Sign in')
  const warning = t('Use the code or link within 10 minutes. Never share either. Ignore this email if you did not request it.')
  const subject = `AI Arena Live · ${code}`
  const text = [`${code}: ${otpCode}`, login, magicUrl, '', warning].join('\n')
  const href = magicUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const html = `<div lang="${locale}" style="font-family:Arial,sans-serif;background:#080e18;color:#f5f8ff;padding:24px;border-radius:12px">
    <h2 style="color:#ffc64a;margin:0 0 12px">AI Arena Live</h2>
    <p>${code}</p>
    <div style="font-size:32px;font-weight:700;letter-spacing:6px;color:#46e8b6">${otpCode}</div>
    <p><a href="${href}" style="display:inline-block;background:#ffc64a;color:#080e18;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px">${login}</a></p>
    <p style="font-size:14px;color:#c6d0df">${warning}</p>
  </div>`

  if (cfg.resendApiKey) {
    try {
      const res = await send('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: cfg.mailFrom, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(8000),
      })
      return { sent: res.ok, provider: 'resend', status: res.status }
    } catch {
      return { sent: false, provider: 'resend', status: 0 }
    }
  }

  if (cfg.emailWebhookUrl) {
    try {
      const res = await send(cfg.emailWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.mailFrom, to, subject, text, html }),
        signal: AbortSignal.timeout(8000),
      })
      return { sent: res.ok, provider: 'webhook', status: res.status }
    } catch {
      return { sent: false, provider: 'webhook', status: 0 }
    }
  }

  return { sent: false, provider: 'unconfigured', status: 0 }
}

export async function sendApprovalNotice({ cfg, to, loginMasked, servicePath, lang = 'th', send = fetch }) {
  if (!cfg.resendApiKey && !cfg.emailWebhookUrl) return { sent: false, provider: 'unconfigured' }
  const isTh = lang === 'th'
  const subject = isTh
    ? 'AI Arena Live: บัญชีของคุณได้รับอนุมัติแล้ว'
    : 'AI Arena Live: Your account has been approved'
  const portalUrl = `${cfg.publicBaseUrl}/#portal`
  const text = servicePath === 'exness_copy'
    ? (isTh ? `บัญชี ${loginMasked} ผ่านการตรวจแล้ว เปิดกลยุทธ์ Exness ได้ที่ ${portalUrl}`
      : `Account ${loginMasked} is approved. Open the Exness strategy at ${portalUrl}`)
    : isTh
    ? `บัญชี Exness ${loginMasked} ของคุณผ่านการตรวจสอบแล้ว เข้าสู่หน้าสมาชิกเพื่อสร้าง License Key และดาวน์โหลด AIArenaCopier.ex5 ได้ที่ ${portalUrl}`
    : `Your Exness account ${loginMasked} has been approved. Sign in to generate your License Key and download AIArenaCopier.ex5: ${portalUrl}`

  try {
    if (cfg.resendApiKey) {
      const res = await send('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.mailFrom, to: [to], subject, text }),
        signal: AbortSignal.timeout(6000),
      })
      return { sent: res.ok, provider: 'resend' }
    }
    const res = await send(cfg.emailWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.mailFrom, to, subject, text }),
      signal: AbortSignal.timeout(6000),
    })
    return { sent: res.ok, provider: 'webhook' }
  } catch {
    return { sent: false }
  }
}
