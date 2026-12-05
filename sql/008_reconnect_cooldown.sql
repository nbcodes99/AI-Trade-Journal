-- 008: one window per account per 24 hours. When a window ends the account disconnects, and Reconnect opens again after reconnect_available_at.

ALTER TABLE broker_connections ADD COLUMN IF NOT EXISTS reconnect_available_at TIMESTAMPTZ;

-- Accounts the old code left connected without a running window are disconnected now.
UPDATE broker_connections
SET is_active = false, sync_status = 'disconnected', sync_lock_until = NULL
WHERE is_active = true AND deploy_state = 'undeployed' AND last_window_ended_at IS NOT NULL;

-- Disconnected accounts keep waiting until 24 hours after their last real window started. Failed starts do not count.
UPDATE broker_connections c
SET reconnect_available_at = lw.started + interval '24 hours'
FROM (
  SELECT connection_id, max(deployed_at) AS started
  FROM metaapi_usage
  WHERE connection_id IS NOT NULL
    AND coalesce(close_reason, '') NOT IN ('deploy_failed', 'connect_failed', 'external')
  GROUP BY connection_id
) lw
WHERE lw.connection_id = c.id
  AND c.is_active = false
  AND c.reconnect_available_at IS NULL
  AND lw.started + interval '24 hours' > now();
