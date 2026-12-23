-- Existing and new accounts start with no permission for new positions.
ALTER TABLE copier_accounts ADD COLUMN IF NOT EXISTS signal_started_at TIMESTAMPTZ;
ALTER TABLE copier_accounts ADD COLUMN IF NOT EXISTS signal_revision INTEGER NOT NULL DEFAULT 0;
