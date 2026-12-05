-- 005: MetaApi accounts are deployed only while they are needed, and every deployment is logged.
--
-- broker_connections gets the lifecycle state the app needs to decide "deploy / sync / undeploy":
--   deploy_state          undeployed | deploying | deployed
--   deployed_at           when the current deployment started (this is when MetaApi starts billing)
--   window_ends_at        when the current deployment must be undeployed
--   last_window_ended_at  when the last deployment ended
--   current_usage_id      the open row in metaapi_usage
--   sync_cursor           start time of the last successful sync (next sync only asks for trades after it)
--   sync_lock_until       one sync per connection at a time
--   last_seen_at          last time the owner opened Glint (inactive users are not synced in the background)
--   next_attempt_at       backoff after failures
--   consecutive_failures  paused automatically after repeated failures
--   meta_region           MetaApi region, so we stop probing five regions on every call

ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS deploy_state TEXT NOT NULL DEFAULT 'undeployed';
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS deployed_at TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS window_ends_at TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS last_window_ended_at TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS current_usage_id UUID;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS sync_cursor TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS sync_lock_until TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS consecutive_failures INT NOT NULL DEFAULT 0;
ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS meta_region TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'broker_connections_deploy_state_check'
  ) THEN
    ALTER TABLE broker_connections
      ADD CONSTRAINT broker_connections_deploy_state_check
      CHECK (deploy_state IN ('undeployed', 'deploying', 'deployed'));
  END IF;
END $$;

-- Connections that already finished their first import keep their place: the next sync starts from there.
UPDATE broker_connections
SET sync_cursor = last_synced_at
WHERE sync_cursor IS NULL AND history_synced IS TRUE AND last_synced_at IS NOT NULL;

UPDATE broker_connections SET last_seen_at = now() WHERE last_seen_at IS NULL AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS broker_connections_deploy_idx ON broker_connections (deploy_state) WHERE deploy_state <> 'undeployed';

-- One row per deployment. This is the cost log.
CREATE TABLE IF NOT EXISTS metaapi_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID REFERENCES broker_connections (id) ON DELETE SET NULL,
  user_id UUID,
  meta_account_id TEXT,
  broker TEXT,
  account_login TEXT,
  trigger TEXT NOT NULL,
  deployed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  window_ends_at TIMESTAMPTZ,
  first_ready_at TIMESTAMPTZ,
  undeployed_at TIMESTAMPTZ,
  close_reason TEXT,
  deployed_seconds INT,
  billed_hours NUMERIC(10, 2),
  est_cost_usd NUMERIC(10, 4),
  syncs INT NOT NULL DEFAULT 0,
  trades_imported INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS metaapi_usage_connection_idx ON metaapi_usage (connection_id, deployed_at DESC);
CREATE INDEX IF NOT EXISTS metaapi_usage_user_idx ON metaapi_usage (user_id, deployed_at DESC);
CREATE INDEX IF NOT EXISTS metaapi_usage_open_idx ON metaapi_usage (undeployed_at) WHERE undeployed_at IS NULL;

ALTER TABLE metaapi_usage ENABLE ROW LEVEL SECURITY;

