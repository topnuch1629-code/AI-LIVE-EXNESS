-- Private receipts only. Existing hub instructions have no proof and are never backfilled.
CREATE TABLE copier_master_fills (
  seq_id BIGINT PRIMARY KEY REFERENCES copier_signals(seq_id),
  fill_ref TEXT NOT NULL UNIQUE CHECK (fill_ref ~ '^[0-9a-f]{64}$'),
  filled_at TIMESTAMPTZ NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL CHECK (confirmed_at >= filled_at)
);
