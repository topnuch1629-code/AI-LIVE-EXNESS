-- AI Arena Live (v2.0) — Initial Postgres Schema
-- Supports Email Magic Link/OTP auth, consent audit (matching members.csv / consent-history.csv),
-- 3-layer Auto-Approve (Exness Partnership API + Global Postbacks + Fallback Queue),
-- Cloud Signal Relay, Master Live telemetry history, and rate limits.

CREATE TABLE IF NOT EXISTS members (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  signup_method TEXT NOT NULL DEFAULT 'email_otp',
  terms_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  newsletter_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  terms_version TEXT NOT NULL DEFAULT '2026-12-v1',
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS consent_events (
  id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  signup_method TEXT NOT NULL,
  terms_accepted BOOLEAN NOT NULL,
  newsletter_opt_in BOOLEAN NOT NULL,
  marketing_opt_in BOOLEAN NOT NULL,
  terms_version TEXT NOT NULL,
  event TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_consent_events_member ON consent_events(member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_otps (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  signup_method TEXT NOT NULL DEFAULT 'email_otp',
  newsletter_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  terms_version TEXT NOT NULL DEFAULT '2026-12-v1',
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_otps_email ON auth_otps(email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_otps_expires ON auth_otps(expires_at);

CREATE TABLE IF NOT EXISTS member_sessions (
  id TEXT PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_member_sessions_member ON member_sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_member_sessions_expires ON member_sessions(expires_at);

CREATE TABLE IF NOT EXISTS referral_clicks (
  click_id TEXT PRIMARY KEY,
  member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
  partner_code TEXT NOT NULL,
  service_path TEXT NOT NULL DEFAULT 'mt5_vps_ea',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_clicks_member ON referral_clicks(member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exness_postback_events (
  event_id TEXT PRIMARY KEY,
  aff_client TEXT,
  click_id TEXT,
  event_type TEXT NOT NULL,
  amount_usd NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  raw_json JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_postback_aff_client ON exness_postback_events(aff_client);
CREATE INDEX IF NOT EXISTS idx_postback_click_id ON exness_postback_events(click_id);

CREATE TABLE IF NOT EXISTS copier_accounts (
  id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  exness_login TEXT NOT NULL UNIQUE,
  aff_client TEXT,
  click_id TEXT,
  account_type TEXT NOT NULL DEFAULT 'cent',
  service_path TEXT NOT NULL DEFAULT 'mt5_vps_ea',
  ib_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ib_verified_at TIMESTAMPTZ,
  api_deposit_usd NUMERIC(14,2) NOT NULL DEFAULT 0,
  postback_deposit_usd NUMERIC(14,2) NOT NULL DEFAULT 0,
  min_deposit_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_verification',
  license_key_hash TEXT UNIQUE,
  key_hint TEXT,
  key_issued_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  ea_version TEXT,
  verify_attempts INTEGER NOT NULL DEFAULT 0,
  last_checked_at TIMESTAMPTZ,
  next_check_at TIMESTAMPTZ,
  last_verify_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_copier_status CHECK (
    status IN ('pending_ib', 'pending_deposit', 'pending_verification', 'active', 'suspended', 'declined')
  ),
  CONSTRAINT chk_service_path CHECK (
    service_path IN ('mt5_vps_ea', 'exness_copy')
  )
);
CREATE INDEX IF NOT EXISTS idx_copier_accounts_member ON copier_accounts(member_id);
CREATE INDEX IF NOT EXISTS idx_copier_accounts_recheck ON copier_accounts(status, next_check_at);
CREATE INDEX IF NOT EXISTS idx_copier_accounts_aff_client ON copier_accounts(aff_client);

CREATE TABLE IF NOT EXISTS approval_audit_log (
  id BIGSERIAL PRIMARY KEY,
  copier_account_id BIGINT REFERENCES copier_accounts(id) ON DELETE SET NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_account ON approval_audit_log(copier_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS copier_signals (
  seq_id BIGINT PRIMARY KEY,
  signal_id TEXT NOT NULL UNIQUE,
  event TEXT NOT NULL,
  provider TEXT,
  payload_json JSONB NOT NULL,
  ts_utc TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_copier_signals_ts ON copier_signals(ts_utc DESC);

CREATE TABLE IF NOT EXISTS telemetry_snapshots (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'master_live',
  payload_json JSONB NOT NULL,
  equity_usd NUMERIC(14,2),
  balance_usd NUMERIC(14,2),
  daily_pnl_pct NUMERIC(8,3),
  open_positions_count INTEGER,
  updated_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_telemetry_source_updated ON telemetry_snapshots(source, updated_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  key_hash TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at);
