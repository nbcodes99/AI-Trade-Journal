-- 004: never import a trade that is already in the journal.
--
-- Sync already skips positions whose key (broker:login:positionId) is in broker_trade_ids.
-- That is not enough on its own:
--   * deleting a broker connection cascaded and wiped its keys, so the next connect re-imported everything
--   * a trade logged by hand has no key at all
--   * trades imported before broker_trade_ids existed have no key
--   * the same account connected under a different broker tile gets a different key
-- claim_synced_trades() closes those gaps. For each candidate position it looks for a trade that
-- is already in the user's journal (any source) with the same fingerprint, and if it finds one
-- it records the key against that trade ("adopts" it) so the position is skipped now and on every later sync.

-- 1. A connection being deleted must not release its trade keys.
DO $$
DECLARE
  fk TEXT;
BEGIN
  IF to_regclass('public.broker_trade_ids') IS NULL THEN
    RETURN;
  END IF;

  FOR fk IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.conrelid = 'public.broker_trade_ids'::regclass
      AND con.contype = 'f'
      AND att.attname = 'broker_connection_id'
  LOOP
    EXECUTE format('ALTER TABLE broker_trade_ids DROP CONSTRAINT %I', fk);
  END LOOP;

  ALTER TABLE broker_trade_ids ALTER COLUMN broker_connection_id DROP NOT NULL;
  ALTER TABLE broker_trade_ids
    ADD CONSTRAINT broker_trade_ids_connection_fk
    FOREIGN KEY (broker_connection_id) REFERENCES broker_connections (id) ON DELETE SET NULL;
END $$;

CREATE INDEX IF NOT EXISTS broker_trade_ids_trade_idx ON broker_trade_ids (trade_id);

-- 2. Does an existing trade look like this broker position?
--    Same pair, direction, lots, entry and exit (relative tolerance), and the same close time.
--    Synced rows must close within the window. Hand-entered rows are imprecise about time
--    (often just a date, maybe in another time zone), so they match on the close date +/- 1 day.
CREATE OR REPLACE FUNCTION sync_fingerprint_match(
  t trades,
  c_asset TEXT,
  c_dir TEXT,
  c_vol NUMERIC,
  c_in NUMERIC,
  c_out NUMERIC,
  c_close TIMESTAMPTZ,
  c_date DATE,
  p_tolerance NUMERIC,
  p_window_seconds INT
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT
    upper(t.asset) = upper(c_asset)
    AND CASE
          WHEN lower(t.trade_type) IN ('long', 'buy') THEN 'long'
          WHEN lower(t.trade_type) IN ('short', 'sell') THEN 'short'
        END = c_dir
    AND t.position_size IS NOT NULL
    AND abs(t.position_size - c_vol) < 0.005
    AND t.entry IS NOT NULL
    AND abs(t.entry - c_in) <= greatest(abs(c_in) * p_tolerance, 0.00001)
    AND t.exit IS NOT NULL
    AND abs(t.exit - c_out) <= greatest(abs(c_out) * p_tolerance, 0.00001)
    AND CASE
          WHEN t.source = 'broker_sync' AND t.closed_at IS NOT NULL
            THEN abs(extract(epoch FROM (t.closed_at - c_close))) <= p_window_seconds
          WHEN t.closed_at IS NOT NULL
            THEN abs(t.closed_at::date - c_date) <= 1
          WHEN t."date" IS NOT NULL
            THEN abs(t."date"::date - c_date) <= 1
          ELSE false
        END
$$;

-- 3. Adopt candidates that are already journaled. Returns the keys that must NOT be imported.
--    p_candidates: [{ "ck": "broker:login:pid", "asset": "XAUUSD", "dir": "long", "vol": 0.01,
--                     "px_in": 2300, "px_out": 2305, "t_close": "...", "d_close": "2026-11-03" }, ...]
--    Matching is one to one: every adopted trade is claimed, so four identical 0.01 positions only
--    skip as many times as there are already-journaled copies, and the rest still sync.
CREATE OR REPLACE FUNCTION claim_synced_trades(
  p_user_id UUID,
  p_connection_id UUID,
  p_candidates JSONB,
  p_tolerance NUMERIC DEFAULT 0.0002,
  p_window_seconds INT DEFAULT 600
) RETURNS SETOF TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  c RECORD;
  v_trade UUID;
  v_alt TEXT;
BEGIN
  -- two syncs of the same user at once (status poll + manual sync) must not both adopt the same trade
  PERFORM pg_advisory_xact_lock(hashtext('claim_synced_trades:' || p_user_id::text));

  FOR c IN
    SELECT *
    FROM jsonb_to_recordset(p_candidates) AS x(
      ck TEXT, asset TEXT, dir TEXT, vol NUMERIC, px_in NUMERIC, px_out NUMERIC,
      t_close TIMESTAMPTZ, d_close DATE
    )
    ORDER BY t_close, ck
  LOOP
    v_trade := NULL;

    -- already claimed under another broker label (same account + position id)?
    v_alt := substr(c.ck, strpos(c.ck, ':') + 1);
    SELECT b.trade_id INTO v_trade
    FROM broker_trade_ids b
    JOIN trades t ON t.id = b.trade_id AND t.user_id = p_user_id
    WHERE b.user_id = p_user_id
      AND b.broker_trade_id <> c.ck
      AND right(b.broker_trade_id, length(v_alt) + 1) = ':' || v_alt
      AND sync_fingerprint_match(t, c.asset, c.dir, c.vol, c.px_in, c.px_out, c.t_close, c.d_close, p_tolerance, p_window_seconds)
    LIMIT 1;

    -- otherwise: a journaled trade that nothing has claimed yet (manual, or imported before keys existed)
    IF v_trade IS NULL THEN
      SELECT t.id INTO v_trade
      FROM trades t
      WHERE t.user_id = p_user_id
        AND NOT EXISTS (SELECT 1 FROM broker_trade_ids b WHERE b.trade_id = t.id)
        AND sync_fingerprint_match(t, c.asset, c.dir, c.vol, c.px_in, c.px_out, c.t_close, c.d_close, p_tolerance, p_window_seconds)
      ORDER BY abs(extract(epoch FROM (coalesce(t.closed_at, t.created_at) - c.t_close))), t.created_at
      LIMIT 1;
    END IF;

    IF v_trade IS NOT NULL THEN
      INSERT INTO broker_trade_ids (broker_trade_id, broker_connection_id, user_id, trade_id)
      VALUES (c.ck, p_connection_id, p_user_id, v_trade)
      ON CONFLICT (broker_trade_id, user_id) DO NOTHING;
      RETURN NEXT c.ck;
    END IF;
  END LOOP;
END $$;

-- server only: it writes keys for any user id it is given
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION claim_synced_trades(UUID, UUID, JSONB, NUMERIC, INT) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION claim_synced_trades(UUID, UUID, JSONB, NUMERIC, INT) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION claim_synced_trades(UUID, UUID, JSONB, NUMERIC, INT) TO service_role;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION claim_synced_trades(UUID, UUID, JSONB, NUMERIC, INT) FROM PUBLIC;
