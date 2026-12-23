export async function notifyAdminTelegram(cfg, message, send = fetch) {
  if (!cfg?.tgToken || !cfg?.tgChatId) return { sent: false, skipped: true }
  const url = `https://api.telegram.org/bot${cfg.tgToken}/sendMessage`
  const text = String(message || '').slice(0, 3500)
  try {
    const res = await send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.tgChatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5000),
    })
    return { sent: res.ok, status: res.status }
  } catch {
    return { sent: false, status: 0 }
  }
}
