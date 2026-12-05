ALTER TABLE trades ADD COLUMN IF NOT EXISTS journal_group_id UUID;

CREATE INDEX IF NOT EXISTS trades_journal_group_idx
ON trades (user_id, journal_group_id);

CREATE INDEX IF NOT EXISTS trades_group_match_idx
ON trades (user_id, broker_connection_id, asset, opened_at)
WHERE source = 'broker_sync';

CREATE OR REPLACE FUNCTION link_journal_groups(
  p_user_id UUID,
  p_window_seconds INT DEFAULT 600,
  p_entry_tolerance NUMERIC DEFAULT 0.0002
) RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  r RECORD;
  v_gid UUID;
  src RECORD;
  linked INT := 0;
BEGIN
  FOR r IN
    SELECT id, broker_connection_id, asset, trade_type, entry, opened_at, created_at
    FROM trades
    WHERE user_id = p_user_id
      AND source = 'broker_sync'
      AND journal_group_id IS NULL
    ORDER BY broker_connection_id, asset, trade_type, opened_at NULLS LAST, created_at
  LOOP
    v_gid := NULL;

    IF r.opened_at IS NOT NULL AND r.entry IS NOT NULL AND r.asset IS NOT NULL THEN
      SELECT g.gid INTO v_gid
      FROM (
        SELECT DISTINCT ON (t.journal_group_id)
          t.journal_group_id AS gid,
          t.opened_at AS a_open,
          t.entry AS a_entry
        FROM trades t
        WHERE t.user_id = p_user_id
          AND t.journal_group_id IN (
            SELECT x.journal_group_id
            FROM trades x
            WHERE x.user_id = p_user_id
              AND x.source = 'broker_sync'
              AND x.broker_connection_id IS NOT DISTINCT FROM r.broker_connection_id
              AND x.asset = r.asset
              AND x.trade_type = r.trade_type
              AND x.journal_group_id IS NOT NULL
              AND x.opened_at BETWEEN r.opened_at - make_interval(secs => p_window_seconds)
                                  AND r.opened_at + make_interval(secs => p_window_seconds)
          )
        ORDER BY t.journal_group_id, t.opened_at
      ) g
      WHERE abs(extract(epoch FROM g.a_open - r.opened_at)) <= p_window_seconds
        AND abs(g.a_entry - r.entry) <= p_entry_tolerance * abs(g.a_entry)
      ORDER BY abs(extract(epoch FROM g.a_open - r.opened_at))
      LIMIT 1;
    END IF;

    IF v_gid IS NOT NULL THEN
      UPDATE trades SET journal_group_id = v_gid WHERE id = r.id;
      linked := linked + 1;

      SELECT * INTO src
      FROM trades
      WHERE user_id = p_user_id
        AND journal_group_id = v_gid
        AND journal_status = 'complete'
        AND id <> r.id
      ORDER BY journal_completed_at DESC NULLS LAST
      LIMIT 1;

      IF FOUND THEN
        UPDATE trades
        SET strategy = src.strategy,
            emotions = src.emotions,
            emotion = src.emotion,
            confidence_level = src.confidence_level,
            plan_adherence = src.plan_adherence,
            execution_rating = src.execution_rating,
            notes = src.notes,
            screenshot_url = src.screenshot_url,
            journal_status = 'complete'
        WHERE id = r.id AND journal_status = 'incomplete';
      END IF;
    ELSE
      UPDATE trades SET journal_group_id = r.id WHERE id = r.id;
    END IF;
  END LOOP;

  RETURN linked;
END;
$$;

CREATE OR REPLACE FUNCTION incomplete_journals(p_limit INT DEFAULT 30)
RETURNS TABLE (
  group_id UUID,
  lead_id UUID,
  asset TEXT,
  trade_type TEXT,
  positions INT,
  total_volume NUMERIC,
  total_pnl NUMERIC,
  opened_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  total_groups BIGINT
)
LANGUAGE sql
STABLE
AS $$
  WITH g AS (
    SELECT
      COALESCE(t.journal_group_id, t.id) AS gid,
      (array_agg(t.id ORDER BY t.opened_at NULLS LAST, t.created_at))[1] AS lead_id,
      max(t.asset)::TEXT AS asset,
      max(t.trade_type)::TEXT AS trade_type,
      count(*)::INT AS positions,
      COALESCE(sum(t.position_size), 0)::NUMERIC AS total_volume,
      COALESCE(sum(t.pnl), 0)::NUMERIC AS total_pnl,
      min(t.opened_at) AS opened_at,
      max(t.closed_at) AS closed_at,
      max(t.created_at) AS created_at
    FROM trades t
    WHERE t.user_id = auth.uid()
      AND t.journal_status = 'incomplete'
    GROUP BY COALESCE(t.journal_group_id, t.id)
  )
  SELECT g.gid, g.lead_id, g.asset, g.trade_type, g.positions, g.total_volume, g.total_pnl,
         g.opened_at, g.closed_at, count(*) OVER ()
  FROM g
  ORDER BY g.closed_at DESC NULLS LAST, g.created_at DESC
  LIMIT p_limit;
$$;

CREATE OR REPLACE FUNCTION split_journal_group(p_group_id UUID)
RETURNS INT
LANGUAGE sql
AS $$
  WITH u AS (
    UPDATE trades
    SET journal_group_id = gen_random_uuid()
    WHERE user_id = auth.uid()
      AND journal_group_id = p_group_id
      AND journal_status = 'incomplete'
    RETURNING 1
  )
  SELECT count(*)::INT FROM u;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION incomplete_journals(INT) TO authenticated;
    GRANT EXECUTE ON FUNCTION split_journal_group(UUID) TO authenticated;
    REVOKE EXECUTE ON FUNCTION link_journal_groups(UUID, INT, NUMERIC) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION link_journal_groups(UUID, INT, NUMERIC) FROM anon;
    REVOKE EXECUTE ON FUNCTION incomplete_journals(INT) FROM anon;
    REVOKE EXECUTE ON FUNCTION split_journal_group(UUID) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION link_journal_groups(UUID, INT, NUMERIC) TO service_role;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION link_journal_groups(UUID, INT, NUMERIC) FROM PUBLIC;

SELECT link_journal_groups(u.user_id)
FROM (SELECT DISTINCT user_id FROM trades WHERE source = 'broker_sync') u;
