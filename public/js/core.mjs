const channelId = 'UC7IaMxOwBeU3-cH1epua3oQ'
export const youtube = {
  channelId,
  liveUrl: `https://www.youtube.com/channel/${channelId}/live`,
}
export function normalizeSource(raw) {
  const name = String(raw || '').trim().toLowerCase()
  return ['yt-live','yt-desc','google','guide','replay','direct'].includes(name) ? name : name ? 'other' : 'direct'
}

export const teams = {
  Claude: { host: 'Cole', color: '#ff9a70' },
  OpenAI: { host: 'Miller', color: '#4aefc0' },
  Gemini: { host: 'Kin', color: '#78c6ff' },
  Grok: { host: 'Jane', color: '#ce9aff' },
}

export const current = (stamp, now = Date.now()) =>
  Number.isFinite(stamp) && stamp > now - 120000 && stamp <= now + 20000

export function arenaSnapshot(data) {
  const stamp = Date.parse(data?.updated_at_utc)
  if (!Number.isFinite(stamp) || !Array.isArray(data?.bots) || data.bots.length !== 4 || new Set(data.bots.map((b) => b.id)).size !== 4) {
    throw Error('Incomplete feed')
  }
  const all = data.bots.map((b) => {
    if (
      !Object.hasOwn(teams, b.id) ||
      ![b.balance, b.floating, b.apiTotal].every(Number.isFinite) ||
      b.apiTotal < 0 ||
      (b.history?.length && b.history[0] !== 10000)
    ) {
      throw Error('Invalid team')
    }
    const gross = Math.round((b.balance + b.floating - 10000) * 100) / 100
    const cost = Math.round(b.apiTotal * 10000) / 10000
    const net = Math.round((gross - cost) * 100) / 100
    if (![net, gross, cost].every(Number.isFinite)) throw Error('Invalid amount')
    const wins = Number.isFinite(b.wins) ? Math.max(0, Math.round(b.wins)) : 0
    const losses = Number.isFinite(b.losses) ? Math.max(0, Math.round(b.losses)) : 0
    const entries = wins + losses
    const winRate = entries > 0 ? Math.round((wins / entries) * 1000) / 10 : null
    const history = Array.isArray(b.history)
      ? b.history.filter(Number.isFinite).slice(-60)
      : [10000, Math.round((b.balance + b.floating) * 100) / 100]
    return {
      id: b.id,
      model: String(b.model || '').slice(0, 48),
      gross,
      cost,
      net,
      equity: Math.round((b.balance + b.floating) * 100) / 100,
      wins,
      losses,
      winRate,
      profitFactor: Number.isFinite(b.profitFactor) ? Math.round(b.profitFactor * 100) / 100 : null,
      positionText: String(b.positionText || '').slice(0, 80),
      action: String(b.action || 'WAIT').slice(0, 16),
      rationale: String(b.rationale || '').slice(0, 420),
      history,
    }
  })

  const ranked = all.sort((a, b) => b.net - a.net).map((row, idx) => ({
    ...row,
    rank: idx + 1,
    activeCopy: idx < 2,
  }))

  const recentTrades = Array.isArray(data.recent_trades)
    ? data.recent_trades.slice(0, 12).map((tr) => ({
        provider: String(tr?.provider || '').slice(0, 32),
        symbol: String(tr?.symbol || '').slice(0, 20),
        side: String(tr?.side || '').toUpperCase().slice(0, 8),
        volume: Number.isFinite(tr?.volume) ? tr.volume : 0,
        pnl: Number.isFinite(tr?.pnl) ? Math.round(tr.pnl * 100) / 100 : 0,
        outcome: String(tr?.outcome || '').toUpperCase().slice(0, 12),
        time_utc: String(tr?.time_utc || '').slice(0, 24),
      }))
    : []

  return {
    stamp,
    total: ranked.length,
    engineVersion: String(data.engine_version || '').slice(0, 24),
    activeTop2: ranked.slice(0, 2).map((r) => r.id),
    rows: ranked,
    recentTrades,
  }
}

export function cash(v, signed = true, digits = 2) {
  const n = Number(v || 0)
  const abs = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  if (n < 0) return '-$' + abs
  return (signed && n > 0 ? '+' : '') + '$' + abs
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
