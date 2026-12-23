import { canUseEa } from './access.mjs'

// One logical OPEN per EA mapping. A REDUCE is a fraction of the remaining
// volume and cannot be applied twice. MODIFY and CLOSE remain retrievable.
function reservation(event) {
  if (event.event === 'OPEN') return 'open-' + event.demo_position_id
  if (event.event === 'REDUCE') return 'reduce-' + event.seq_id
  return null
}

export function postgresDelivery(sql) {
  return async (account, events, nowIso) => {
    const batch = events.map(event => ({ seq: event.seq_id, tag: reservation(event) })).filter(item => item.tag)
    if (!batch.length) return events
    // The row lock serializes consent changes with the dispatch decision.
    // Unique constraints arbitrate competing terminals even across processes.
    const rows = await sql`
      WITH permitted AS (
        SELECT id, signal_started_at, signal_revision, key_issued_at FROM copier_accounts
        WHERE id = ${account.id} AND license_key_hash = ${account.license_key_hash}
          AND status = 'active' AND account_type = 'cent' AND service_path = 'mt5_vps_ea'
          AND ib_verified AND min_deposit_verified AND (expires_at IS NULL OR expires_at > ${nowIso})
        FOR UPDATE
      ), claimed AS (
        INSERT INTO copier_delivery_claims (copier_account_id, delivery_key, seq_id, claimed_at)
        SELECT a.id, b.tag, s.seq_id, ${nowIso}::timestamptz
        FROM permitted a
        CROSS JOIN jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS b(seq bigint, tag text)
        JOIN copier_signals s ON s.seq_id = b.seq
        WHERE s.event = 'REDUCE' OR (
          s.event = 'OPEN' AND a.signal_revision = ${account.signal_revision}
          AND EXISTS (SELECT 1 FROM copier_master_fills f WHERE f.seq_id = s.seq_id)
          AND s.ts_utc > a.signal_started_at AND s.ts_utc >= a.key_issued_at
          AND NOT EXISTS (
            SELECT 1 FROM copier_signals prior
            WHERE prior.payload_json->>'demo_position_id' = s.payload_json->>'demo_position_id'
              AND prior.event IN ('OPEN','REDUCE','CLOSE')
              AND (prior.event <> 'OPEN' OR prior.seq_id < s.seq_id)
          )
        )
        ORDER BY s.seq_id
        ON CONFLICT DO NOTHING
        RETURNING seq_id
      )
      SELECT p.id, c.seq_id FROM permitted p LEFT JOIN claimed c ON true
    `
    if (!rows.length) return null
    const claimed = new Set(rows.map(r => Number(r.seq_id)))
    return events.filter(e => !reservation(e) || claimed.has(e.seq_id))
  }
}

export function memoryDelivery(accounts, signals, fills, claimed) {
  return async (account, events, nowIso) => {
    const row = accounts.find(a => a.id === account.id)
    if (!canUseEa(row, Date.parse(nowIso)) || row.license_key_hash !== account.license_key_hash) return null
    return events.filter(e => {
      const tag = reservation(e)
      if (!tag) return true
      const key = row.id + '/' + tag
      if (claimed.has(key)) return false
      if (e.event === 'OPEN') {
        if (!fills.has(e.seq_id)) return false
        if (row.signal_revision !== account.signal_revision || !row.signal_started_at ||
            !(Date.parse(e.ts_utc) > Date.parse(row.signal_started_at)) ||
            !(Date.parse(e.ts_utc) >= Date.parse(row.key_issued_at))) return false
        for (const item of signals.values()) {
          if (item.demo_position_id !== e.demo_position_id) continue
          if (item.event === 'CLOSE' || item.event === 'REDUCE' ||
              (item.event === 'OPEN' && item.seq_id < e.seq_id)) return false
        }
      }
      claimed.add(key)
      return true
    })
  }
}
