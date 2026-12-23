// Requests belong to a verified member, independently of any trading account.
const pageSize = 50
const publicRow = row => row && ({
  id: String(row.id), state: row.state, batch_no: row.batch_no, requested_at: row.requested_at,
})

function page(rows) {
  const items = rows.slice(0, pageSize).map(r => ({ ...publicRow(r), email: r.email }))
  return { items, next: rows.length > pageSize ? items.at(-1).id : null }
}

export function postgresWaitlist(sql) {
  return {
    async getVpsRequest(memberId) {
      const rows = await sql`SELECT id, state, batch_no, requested_at FROM vps_waitlist
        WHERE member_id = ${memberId} AND state <> 'withdrawn'`
      return publicRow(rows[0]) || null
    },

    async writeVpsRequest(memberId, withdrawId, nowIso) {
      // Persist consent and the queue entry in a single statement. A stale withdrawal
      // never cancels a subsequent registration.
      const rows = await sql`
        WITH joined AS (
          INSERT INTO vps_waitlist (member_id, state, requested_at, updated_at)
          SELECT ${memberId}::bigint, 'waiting', ${nowIso}::timestamptz, ${nowIso}::timestamptz
          WHERE ${withdrawId}::bigint IS NULL
          ON CONFLICT DO NOTHING RETURNING *
        ), withdrawn AS (
          UPDATE vps_waitlist SET state = 'withdrawn', batch_no = NULL, updated_at = ${nowIso}
          WHERE id = ${withdrawId}::bigint AND member_id = ${memberId} AND state IN ('waiting','scheduled')
          RETURNING *
        ), changed AS (
          SELECT * FROM joined UNION ALL SELECT * FROM withdrawn
        ), consent AS (
          INSERT INTO consent_events (member_id, email, signup_method, terms_accepted, newsletter_opt_in,
            marketing_opt_in, terms_version, event, created_at)
          SELECT m.id, m.email, m.signup_method, m.terms_accepted, m.newsletter_opt_in, m.marketing_opt_in,
            m.terms_version, CASE WHEN c.state = 'waiting' THEN 'vps_contact_requested' ELSE 'vps_contact_withdrawn' END, ${nowIso}
          FROM changed c JOIN members m ON c.member_id=m.id
        )
        SELECT id, state, batch_no, requested_at FROM changed`
      return publicRow(rows[0]) || null
    },

    async listVpsRequests(state, after, batch) {
      const rows = await sql`SELECT v.id, v.state, v.batch_no, v.requested_at, m.email FROM vps_waitlist v
        JOIN members m ON m.id=v.member_id
        WHERE v.state=${state} AND v.id>${after} AND (${batch}::integer IS NULL OR v.batch_no=${batch})
        ORDER BY v.id LIMIT ${pageSize + 1}`
      return page(rows)
    },

    async updateVpsBatch(ids, batch, to, nowIso) {
      // Lock in a consistent order. Either the entire selection still matches, or none moves.
      const rows = await sql`
        WITH selected AS (
          SELECT id FROM vps_waitlist
          WHERE id IN (SELECT value::bigint FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
            AND state=${to === 'scheduled' ? 'waiting' : 'scheduled'}
            AND batch_no IS NOT DISTINCT FROM ${to === 'scheduled' ? null : batch}::integer
          ORDER BY id FOR UPDATE
        ), changed AS (
          UPDATE vps_waitlist SET state=${to}, batch_no=${to === 'waiting' ? null : batch}, updated_at=${nowIso}
          WHERE id IN (SELECT id FROM selected) AND (SELECT COUNT(*) FROM selected)=${ids.length}
          RETURNING id
        ), audit AS (
          INSERT INTO approval_audit_log (actor,action,evidence_json,created_at)
          SELECT 'admin', ${'vps_batch_' + to}, jsonb_build_object('request',id,'batch',${batch}::integer), ${nowIso}
          FROM changed
        ) SELECT id FROM changed`
      return rows.length
    },
  }
}

export function memoryWaitlist(members, consent, audits) {
  let id = 0
  const rows = new Map()
  return {
    async getVpsRequest(memberId) {
      return publicRow(rows.get(memberId)) || null
    },
    deleteVpsRequest(memberId) { rows.delete(memberId) },
    async writeVpsRequest(memberId, withdrawId, nowIso) {
      const member = members.find(m => m.id === memberId)
      const prev = rows.get(memberId)
      if (!member || (withdrawId ? !prev || String(prev.id) !== String(withdrawId) ||
          !['waiting','scheduled'].includes(prev.state) : !!prev)) return null
      const next = withdrawId ? { ...prev, state: 'withdrawn', batch_no: null }
        : { id: ++id, memberId, state: 'waiting', batch_no: null, requested_at: nowIso }
      if (withdrawId) rows.delete(memberId)
      else rows.set(memberId, next)
      consent.push({ member_id: memberId, email: member.email, signup_method: member.signup_method,
        terms_accepted: member.terms_accepted, newsletter_opt_in: member.newsletter_opt_in,
        marketing_opt_in: member.marketing_opt_in, terms_version: member.terms_version, created_at: nowIso,
        event: withdrawId ? 'vps_contact_withdrawn' : 'vps_contact_requested' })
      return publicRow(next)
    },
    async listVpsRequests(state, after, batch) {
      return page([...rows.values()].filter(r => r.state === state && r.id > after && (!batch || r.batch_no === batch))
        .map(r => ({ ...r, email: members.find(m => m.id === r.memberId).email })))
    },
    async updateVpsBatch(ids, batch, to, nowIso) {
      const matching = [...rows.values()].filter(r => ids.includes(r.id) && (to === 'scheduled'
        ? r.state === 'waiting' : r.state === 'scheduled' && r.batch_no === batch))
      if (matching.length !== ids.length) return 0
      for (const r of matching) {
        r.state = to
        r.batch_no = to === 'waiting' ? null : batch
        audits.push({ actor: 'admin', action: 'vps_batch_' + to, created_at: nowIso,
          evidence_json: { request: r.id, batch } })
      }
      return matching.length
    },
  }
}
