import { isDeepStrictEqual } from 'node:util'
import { archivedPerformance } from './master-performance.mjs'
import { postgresDelivery, memoryDelivery } from './delivery.mjs'
import { postgresWaitlist, memoryWaitlist } from './vps-waitlist.mjs'
import { isApproved, canUseEa } from './access.mjs'
import { getDatabase } from '@netlify/database'

const THROTTLE_LAST_SEEN_MS = 30_000

function iso(v) {
  if (!v) return null
  if (v instanceof Date) return v.toISOString()
  const ms = Date.parse(String(v))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : String(v)
}

function num(v, d = 0) {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}

export function createPostgresRepo(db = getDatabase()) {
  const sql = db.sql
  return {
    ...postgresWaitlist(sql),
    reserveDeliveries: postgresDelivery(sql),
    async checkRateLimit(keyHash, limit, expiresAtIso) {
      const rows = await sql`
        INSERT INTO rate_limits (key_hash, count, expires_at)
        VALUES (${keyHash}, 1, ${expiresAtIso})
        ON CONFLICT (key_hash) DO UPDATE
        SET count = rate_limits.count + 1
        RETURNING count
      `
      return num(rows[0]?.count, 999) <= limit
    },

    async purgeExpired(nowIso) {
      await sql`DELETE FROM rate_limits WHERE expires_at <= ${nowIso}`
      await sql`DELETE FROM auth_otps WHERE expires_at <= ${nowIso} OR consumed_at IS NOT NULL`
      await sql`DELETE FROM member_sessions WHERE expires_at <= ${nowIso}`
    },

    async createOtp({ email, codeHash, tokenHash, signupMethod, newsletterOptIn, marketingOptIn, termsVersion, expiresAtIso }) {
      const rows = await sql`
        INSERT INTO auth_otps (email, code_hash, token_hash, signup_method, newsletter_opt_in, marketing_opt_in, terms_version, expires_at)
        VALUES (${email}, ${codeHash}, ${tokenHash}, ${signupMethod}, ${Boolean(newsletterOptIn)}, ${Boolean(marketingOptIn)}, ${termsVersion}, ${expiresAtIso})
        RETURNING id
      `
      return rows[0]
    },

    async findLatestOtpByEmail(email) {
      const rows = await sql`
        SELECT * FROM auth_otps
        WHERE email = ${email} AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
      `
      return rows[0] || null
    },

    async findOtpByTokenHash(tokenHash) {
      const rows = await sql`
        SELECT * FROM auth_otps
        WHERE token_hash = ${tokenHash} AND consumed_at IS NULL
        LIMIT 1
      `
      return rows[0] || null
    },

    async bumpOtpAttempts(id) {
      const rows = await sql`
        UPDATE auth_otps SET attempts = attempts + 1 WHERE id = ${id} RETURNING attempts
      `
      return num(rows[0]?.attempts, 0)
    },

    async consumeOtp(id, nowIso) {
      const rows = await sql`
        UPDATE auth_otps SET consumed_at = ${nowIso}
        WHERE id = ${id} AND consumed_at IS NULL AND expires_at > ${nowIso} AND attempts < 5
        RETURNING id
      `
      return rows.length === 1
    },

    async acceptMemberLogin({ email, termsVersion, nowIso }) {
      const rows = await sql`
        UPDATE members SET terms_accepted = TRUE, terms_version = ${termsVersion},
          accepted_at = CASE WHEN terms_version IS DISTINCT FROM ${termsVersion}
            THEN ${nowIso} ELSE COALESCE(accepted_at, ${nowIso}) END,
          updated_at = ${nowIso}
        WHERE email = ${email} RETURNING *
      `
      return rows[0] || null
    },

    async upsertMember({ email, signupMethod, termsAccepted, newsletterOptIn, marketingOptIn, termsVersion, nowIso }) {
      const rows = await sql`
        INSERT INTO members (email, signup_method, terms_accepted, newsletter_opt_in, marketing_opt_in, terms_version, accepted_at, created_at, updated_at)
        VALUES (${email}, ${signupMethod}, ${Boolean(termsAccepted)}, ${Boolean(newsletterOptIn)}, ${Boolean(marketingOptIn)}, ${termsVersion}, ${termsAccepted ? nowIso : null}, ${nowIso}, ${nowIso})
        ON CONFLICT (email) DO UPDATE SET
          terms_accepted = members.terms_accepted OR EXCLUDED.terms_accepted,
          newsletter_opt_in = EXCLUDED.newsletter_opt_in,
          marketing_opt_in = EXCLUDED.marketing_opt_in,
          terms_version = EXCLUDED.terms_version,
          accepted_at = COALESCE(members.accepted_at, EXCLUDED.accepted_at),
          updated_at = ${nowIso}
        RETURNING *
      `
      return rows[0]
    },

    async getMemberById(id) {
      const rows = await sql`SELECT * FROM members WHERE id = ${id} LIMIT 1`
      return rows[0] || null
    },

    async deleteMember(id) {
      await sql`DELETE FROM members WHERE id = ${id}`
    },

    async recordConsentEvent({ memberId, email, signupMethod, termsAccepted, newsletterOptIn, marketingOptIn, termsVersion, event, nowIso }) {
      await sql`
        INSERT INTO consent_events (member_id, email, signup_method, terms_accepted, newsletter_opt_in, marketing_opt_in, terms_version, event, created_at)
        VALUES (${memberId}, ${email}, ${signupMethod}, ${Boolean(termsAccepted)}, ${Boolean(newsletterOptIn)}, ${Boolean(marketingOptIn)}, ${termsVersion}, ${event}, ${nowIso})
      `
    },

    async createSession({ id, memberId, expiresAtIso, nowIso }) {
      await sql`
        INSERT INTO member_sessions (id, member_id, expires_at, created_at)
        VALUES (${id}, ${memberId}, ${expiresAtIso}, ${nowIso})
      `
    },

    async getSessionMember(id, nowIso) {
      const rows = await sql`
        SELECT m.*, s.expires_at AS session_expires_at
        FROM member_sessions s
        JOIN members m ON m.id = s.member_id
        WHERE s.id = ${id} AND s.expires_at > ${nowIso}
        LIMIT 1
      `
      return rows[0] || null
    },

    async deleteSession(id) {
      await sql`DELETE FROM member_sessions WHERE id = ${id}`
    },

    async recordReferralClick({ clickId, memberId, partnerCode, servicePath, nowIso }) {
      await sql`
        INSERT INTO referral_clicks (click_id, member_id, partner_code, service_path, created_at)
        VALUES (${clickId}, ${memberId ?? null}, ${partnerCode}, ${servicePath}, ${nowIso})
      `
    },

    async getLatestClickForMember(memberId) {
      const rows = await sql`
        SELECT * FROM referral_clicks
        WHERE member_id = ${memberId} AND service_path <> 'exness_demo'
        ORDER BY created_at DESC LIMIT 1
      `
      return rows[0] || null
    },

    async insertPostbackEvent(ev, nowIso) {
      const rows = await sql`
        INSERT INTO exness_postback_events (event_id, aff_client, click_id, event_type, amount_usd, currency, raw_json, received_at)
        VALUES (${ev.event_id}, ${ev.aff_client}, ${ev.click_id}, ${ev.event_type}, ${ev.amount_usd}, ${ev.currency}, ${JSON.stringify(ev.raw_json)}::jsonb, ${nowIso})
        ON CONFLICT (event_id) DO NOTHING
        RETURNING *
      `
      return { inserted: rows.length > 0, event: rows[0] || null }
    },

    async reserveClientDeposit(id, affClient) {
      // On concurrent submissions, at most one login may rely on customer-wide proof.
      const rows = await sql`
        INSERT INTO copier_client_deposit_claims (aff_client, copier_account_id)
        SELECT ${affClient}::text, a.id FROM copier_accounts a
        WHERE a.id = ${id} AND a.status IN ('pending_ib', 'pending_deposit', 'pending_verification')
          AND NOT EXISTS (SELECT 1 FROM copier_accounts b WHERE b.aff_client = ${affClient} AND b.id <> a.id)
        ON CONFLICT DO NOTHING RETURNING copier_account_id
      `
      if (rows.length) return true
      const match = await sql`SELECT 1 FROM copier_client_deposit_claims
        WHERE aff_client = ${affClient} AND copier_account_id = ${id}`
      return match.length === 1
    },

    async sumPostbackDeposits({ affClient }) {
      if (!affClient) return 0
      const rows = await sql`
        SELECT COALESCE(MAX(amount_usd), 0) AS max_dep,
          COALESCE(SUM(CASE WHEN event_type = 'deposit' THEN amount_usd ELSE 0 END), 0) AS sum_dep
        FROM exness_postback_events
        WHERE event_type IN ('deposit', 'aggregated_deposit') AND aff_client = ${affClient}
      `
      return Math.max(num(rows[0]?.max_dep, 0), num(rows[0]?.sum_dep, 0))
    },

    async listPendingAccountsByPostback({ affClient, clickId }) {
      if (!affClient && !clickId) return []
      if (affClient && clickId) {
        return sql`
          SELECT * FROM copier_accounts
          WHERE status IN ('pending_ib', 'pending_deposit', 'pending_verification')
            AND (aff_client = ${affClient} OR click_id = ${clickId})
        `
      }
      if (affClient) {
        return sql`
          SELECT * FROM copier_accounts
          WHERE status IN ('pending_ib', 'pending_deposit', 'pending_verification') AND aff_client = ${affClient}
        `
      }
      return sql`
        SELECT * FROM copier_accounts
        WHERE status IN ('pending_ib', 'pending_deposit', 'pending_verification') AND click_id = ${clickId}
      `
    },

    async getCopierAccountByLogin(exnessLogin) {
      const rows = await sql`SELECT * FROM copier_accounts WHERE exness_login = ${String(exnessLogin)} LIMIT 1`
      return rows[0] || null
    },

    async getCopierAccountById(id) {
      const rows = await sql`SELECT * FROM copier_accounts WHERE id = ${id} LIMIT 1`
      return rows[0] || null
    },

    async getCopierAccountByKeyHash(hash) {
      const rows = await sql`SELECT * FROM copier_accounts WHERE license_key_hash = ${hash} LIMIT 1`
      return rows[0] || null
    },

    async listCopierAccountsByMember(memberId) {
      return sql`SELECT * FROM copier_accounts WHERE member_id = ${memberId} ORDER BY created_at DESC`
    },

    async listCopierAccountsForRecheck(nowIso, limit = 25) {
      return sql`
        SELECT * FROM copier_accounts
        WHERE status IN ('pending_ib', 'pending_deposit', 'pending_verification')
          AND next_check_at IS NOT NULL
          AND next_check_at <= ${nowIso}
        ORDER BY next_check_at ASC
        LIMIT ${limit}
      `
    },

    async createOrGetCopierAccount({ memberId, exnessLogin, clickId, accountType, servicePath, nowIso }) {
      const existing = await sql`SELECT * FROM copier_accounts WHERE exness_login = ${String(exnessLogin)} LIMIT 1`
      if (existing[0]) return { row: existing[0], created: false }
      const rows = await sql`
        INSERT INTO copier_accounts (member_id, exness_login, click_id, account_type, service_path, status, created_at, updated_at, next_check_at)
        VALUES (${memberId}, ${String(exnessLogin)}, ${clickId ?? null}, ${accountType}, ${servicePath}, 'pending_verification', ${nowIso}, ${nowIso}, ${nowIso}::timestamptz + INTERVAL '5 minutes')
        ON CONFLICT (exness_login) DO NOTHING
        RETURNING *
      `
      if (!rows.length) return { row: await this.getCopierAccountByLogin(exnessLogin), created: false }
      return { row: rows[0], created: true }
    },

    async updateCopierAccount(id, patch, expected = null) {
      const cur = await this.getCopierAccountById(id)
      if (!cur) return null
      const m = { ...cur, ...patch }
      const reset = m.status !== 'active' || m.license_key_hash !== cur.license_key_hash ||
        !m.ib_verified || !m.min_deposit_verified || m.service_path !== 'mt5_vps_ea' || m.account_type !== 'cent'
      const rows = await sql`
        UPDATE copier_accounts SET
          aff_client = ${m.aff_client ?? null},
          click_id = ${m.click_id ?? null},
          account_type = ${m.account_type},
          service_path = ${m.service_path},
          ib_verified = ${Boolean(m.ib_verified)},
          ib_verified_at = ${m.ib_verified_at ?? null},
          api_deposit_usd = ${num(m.api_deposit_usd, 0)},
          postback_deposit_usd = ${num(m.postback_deposit_usd, 0)},
          min_deposit_verified = ${Boolean(m.min_deposit_verified)},
          status = ${m.status},
          license_key_hash = ${m.license_key_hash ?? null},
          signal_started_at = CASE WHEN ${reset} THEN NULL ELSE signal_started_at END,
          signal_revision = signal_revision + CASE WHEN ${reset} THEN 1 ELSE 0 END,
          key_hint = ${m.key_hint ?? null},
          key_issued_at = ${m.key_issued_at ?? null},
          expires_at = ${m.expires_at ?? null},
          last_seen_at = CASE WHEN ${Object.hasOwn(patch, 'last_seen_at')} THEN NULL ELSE last_seen_at END,
          ea_version = CASE WHEN ${Object.hasOwn(patch, 'ea_version')} THEN NULL ELSE ea_version END,
          verify_attempts = ${num(m.verify_attempts, 0)},
          last_checked_at = ${m.last_checked_at ?? null},
          next_check_at = ${m.next_check_at ?? null},
          last_verify_error = ${m.last_verify_error ?? null},
          updated_at = ${m.updated_at}
        WHERE id = ${id}
          AND status = ${(expected || cur).status}
          AND verify_attempts = ${(expected || cur).verify_attempts}
          AND license_key_hash IS NOT DISTINCT FROM ${(expected || cur).license_key_hash ?? null}
        RETURNING *
      `
      return rows[0] || null
    },

    async setSignalChoice(row, enable, nowIso, version) {
      const evidence = JSON.stringify({ terms_version: version, choice_version: 'signals-v1', enabled: enable })
      const rows = await sql`
        WITH changed AS (
          UPDATE copier_accounts SET signal_started_at = ${enable ? nowIso : null},
            signal_revision = signal_revision + 1, updated_at = ${nowIso}
          WHERE id = ${row.id} AND member_id = ${row.member_id}
            AND signal_revision = ${row.signal_revision}
            AND status = 'active' AND service_path = 'mt5_vps_ea' AND account_type = 'cent'
            AND license_key_hash = ${row.license_key_hash} AND ib_verified AND min_deposit_verified
            AND (expires_at IS NULL OR expires_at > ${nowIso})
          RETURNING *
        ), audit AS (
          INSERT INTO approval_audit_log (copier_account_id, actor, action, evidence_json, created_at)
          SELECT id, 'member', ${enable ? 'signal_start' : 'signal_pause'}, ${evidence}::jsonb, ${nowIso} FROM changed
        )
        SELECT * FROM changed
      `
      return rows[0] || null
    },

    async transitionVps(id, from, to, nowIso) {
      const rows = await sql`
        UPDATE copier_accounts SET vps_setup = ${to}, updated_at = ${nowIso}
        WHERE id = ${id} AND vps_setup IS NOT DISTINCT FROM ${from}
          AND status = 'active' AND service_path = 'mt5_vps_ea' AND account_type = 'cent'
          AND ib_verified AND min_deposit_verified AND (expires_at IS NULL OR expires_at > ${nowIso})
        RETURNING *
      `
      return rows[0] || null
    },

    async touchEaLastSeen(id, lastSeenAtIso, eaVersion, currentLastSeen, keyHash) {
      const prevMs = currentLastSeen ? Date.parse(iso(currentLastSeen)) : 0
      const nowMs = Date.parse(lastSeenAtIso)
      if (prevMs && nowMs - prevMs < THROTTLE_LAST_SEEN_MS) return false
      const rows = await sql`
        UPDATE copier_accounts SET last_seen_at = ${lastSeenAtIso}, ea_version = COALESCE(${eaVersion || null}, ea_version), updated_at = ${lastSeenAtIso}
        WHERE id = ${id} AND status = 'active' AND license_key_hash = ${keyHash}
        RETURNING id
      `
      return rows.length ? true : null
    },

    async logAudit({ copierAccountId, actor, action, evidenceJson, nowIso }) {
      await sql`
        INSERT INTO approval_audit_log (copier_account_id, actor, action, evidence_json, created_at)
        VALUES (${copierAccountId ?? null}, ${actor}, ${action}, ${JSON.stringify(evidenceJson || {})}::jsonb, ${nowIso})
      `
    },

    async insertSignal(sig, nowIso) {
      const rows = await sql`
        INSERT INTO copier_signals (seq_id, signal_id, event, provider, payload_json, ts_utc, created_at)
        VALUES (${sig.seq_id}, ${sig.signal_id}, ${sig.event}, ${sig.provider || null}, ${JSON.stringify(sig)}::jsonb, ${sig.ts_utc}, ${nowIso})
        ON CONFLICT DO NOTHING
        RETURNING seq_id
      `
      if (rows.length) return { inserted: true }
      // After a concurrent insert, read from a new snapshot. A key collision
      // with different data must not advance the sender's persistent cursor.
      const same = await sql`
        SELECT 1 FROM copier_signals WHERE seq_id = ${sig.seq_id} AND signal_id = ${sig.signal_id}
          AND payload_json = ${JSON.stringify(sig)}::jsonb
      `
      return { inserted: false, conflict: !same.length }
    },

    async signalBySeq(seq) {
      const [row] = await sql`SELECT payload_json FROM copier_signals WHERE seq_id = ${seq}`
      return typeof row?.payload_json === 'string' ? JSON.parse(row.payload_json) : row?.payload_json
    },
    async recordMasterFill(seq, ref, filled, confirmed) {
      const rows = await sql`
        INSERT INTO copier_master_fills (seq_id, fill_ref, filled_at, confirmed_at)
        VALUES (${seq}, ${ref}, ${filled}, ${confirmed})
        ON CONFLICT DO NOTHING RETURNING seq_id
      `
      if (rows.length) return { inserted: true }
      const same = await sql`SELECT 1 FROM copier_master_fills
          WHERE seq_id = ${seq} AND fill_ref = ${ref} AND filled_at = ${filled}`
      return { inserted: false, conflict: !same.length }
    },
    async listSignalsSince(sinceSeqId, limit = 50, openAfter = null, nowIso = null, accountId = null) {
      const rows = await sql`
        SELECT s.payload_json, f.seq_id IS NOT NULL AS master_filled FROM copier_signals s
        LEFT JOIN copier_master_fills f ON f.seq_id = s.seq_id
        LEFT JOIN LATERAL (
          SELECT o.seq_id FROM copier_signals o
          WHERE s.event IN ('MODIFY','REDUCE','CLOSE') AND o.event = 'OPEN'
            AND o.seq_id < s.seq_id AND o.provider = s.provider
            AND o.payload_json->>'demo_position_id' = s.payload_json->>'demo_position_id'
          ORDER BY o.seq_id LIMIT 1
        ) origin ON true
        WHERE s.seq_id > ${sinceSeqId}
          AND (s.event <> 'OPEN' OR (f.seq_id IS NOT NULL AND
               s.ts_utc BETWEEN ${openAfter}::timestamptz AND ${nowIso}::timestamptz))
          -- Ignore management of a skipped opening. Preserve pre-feed positions
          -- and dispatches claimed before the receipt requirement was installed.
          AND (origin.seq_id IS NULL
            OR EXISTS (SELECT 1 FROM copier_master_fills mf WHERE mf.seq_id = origin.seq_id)
            OR EXISTS (SELECT 1 FROM copier_delivery_claims c WHERE c.copier_account_id = ${accountId}
              AND c.delivery_key = 'open-' || (s.payload_json->>'demo_position_id')))
        ORDER BY s.seq_id ASC
        LIMIT ${limit}
      `
      return rows.map(r => ({ ...(typeof r.payload_json === 'string' ? JSON.parse(r.payload_json) : r.payload_json),
        master_filled: r.master_filled === true }))
    },

    // A read-only performance report must never refresh the trading heartbeat.
    async savePerformanceBasis(b, nowIso) {
      const { booked_cents, ...summary } = b
      const checked = new Date(b.checked_ms).toISOString()
      // Store one copy per change, never a full history every 30 seconds.
      // A summary references its exact curve within the same SQL statement.
      const curve = booked_cents ? JSON.stringify({ first_fill_ms: b.first_fill_ms, booked_cents }) : null
      await sql`
        WITH fresh AS (
          SELECT ${checked}::timestamptz AS stamp, ${curve}::jsonb AS series
          WHERE NOT EXISTS (
            SELECT 1 FROM telemetry_snapshots WHERE source = 'master_performance'
            AND updated_at >= ${checked}
          )
        ), prior AS (
          SELECT id, payload_json FROM telemetry_snapshots WHERE source = 'master_pnl_curve'
          ORDER BY updated_at DESC, id DESC LIMIT 1
        ), added AS (
          INSERT INTO telemetry_snapshots (source, payload_json, updated_at, created_at)
          SELECT 'master_pnl_curve', series, stamp, ${nowIso} FROM fresh
          WHERE series IS NOT NULL AND series IS DISTINCT FROM (SELECT payload_json FROM prior)
          RETURNING id
        )
        INSERT INTO telemetry_snapshots (source, payload_json, updated_at, created_at)
        SELECT 'master_performance', ${JSON.stringify(summary)}::jsonb ||
          CASE WHEN series IS NULL THEN '{}'::jsonb ELSE
            jsonb_build_object('curve_ref', COALESCE((SELECT id FROM added), (SELECT id FROM prior))) END,
          stamp, ${nowIso} FROM fresh
      `
    },
    async getPerformanceBasis() {
      const [row] = await sql`
        SELECT (p.payload_json - 'curve_ref') ||
          CASE WHEN c.id IS NULL THEN '{}'::jsonb ELSE
            jsonb_build_object('booked_cents', c.payload_json->'booked_cents') END AS payload_json
        FROM (
          SELECT payload_json FROM telemetry_snapshots WHERE source = 'master_performance'
          ORDER BY updated_at DESC, id DESC LIMIT 1
        ) p
        LEFT JOIN telemetry_snapshots c ON c.id = (p.payload_json->>'curve_ref')::bigint
          AND c.source = 'master_pnl_curve'
          AND c.payload_json->'first_fill_ms' = p.payload_json->'first_fill_ms'
      `
      const data = row?.payload_json
      return typeof data === 'string' ? JSON.parse(data) : data ?? null
    },

    async getLastVerifiedPerformance(firstFill, now) {
      // Search the same ledger only. Use the source/time index on both sides.
      // A new report can precede the matching heartbeat after a position closes.
      const [row] = await sql`
        SELECT (p.payload_json - 'curve_ref') ||
          CASE WHEN p.payload_json ? 'curve_ref' THEN
            jsonb_build_object('booked_cents', c.payload_json->'booked_cents')
            ELSE '{}'::jsonb END AS basis, witness.payload_json AS heartbeat
        FROM telemetry_snapshots p
        JOIN LATERAL (
          SELECT m.payload_json FROM telemetry_snapshots m
          WHERE m.source = 'master_live'
            AND m.updated_at > p.updated_at - interval '120 seconds'
            AND m.updated_at < p.updated_at + interval '120 seconds'
            AND m.updated_at <= ${new Date(now).toISOString()}
            AND m.payload_json @> '{"account_type":"cent","currency":"USC","copier_mode":"LIVE","performance_basis_ready":true,"entry_guard_ready":true}'::jsonb
            AND m.balance_usd * 100 = (p.payload_json->>'balance_cents')::numeric
            AND m.open_positions_count = (p.payload_json->>'open_count')::integer
            AND (m.open_positions_count > 0 OR m.equity_usd * 100 = (p.payload_json->>'equity_cents')::numeric)
          ORDER BY m.updated_at DESC LIMIT 1
        ) witness ON true
        LEFT JOIN telemetry_snapshots c ON c.id = (p.payload_json->>'curve_ref')::bigint
          AND c.source = 'master_pnl_curve'
          AND c.payload_json->'first_fill_ms' = p.payload_json->'first_fill_ms'
        WHERE p.source = 'master_performance' AND p.updated_at <= ${new Date(now).toISOString()}
          AND p.payload_json->>'first_fill_ms' = ${String(firstFill)}
          AND (NOT (p.payload_json ? 'curve_ref') OR c.id IS NOT NULL)
        ORDER BY p.updated_at DESC LIMIT 1
      `
      const parse = v => typeof v === 'string' ? JSON.parse(v) : v
      return row ? archivedPerformance(parse(row.heartbeat), parse(row.basis), now) : null
    },

    async saveTelemetry(tel, nowIso) {
      await sql`
        INSERT INTO telemetry_snapshots (source, payload_json, equity_usd, balance_usd, daily_pnl_pct, open_positions_count, updated_at, created_at)
        VALUES ('master_live', ${JSON.stringify(tel)}::jsonb, ${tel.equity_usd}, ${tel.balance_usd}, ${tel.daily_pnl_pct}, ${tel.open_positions_count}, ${tel.updated_utc}, ${nowIso})
      `
    },

    async getLatestTelemetry() {
      const rows = await sql`
        SELECT payload_json, updated_at FROM telemetry_snapshots
        WHERE source = 'master_live'
        ORDER BY updated_at DESC
        LIMIT 1
      `
      if (!rows[0]) return null
      return typeof rows[0].payload_json === 'string' ? JSON.parse(rows[0].payload_json) : rows[0].payload_json
    },

    async getTelemetryHistory(limit = 60) {
      const rows = await sql`
        SELECT equity_usd, daily_pnl_pct, updated_at,
               (payload_json->>'copier_mode' = 'LIVE' AND payload_json->>'account_type' = 'cent') AS is_live
        FROM telemetry_snapshots
        WHERE source = 'master_live'
        ORDER BY updated_at DESC
        LIMIT ${limit}
      `
      return rows.reverse().map((r) => ({
        is_live: r.is_live === true,
        equity_usd: num(r.equity_usd, 0),
        daily_pnl_pct: num(r.daily_pnl_pct, 0),
        updated_utc: iso(r.updated_at),
      }))
    },

    async getPublicStats(now = Date.now()) {
      const [mRow, sRow, tRow] = await Promise.all([
        sql`SELECT COUNT(DISTINCT member_id)::int AS active_members FROM copier_accounts
          WHERE status = 'active' AND account_type = 'cent' AND ib_verified AND min_deposit_verified
          AND (expires_at IS NULL OR expires_at > ${new Date(now).toISOString()})`,
        sql`SELECT COUNT(*)::int AS total_signals, MAX(ts_utc) AS last_signal_utc FROM copier_signals`,
        sql`SELECT MAX(updated_at) AS last_hub_utc FROM telemetry_snapshots WHERE source = 'master_live'`,
      ])
      return {
        active_members: num(mRow[0]?.active_members, 0),
        total_signals: num(sRow[0]?.total_signals, 0),
        last_signal_utc: iso(sRow[0]?.last_signal_utc),
        last_hub_utc: iso(tRow[0]?.last_hub_utc),
      }
    },

    async listAdminOverview() {
      const [accounts, postbacks] = await Promise.all([
        sql`
          SELECT a.*, m.email AS member_email
          FROM copier_accounts a
          JOIN members m ON m.id = a.member_id
          ORDER BY
            CASE WHEN a.status = 'active' AND a.vps_setup IN ('requested','assisting') THEN 0 ELSE 1 END,
            CASE WHEN a.status IN ('pending_verification', 'pending_deposit', 'pending_ib') THEN 0 ELSE 1 END,
            a.updated_at DESC
          LIMIT 200
        `,
        sql`SELECT event_id, aff_client, click_id, event_type, amount_usd, currency, received_at FROM exness_postback_events ORDER BY received_at DESC LIMIT 30`,
      ])
      return { accounts, postbacks }
    },

    async exportMembersCsvRows() {
      return sql`SELECT * FROM members ORDER BY created_at ASC`
    },

    async exportConsentCsvRows() {
      return sql`SELECT * FROM consent_events ORDER BY created_at ASC`
    },
  }
}

