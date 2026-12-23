export async function sendAuthEmail({ cfg, to, otpCode, magicUrl, lang = 'th', send = fetch }) {
  const isTh = lang === 'th'
  const subject = isTh
    ? `รหัสเข้าสู่ระบบ AI Arena Live: ${otpCode}`
    : `Your AI Arena Live sign-in code: ${otpCode}`

  const text = isTh
    ? [
        `รหัสยืนยัน 6 หลักของคุณคือ: ${otpCode}`,
        `หรือคลิกลิงก์เพื่อเข้าสู่ระบบโดยไม่ต้องใช้รหัสผ่าน:`,
        magicUrl,
        ``,
        `รหัสและลิงก์หมดอายุภายใน 10 นาที หากคุณไม่ได้เป็นผู้ร้องขอ กรุณาเพิกเฉยอีเมลนี้`,
      ].join('\n')
    : [
        `Your 6-digit verification code is: ${otpCode}`,
        `Or open this link to sign in without a password:`,
        magicUrl,
        ``,
        `This code and link expire in 10 minutes. Ignore if you did not request it.`,
      ].join('\n')

  const html = isTh
    ? `<div style="font-family:Arial,sans-serif;background:#080e18;color:#f5f8ff;padding:24px;border-radius:12px">
        <h2 style="color:#ffc64a;margin:0 0 12px">AI Arena Live</h2>
        <p style="margin:0 0 16px">รหัสยืนยันตัวตน 6 หลักของคุณคือ:</p>
        <div style="font-size:32px;font-weight:700;letter-spacing:6px;background:#101a29;padding:14px 20px;border-radius:8px;display:inline-block;color:#46e8b6">${otpCode}</div>
        <p style="margin:18px 0">หรือกดปุ่มด้านล่างเพื่อเข้าสู่ระบบทันที (หมดอายุใน 10 นาที):</p>
        <a href="${magicUrl}" style="display:inline-block;background:#ffc64a;color:#080e18;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px">เข้าสู่ระบบ AI Arena Live</a>
        <p style="margin:20px 0 0;font-size:12px;color:#a5b2c7">ห้ามส่งรหัสนี้ให้ผู้อื่น · เว็บไซต์ไม่เคยขอรหัสผ่านเทรด MT5 ของคุณ</p>
      </div>`
    : `<div style="font-family:Arial,sans-serif;background:#080e18;color:#f5f8ff;padding:24px;border-radius:12px">
        <h2 style="color:#ffc64a;margin:0 0 12px">AI Arena Live</h2>
        <p style="margin:0 0 16px">Your 6-digit verification code is:</p>
        <div style="font-size:32px;font-weight:700;letter-spacing:6px;background:#101a29;padding:14px 20px;border-radius:8px;display:inline-block;color:#46e8b6">${otpCode}</div>
        <p style="margin:18px 0">Or click below to sign in right away (expires in 10 minutes):</p>
        <a href="${magicUrl}" style="display:inline-block;background:#ffc64a;color:#080e18;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px">Sign in to AI Arena Live</a>
        <p style="margin:20px 0 0;font-size:12px;color:#a5b2c7">Never share this code. AI Arena Live never asks for your MT5 trading password.</p>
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
