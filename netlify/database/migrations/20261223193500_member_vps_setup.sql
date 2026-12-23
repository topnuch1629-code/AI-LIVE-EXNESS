-- Optional setup assistance only. No passwords, access credentials or server billing.
ALTER TABLE copier_accounts ADD COLUMN IF NOT EXISTS vps_setup TEXT
  CHECK (vps_setup IN ('requested', 'assisting', 'completed'));

-- A customer-level deposit has no MT5 login. Never reuse it for a second login.
CREATE TABLE IF NOT EXISTS copier_client_deposit_claims (
  aff_client TEXT PRIMARY KEY,
  copier_account_id BIGINT NOT NULL UNIQUE REFERENCES copier_accounts(id) ON DELETE CASCADE
);