export function createMemoryRepo() {
  let seqMember = 1
  let seqOtp = 1
  let seqAcc = 1
  let seqConsent = 1
  let seqAudit = 1
  let seqTel = 1
  const members = []
  const consentEvents = []
  const otps = []
  const sessions = new Map()
  const clicks = []
  const clientClaims = new Map()
  const postbacks = []
  const accounts = []
  const audits = []
  const signals = new Map()
  const fills = new Map()
  const claimed = new Set()
  let performanceBasis = null
  const reports = []
  const telemetry = []
  const rates = new Map()

  return {
    ...memoryWaitlist(members, consentEvents, audits),
    async checkRateLimit(keyHash, limit, expiresAtIso) {
      const cur = rates.get(keyHash)
      if (!cur || Date.parse(cur.expires_at) <= Date.now()) {
        rates.set(keyHash, { count: 1, expires_at: expiresAtIso })
        return true
      }
      cur.count += 1
      return cur.count <= limit
    },
    async purgeExpired(nowIso) {
      const now = Date.parse(nowIso)
      for (const [k, v] of rates) if (Date.parse(v.expires_at) <= now) rates.delete(k)
      for (let i = otps.length - 1; i >= 0; i--) if (Date.parse(otps[i].expires_at) <= now || otps[i].consumed_at) otps.splice(i, 1)
      for (const [k, v] of sessions) if (Date.parse(v.expires_at) <= now) sessions.delete(k)
    },
    async createOtp(data) {
      const row = {
        id: seqOtp++,
        email: data.email,
        code_hash: data.codeHash,
        token_hash: data.tokenHash,
        signup_method: data.signupMethod,
        newsletter_opt_in: Boolean(data.newsletterOptIn),
        marketing_opt_in: Boolean(data.marketingOptIn),
        terms_version: data.termsVersion,
        attempts: 0,
        expires_at: data.expiresAtIso,
        consumed_at: null,
        created_at: new Date().toISOString(),
      }
      otps.push(row)
      return row
    },
    async findLatestOtpByEmail(email) {
      for (let i = otps.length - 1; i >= 0; i--) {
        if (otps[i].email === email && !otps[i].consumed_at) return otps[i]
      }
      return null
    },
    async findOtpByTokenHash(tokenHash) {
      return otps.find((o) => o.token_hash === tokenHash && !o.consumed_at) || null
    },
    async bumpOtpAttempts(id) {
      const row = otps.find((o) => o.id === id)
      if (!row) return 0
      row.attempts += 1
      return row.attempts
    },
    async consumeOtp(id, nowIso) {
      const row = otps.find((o) => o.id === id)
      if (!row || row.consumed_at || row.attempts >= 5 || Date.parse(row.expires_at) <= Date.parse(nowIso)) return false
      row.consumed_at = nowIso
      return true
    },
    async acceptMemberLogin({ email, termsVersion, nowIso }) {
      const row = members.find(m => m.email === email)
      if (!row) return null
      if (!row.accepted_at || row.terms_version !== termsVersion) row.accepted_at = nowIso
      Object.assign(row, { terms_accepted: true, terms_version: termsVersion, updated_at: nowIso })
      return { ...row }
    },
    async upsertMember(d) {
      let row = members.find((m) => m.email === d.email)
      if (row) {
        row.terms_accepted = row.terms_accepted || Boolean(d.termsAccepted)
        row.newsletter_opt_in = Boolean(d.newsletterOptIn)
        row.marketing_opt_in = Boolean(d.marketingOptIn)
        row.terms_version = d.termsVersion
        row.accepted_at = row.accepted_at || (d.termsAccepted ? d.nowIso : null)
        row.updated_at = d.nowIso
      } else {
        row = {
          id: seqMember++,
          email: d.email,
          signup_method: d.signupMethod,
          terms_accepted: Boolean(d.termsAccepted),
          newsletter_opt_in: Boolean(d.newsletterOptIn),
          marketing_opt_in: Boolean(d.marketingOptIn),
          terms_version: d.termsVersion,
          accepted_at: d.termsAccepted ? d.nowIso : null,
          created_at: d.nowIso,
          updated_at: d.nowIso,
        }
        members.push(row)
      }
      return { ...row }
    },
    async getMemberById(id) {
      const r = members.find((m) => m.id === id)
      return r ? { ...r } : null
    },
    async deleteMember(id) {
      this.deleteVpsRequest(id)
      const idx = members.findIndex((m) => m.id === id)
      if (idx >= 0) members.splice(idx, 1)
      for (const [k, v] of sessions) if (v.member_id === id) sessions.delete(k)
      for (const [uid, accountId] of clientClaims) {
        if (accounts.some(a => a.id === accountId && a.member_id === id)) clientClaims.delete(uid)
      }
      for (let i = accounts.length - 1; i >= 0; i--) if (accounts[i].member_id === id) accounts.splice(i, 1)
      for (let i = consentEvents.length - 1; i >= 0; i--) if (consentEvents[i].member_id === id) consentEvents.splice(i, 1)
    },
    async recordConsentEvent(d) {
      consentEvents.push({
        id: seqConsent++,
        member_id: d.memberId,
        email: d.email,
        signup_method: d.signupMethod,
        terms_accepted: Boolean(d.termsAccepted),
        newsletter_opt_in: Boolean(d.newsletterOptIn),
        marketing_opt_in: Boolean(d.marketingOptIn),
        terms_version: d.termsVersion,
        event: d.event,
        created_at: d.nowIso,
      })
    },
    async createSession({ id, memberId, expiresAtIso, nowIso }) {
      sessions.set(id, { id, member_id: memberId, expires_at: expiresAtIso, created_at: nowIso })
    },
    async getSessionMember(id, nowIso) {
      const s = sessions.get(id)
      if (!s || Date.parse(s.expires_at) <= Date.parse(nowIso)) return null
      const m = members.find((x) => x.id === s.member_id)
      return m ? { ...m, session_expires_at: s.expires_at } : null
    },
    async deleteSession(id) {
      sessions.delete(id)
    },
    async recordReferralClick({ clickId, memberId, partnerCode, servicePath, nowIso }) {
      clicks.push({ click_id: clickId, member_id: memberId ?? null, partner_code: partnerCode, service_path: servicePath, created_at: nowIso })
    },
    async getLatestClickForMember(memberId) {
      for (let i = clicks.length - 1; i >= 0; i--) {
        if (clicks[i].member_id === memberId && clicks[i].service_path !== 'exness_demo') return clicks[i]
      }
      return null
    },
    async insertPostbackEvent(ev, nowIso) {
      if (postbacks.some((p) => p.event_id === ev.event_id)) return { inserted: false, event: null }
      const row = { ...ev, received_at: nowIso }
      postbacks.push(row)
      return { inserted: true, event: row }
    },
    async reserveClientDeposit(id, affClient) {
      if (clientClaims.has(affClient)) return clientClaims.get(affClient) === id
      if ([...clientClaims.values()].includes(id) || accounts.some(a => a.aff_client === affClient && a.id !== id)) return false
      if (!accounts.some(a => a.id === id && a.status.startsWith('pending_'))) return false
      clientClaims.set(affClient, id)
      return true
    },
    async sumPostbackDeposits({ affClient }) {
      if (!affClient) return 0
      const matched = postbacks.filter((p) =>
        ['deposit', 'aggregated_deposit'].includes(p.event_type) &&
        p.aff_client === affClient,
      )
      const maxDep = matched.reduce((m, p) => Math.max(m, num(p.amount_usd, 0)), 0)
      const sumDep = matched.filter((p) => p.event_type === 'deposit').reduce((s, p) => s + num(p.amount_usd, 0), 0)
      return Math.max(maxDep, sumDep)
    },
    async listPendingAccountsByPostback({ affClient, clickId }) {
      if (!affClient && !clickId) return []
      return accounts
        .filter((a) =>
          ['pending_ib', 'pending_deposit', 'pending_verification'].includes(a.status) &&
          ((affClient && a.aff_client === affClient) || (clickId && a.click_id === clickId)),
        )
        .map((a) => ({ ...a }))
    },
    async getCopierAccountByLogin(login) {
      const r = accounts.find((a) => a.exness_login === String(login))
      return r ? { ...r } : null
    },
    async getCopierAccountById(id) {
      const r = accounts.find((a) => a.id === id)
      return r ? { ...r } : null
    },
    async getCopierAccountByKeyHash(hash) {
      const r = accounts.find((a) => a.license_key_hash === hash)
      return r ? { ...r } : null
    },
    async listCopierAccountsByMember(memberId) {
      return accounts.filter((a) => a.member_id === memberId).sort((a, b) => b.id - a.id).map((a) => ({ ...a }))
    },
    async listCopierAccountsForRecheck(nowIso, limit = 25) {
      const now = Date.parse(nowIso)
      return accounts
        .filter((a) => ['pending_ib', 'pending_deposit', 'pending_verification'].includes(a.status) && a.next_check_at && Date.parse(a.next_check_at) <= now)
        .slice(0, limit)
        .map((a) => ({ ...a }))
    },
    async createOrGetCopierAccount({ memberId, exnessLogin, clickId, accountType, servicePath, nowIso }) {
      const existing = accounts.find((a) => a.exness_login === String(exnessLogin))
      if (existing) return { row: { ...existing }, created: false }
      const row = {
        id: seqAcc++,
        member_id: memberId,
        exness_login: String(exnessLogin),
        aff_client: null,
        click_id: clickId ?? null,
        account_type: accountType,
        service_path: servicePath,
        ib_verified: false,
        ib_verified_at: null,
        api_deposit_usd: 0,
        postback_deposit_usd: 0,
        min_deposit_verified: false,
        status: 'pending_verification',
        license_key_hash: null,
        key_hint: null,
        key_issued_at: null,
        expires_at: null,
        last_seen_at: null,
        ea_version: null,
        verify_attempts: 0,
        last_checked_at: null,
        next_check_at: new Date(Date.parse(nowIso) + 300_000).toISOString(),
        last_verify_error: null,
        created_at: nowIso,
        updated_at: nowIso,
      }
      accounts.push(row)
      return { row: { ...row }, created: true }
    },
    async updateCopierAccount(id, patch, expected = null) {
      const row = accounts.find((a) => a.id === id)
      if (!row) return null
      if (expected && (row.status !== expected.status || row.verify_attempts !== expected.verify_attempts ||
        row.license_key_hash !== expected.license_key_hash)) return null
      const previousKey = row.license_key_hash
      Object.assign(row, patch)
      if (!canUseEa(row, Date.parse(row.updated_at)) || row.license_key_hash !== previousKey) {
        row.signal_started_at = null
        row.signal_revision = (row.signal_revision ?? 0) + 1
      }
      return { ...row }
    },
    async setSignalChoice(expected, enable, nowIso, version) {
      const row = accounts.find(a => a.id === expected.id && a.member_id === expected.member_id)
      if (!canUseEa(row, Date.parse(nowIso)) || !row.license_key_hash ||
        row.license_key_hash !== expected.license_key_hash || row.signal_revision !== expected.signal_revision) return null
      row.signal_started_at = enable ? nowIso : null
      row.signal_revision = (row.signal_revision ?? 0) + 1
      row.updated_at = nowIso
      await this.logAudit({ copierAccountId: row.id, actor: 'member', action: enable ? 'signal_start' : 'signal_pause',
        evidenceJson: { terms_version: version, choice_version: 'signals-v1', enabled: enable }, nowIso })
      return { ...row }
    },
    async transitionVps(id, from, to, nowIso) {
      const row = accounts.find(a => a.id === id)
      if (!row || (row.vps_setup ?? null) !== from || row.status !== 'active' || row.account_type !== 'cent' ||
        row.service_path !== 'mt5_vps_ea' || !row.ib_verified || !row.min_deposit_verified ||
        (row.expires_at && Date.parse(row.expires_at) <= Date.parse(nowIso))) return null
      row.vps_setup = to
      row.updated_at = nowIso
      return { ...row }
    },
    async touchEaLastSeen(id, lastSeenAtIso, eaVersion, currentLastSeen, keyHash) {
      const prevMs = currentLastSeen ? Date.parse(currentLastSeen) : 0
      const nowMs = Date.parse(lastSeenAtIso)
      if (prevMs && nowMs - prevMs < THROTTLE_LAST_SEEN_MS) return false
      const row = accounts.find((a) => a.id === id)
      if (!row || row.status !== 'active' || row.license_key_hash !== keyHash) return null
      row.last_seen_at = lastSeenAtIso
      if (eaVersion) row.ea_version = eaVersion
      row.updated_at = lastSeenAtIso
      return true
    },
    async logAudit({ copierAccountId, actor, action, evidenceJson, nowIso }) {
      audits.push({ id: seqAudit++, copier_account_id: copierAccountId ?? null, actor, action, evidence_json: evidenceJson || {}, created_at: nowIso })
    },
    reserveDeliveries: memoryDelivery(accounts, signals, fills, claimed),
    async signalBySeq(seq) { return signals.get(seq) },
    async recordMasterFill(seq, ref, filled) {
      for (const [id, existing] of fills) {
        if (id !== seq && existing.ref !== ref) continue
        return { inserted: false, conflict: id !== seq || existing.ref !== ref || existing.filled !== filled }
      }
      fills.set(seq, { ref, filled })
      return { inserted: true }
    },
    async insertSignal(sig, nowIso) {
      for (const existing of signals.values()) {
        if (existing.seq_id !== sig.seq_id && existing.signal_id !== sig.signal_id) continue
        const { _created_at, ...original } = existing
        return { inserted: false, conflict: !isDeepStrictEqual(original, sig) }
      }
      signals.set(sig.seq_id, { ...sig, _created_at: nowIso })
      return { inserted: true }
    },
    async listSignalsSince(sinceSeqId, limit = 50, openAfter = null, nowIso = null, accountId = null) {
      const ordered = [...signals.values()].sort((a, b) => a.seq_id - b.seq_id)
      return ordered.filter(s => {
        if (s.seq_id <= sinceSeqId) return false
        if (s.event === 'OPEN') return fills.has(s.seq_id) && s.ts_utc >= openAfter && s.ts_utc <= nowIso
        if (!['MODIFY','REDUCE','CLOSE'].includes(s.event)) return true
        const origin = ordered.find(o => o.event === 'OPEN' && o.seq_id < s.seq_id &&
          o.provider === s.provider && o.demo_position_id === s.demo_position_id)
        return !origin || fills.has(origin.seq_id) || claimed.has(accountId + '/open-' + s.demo_position_id)
      })
        .slice(0, limit)
        .map(s => ({ ...s, master_filled: fills.has(s.seq_id) }))
    },
    async savePerformanceBasis(b) {
      if (!performanceBasis || b.checked_ms > performanceBasis.checked_ms) {
        performanceBasis = { ...b }
        reports.unshift(performanceBasis)
      }
    },
    async getPerformanceBasis() { return performanceBasis },
    async getLastVerifiedPerformance(firstFill, now) {
      for (const report of reports) {
        if (report.first_fill_ms !== firstFill) continue
        for (const item of telemetry) {
          const verified = archivedPerformance(item.payload_json, report, now)
          if (verified) return verified
        }
      }
      return null
    },
    async saveTelemetry(tel, nowIso) {
      telemetry.push({ id: seqTel++, payload_json: tel, equity_usd: tel.equity_usd, daily_pnl_pct: tel.daily_pnl_pct, updated_at: tel.updated_utc, created_at: nowIso })
    },
    async getLatestTelemetry() {
      if (!telemetry.length) return null
      return [...telemetry].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0].payload_json
    },
    async getTelemetryHistory(limit = 60) {
      return [...telemetry]
        .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
        .slice(-limit)
        .map((t) => ({
          is_live: t.payload_json.copier_mode === 'LIVE' && t.payload_json.account_type === 'cent',
          equity_usd: t.equity_usd, daily_pnl_pct: t.daily_pnl_pct, updated_utc: t.updated_at,
        }))
    },
    async getPublicStats(now = Date.now()) {
      const last = telemetry.length ? [...telemetry].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0].updated_at : null
      return {
        active_members: new Set(accounts.filter(a => isApproved(a, now)).map(a => a.member_id)).size,
        total_signals: signals.size,
        last_signal_utc: [...signals.values()].map(s => s.ts_utc).sort().at(-1) || null,
        last_hub_utc: last,
      }
    },
    async listAdminOverview() {
      return {
        accounts: accounts.map((a) => ({ ...a, member_email: members.find((m) => m.id === a.member_id)?.email || '' })),
        postbacks: [...postbacks].reverse().slice(0, 30),
      }
    },
    async exportMembersCsvRows() {
      return members.map((m) => ({ ...m }))
    },
    async exportConsentCsvRows() {
      return consentEvents.map((e) => ({ ...e }))
    },
    _debug: { members, consentEvents, otps, accounts, audits, postbacks, signals, telemetry },
  }
}

let cachedPgRepo
export function getRepo() {
  if (!cachedPgRepo) cachedPgRepo = createPostgresRepo()
  return cachedPgRepo
}
