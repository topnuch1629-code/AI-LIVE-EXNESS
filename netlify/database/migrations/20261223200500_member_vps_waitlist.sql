-- Member-level expression of interest. There is no VPS login or trading credential here.
CREATE TABLE IF NOT EXISTS vps_waitlist (
  id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('waiting','scheduled','withdrawn','completed')),
  batch_no INTEGER CHECK (batch_no BETWEEN 1 AND 999999),
  requested_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CHECK ((state IN ('scheduled','completed')) = (batch_no IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS vps_waitlist_one_request
  ON vps_waitlist (member_id) WHERE state <> 'withdrawn';
CREATE INDEX IF NOT EXISTS vps_waitlist_state_id ON vps_waitlist (state, id);
