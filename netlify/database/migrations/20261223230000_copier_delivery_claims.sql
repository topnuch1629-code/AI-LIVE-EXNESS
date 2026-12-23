-- A claim records a dispatch decision, never broker execution. Keep it across
-- key changes, reconnects and member pause/resume. Do not reset on deploy.
CREATE TABLE IF NOT EXISTS copier_delivery_claims (
  copier_account_id BIGINT NOT NULL REFERENCES copier_accounts(id) ON DELETE CASCADE,
  delivery_key TEXT NOT NULL,
  seq_id BIGINT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (copier_account_id, delivery_key),
  UNIQUE (copier_account_id, seq_id)
);

-- The current EA maps by source position ID, even across providers.
CREATE INDEX IF NOT EXISTS copier_signal_position_history
  ON copier_signals ((payload_json->>'demo_position_id'), seq_id)
  WHERE event IN ('OPEN','REDUCE','CLOSE');
