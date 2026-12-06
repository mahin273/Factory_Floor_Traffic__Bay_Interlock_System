-- time columns are epoch milliseconds (BIGINT) so the engine's `now` maps 1:1

CREATE TABLE IF NOT EXISTS junctions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  config JSONB NOT NULL,
  mode TEXT NOT NULL,
  stage TEXT NOT NULL,
  active_phase TEXT NOT NULL,
  target_phase TEXT,
  stage_confirmed BOOLEAN NOT NULL DEFAULT false,
  stage_started_at BIGINT,
  stage_deadline_at BIGINT,
  desired JSONB NOT NULL,
  actual JSONB,
  pending_command JSONB,
  controller TEXT NOT NULL DEFAULT 'UNKNOWN',
  manual JSONB,
  emergency JSONB,
  degraded_reason TEXT,
  last_timed_out_cmd_id TEXT,
  last_green JSONB NOT NULL DEFAULT '{}',
  version BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  junction_id TEXT NOT NULL REFERENCES junctions(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  direction TEXT NOT NULL,
  arrived_seq BIGINT,
  arrived_at BIGINT,
  cleared_seq BIGINT NOT NULL DEFAULT -1,
  PRIMARY KEY (junction_id, vehicle_id)
);

CREATE INDEX IF NOT EXISTS vehicles_queued
  ON vehicles (junction_id, direction)
  WHERE arrived_seq IS NOT NULL AND arrived_seq > cleared_seq;

CREATE TABLE IF NOT EXISTS telemetry_events (
  event_id TEXT PRIMARY KEY,
  junction_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  direction TEXT NOT NULL,
  sequence_no BIGINT NOT NULL,
  event_ts TIMESTAMPTZ NOT NULL,
  received_at BIGINT NOT NULL,
  outcome TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_commands (
  command_id TEXT PRIMARY KEY,
  junction_id TEXT NOT NULL,
  response JSONB NOT NULL,
  at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  junction_id TEXT NOT NULL,
  ts BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  ref_id TEXT,
  cause_id TEXT,
  direction TEXT,
  vehicle_type TEXT,
  mode_before TEXT,
  mode_after TEXT,
  stage TEXT,
  actor TEXT,
  result TEXT NOT NULL,
  payload JSONB
);

CREATE INDEX IF NOT EXISTS audit_j_id ON audit_log (junction_id, id DESC);
CREATE INDEX IF NOT EXISTS audit_j_type ON audit_log (junction_id, event_type, id DESC);
CREATE INDEX IF NOT EXISTS audit_ref ON audit_log (junction_id, ref_id text_pattern_ops);

CREATE OR REPLACE FUNCTION audit_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;

DROP TRIGGER IF EXISTS audit_no_mod ON audit_log;
CREATE TRIGGER audit_no_mod BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_immutable();