-- Atomic per-connection lock. Returns true when this caller now owns the sync.
CREATE OR REPLACE FUNCTION acquire_sync_lock(p_connection_id UUID, p_seconds INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE broker_connections
  SET sync_lock_until = now() + make_interval(secs => p_seconds)
  WHERE id = p_connection_id
    AND (sync_lock_until IS NULL OR sync_lock_until < now());
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION release_sync_lock(p_connection_id UUID)
RETURNS VOID
LANGUAGE sql
AS $$
  UPDATE broker_connections SET sync_lock_until = NULL WHERE id = p_connection_id;
$$;

-- Closes a deployment row once. Billing model: a deployment is billed for at least p_min_billed_hours,
-- and for the real time when it ran longer. Safe to call twice.
CREATE OR REPLACE FUNCTION close_usage(
  p_usage_id UUID,
  p_reason TEXT,
  p_min_billed_hours NUMERIC,
  p_hourly_rate NUMERIC
) RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_secs INT;
  v_billed NUMERIC;
BEGIN
  SELECT greatest(0, extract(epoch FROM (now() - deployed_at))::int)
  INTO v_secs
  FROM metaapi_usage
  WHERE id = p_usage_id AND undeployed_at IS NULL;

  IF v_secs IS NULL THEN
    RETURN;
  END IF;

  v_billed := greatest(p_min_billed_hours, v_secs / 3600.0);

  UPDATE metaapi_usage
  SET undeployed_at = now(),
      close_reason = p_reason,
      deployed_seconds = v_secs,
      billed_hours = round(v_billed, 2),
      est_cost_usd = round(v_billed * p_hourly_rate, 4)
  WHERE id = p_usage_id;
END $$;

CREATE OR REPLACE FUNCTION bump_usage(p_usage_id UUID, p_syncs INT, p_trades INT, p_ready BOOLEAN)
RETURNS VOID
LANGUAGE sql
AS $$
  UPDATE metaapi_usage
  SET syncs = syncs + p_syncs,
      trades_imported = trades_imported + p_trades,
      first_ready_at = CASE WHEN p_ready AND first_ready_at IS NULL THEN now() ELSE first_ready_at END
  WHERE id = p_usage_id;
$$;

-- Cost per connected account, last 30 days. Open deployments count their running time but no cost yet.
CREATE OR REPLACE VIEW metaapi_cost_by_account AS
SELECT
  coalesce(u.connection_id::text, u.meta_account_id) AS account_key,
  max(u.user_id::text) AS user_id,
  max(u.broker) AS broker,
  max(u.account_login) AS account_login,
  count(*) AS deployments,
  count(*) FILTER (WHERE u.undeployed_at IS NULL) AS open_deployments,
  round(sum(coalesce(u.deployed_seconds, extract(epoch FROM (now() - u.deployed_at))::int) / 3600.0), 2) AS deployed_hours,
  round(coalesce(sum(u.billed_hours), 0), 2) AS billed_hours,
  round(coalesce(sum(u.est_cost_usd), 0), 4) AS est_cost_usd,
  sum(u.syncs) AS syncs,
  sum(u.trades_imported) AS trades_imported,
  max(u.deployed_at) AS last_deployed_at
FROM metaapi_usage u
WHERE u.deployed_at > now() - interval '30 days'
GROUP BY coalesce(u.connection_id::text, u.meta_account_id);

CREATE OR REPLACE VIEW metaapi_cost_daily AS
SELECT
  (u.deployed_at AT TIME ZONE 'UTC')::date AS day,
  count(*) AS deployments,
  count(DISTINCT coalesce(u.connection_id::text, u.meta_account_id)) AS accounts,
  round(sum(coalesce(u.deployed_seconds, extract(epoch FROM (now() - u.deployed_at))::int) / 3600.0), 2) AS deployed_hours,
  round(coalesce(sum(u.billed_hours), 0), 2) AS billed_hours,
  round(coalesce(sum(u.est_cost_usd), 0), 4) AS est_cost_usd,
  sum(u.trades_imported) AS trades_imported
FROM metaapi_usage u
GROUP BY (u.deployed_at AT TIME ZONE 'UTC')::date;

DO $$
DECLARE
  fn TEXT;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'acquire_sync_lock(uuid, integer)',
    'release_sync_lock(uuid)',
    'close_usage(uuid, text, numeric, numeric)',
    'bump_usage(uuid, integer, integer, boolean)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON metaapi_usage FROM authenticated;
    REVOKE ALL ON metaapi_cost_by_account FROM authenticated;
    REVOKE ALL ON metaapi_cost_daily FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON metaapi_usage FROM anon;
    REVOKE ALL ON metaapi_cost_by_account FROM anon;
    REVOKE ALL ON metaapi_cost_daily FROM anon;
  END IF;
END $$;
