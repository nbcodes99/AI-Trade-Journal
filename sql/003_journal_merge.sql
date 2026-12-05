CREATE OR REPLACE FUNCTION journal_merge_candidates(
  p_trade_id UUID,
  p_window_hours INT DEFAULT 24
)
RETURNS TABLE (
  group_id UUID,
  lead_id UUID,
  positions INT,
  total_volume NUMERIC,
  total_pnl NUMERIC,
  entry NUMERIC,
  opened_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
AS $$
  WITH me AS (
    SELECT id, asset, trade_type, opened_at,
           COALESCE(journal_group_id, id) AS gid
    FROM trades
    WHERE id = p_trade_id
      AND user_id = auth.uid()
      AND source = 'broker_sync'
      AND journal_status = 'incomplete'
  )
  SELECT
    COALESCE(t.journal_group_id, t.id),
    (array_agg(t.id ORDER BY t.opened_at NULLS LAST, t.created_at))[1],
    count(*)::INT,
    COALESCE(sum(t.position_size), 0)::NUMERIC,
    COALESCE(sum(t.pnl), 0)::NUMERIC,
    (array_agg(t.entry ORDER BY t.opened_at NULLS LAST, t.created_at))[1]::NUMERIC,
    min(t.opened_at),
    max(t.closed_at)
  FROM trades t
  CROSS JOIN me
  WHERE t.user_id = auth.uid()
    AND t.source = 'broker_sync'
    AND t.journal_status = 'incomplete'
    AND t.asset = me.asset
    AND t.trade_type = me.trade_type
    AND COALESCE(t.journal_group_id, t.id) <> me.gid
    AND t.opened_at BETWEEN me.opened_at - make_interval(hours => p_window_hours)
                        AND me.opened_at + make_interval(hours => p_window_hours)
  GROUP BY COALESCE(t.journal_group_id, t.id), me.opened_at
  ORDER BY min(abs(extract(epoch FROM t.opened_at - me.opened_at)))
  LIMIT 20;
$$;

CREATE OR REPLACE FUNCTION merge_journal_groups(p_trade_ids UUID[])
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  v_wanted INT;
  v_found INT;
  v_kinds INT;
  v_target UUID;
BEGIN
  SELECT count(*) INTO v_wanted FROM (SELECT DISTINCT unnest(p_trade_ids)) x;

  IF v_wanted < 2 THEN
    RAISE EXCEPTION 'merge_invalid: pick at least two positions';
  END IF;

  SELECT count(*), count(DISTINCT t.asset || '|' || t.trade_type)
  INTO v_found, v_kinds
  FROM trades t
  WHERE t.id = ANY (p_trade_ids)
    AND t.user_id = auth.uid()
    AND t.source = 'broker_sync'
    AND t.journal_status = 'incomplete';

  IF v_found <> v_wanted THEN
    RAISE EXCEPTION 'merge_invalid: some trades are missing or already journaled';
  END IF;

  IF v_kinds > 1 THEN
    RAISE EXCEPTION 'merge_invalid: trades must share the same pair and direction';
  END IF;

  SELECT COALESCE(journal_group_id, id) INTO v_target
  FROM trades
  WHERE id = p_trade_ids[1] AND user_id = auth.uid();

  UPDATE trades
  SET journal_group_id = v_target
  WHERE user_id = auth.uid()
    AND journal_status = 'incomplete'
    AND (
      id = ANY (p_trade_ids)
      OR journal_group_id IN (
        SELECT s.journal_group_id FROM trades s
        WHERE s.id = ANY (p_trade_ids) AND s.journal_group_id IS NOT NULL
      )
    );

  RETURN v_target;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION journal_merge_candidates(UUID, INT) TO authenticated;
    GRANT EXECUTE ON FUNCTION merge_journal_groups(UUID[]) TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION journal_merge_candidates(UUID, INT) FROM anon;
    REVOKE EXECUTE ON FUNCTION merge_journal_groups(UUID[]) FROM anon;
  END IF;
END $$;
