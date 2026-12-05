ALTER TABLE trades ADD COLUMN IF NOT EXISTS journal_status TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS strategy TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS emotions TEXT[];
ALTER TABLE trades ADD COLUMN IF NOT EXISTS plan_adherence TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS execution_rating SMALLINT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS journal_completed_at TIMESTAMPTZ;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS confidence_level NUMERIC;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS screenshot_url TEXT;

UPDATE trades
SET journal_status = CASE WHEN source = 'broker_sync' THEN 'incomplete' ELSE 'complete' END
WHERE journal_status IS NULL;

ALTER TABLE trades DROP CONSTRAINT IF EXISTS trades_journal_status_check;
ALTER TABLE trades ADD CONSTRAINT trades_journal_status_check
  CHECK (journal_status IN ('incomplete', 'complete'));

ALTER TABLE trades DROP CONSTRAINT IF EXISTS trades_plan_adherence_check;
ALTER TABLE trades ADD CONSTRAINT trades_plan_adherence_check
  CHECK (plan_adherence IS NULL OR plan_adherence IN (
    'followed_completely',
    'mostly_followed',
    'deviated_slightly',
    'deviated_significantly',
    'no_clear_plan'
  ));

ALTER TABLE trades DROP CONSTRAINT IF EXISTS trades_execution_rating_check;
ALTER TABLE trades ADD CONSTRAINT trades_execution_rating_check
  CHECK (execution_rating IS NULL OR execution_rating BETWEEN 1 AND 10);

CREATE OR REPLACE FUNCTION trades_journal_status_on_insert()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.journal_status IS NULL THEN
    NEW.journal_status := CASE WHEN NEW.source = 'broker_sync' THEN 'incomplete' ELSE 'complete' END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trades_journal_status_insert ON trades;
CREATE TRIGGER trades_journal_status_insert
BEFORE INSERT ON trades
FOR EACH ROW EXECUTE FUNCTION trades_journal_status_on_insert();

CREATE OR REPLACE FUNCTION trades_journal_guard_on_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.journal_status = 'complete' AND OLD.journal_status = 'incomplete' THEN
    IF NEW.strategy IS NULL OR btrim(NEW.strategy) = '' THEN
      RAISE EXCEPTION 'journal_incomplete: strategy is required';
    END IF;
    IF NEW.emotions IS NULL OR cardinality(NEW.emotions) = 0 THEN
      RAISE EXCEPTION 'journal_incomplete: at least one emotion is required';
    END IF;
    IF NEW.confidence_level IS NULL OR NEW.confidence_level < 1 OR NEW.confidence_level > 10 THEN
      RAISE EXCEPTION 'journal_incomplete: confidence must be between 1 and 10';
    END IF;
    IF NEW.plan_adherence IS NULL THEN
      RAISE EXCEPTION 'journal_incomplete: plan adherence is required';
    END IF;
    IF NEW.execution_rating IS NULL THEN
      RAISE EXCEPTION 'journal_incomplete: execution rating is required';
    END IF;
    IF NEW.journal_completed_at IS NULL THEN
      NEW.journal_completed_at := NOW();
    END IF;
  END IF;
  IF NEW.journal_status = 'incomplete' THEN
    NEW.journal_completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trades_journal_guard_update ON trades;
CREATE TRIGGER trades_journal_guard_update
BEFORE UPDATE ON trades
FOR EACH ROW EXECUTE FUNCTION trades_journal_guard_on_update();

ALTER TABLE trades ALTER COLUMN journal_status SET NOT NULL;

CREATE INDEX IF NOT EXISTS trades_incomplete_journal_idx
ON trades (user_id, closed_at DESC NULLS LAST)
WHERE journal_status = 'incomplete';

ALTER TABLE trades ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'Users can view own trades'
  ) THEN
    CREATE POLICY "Users can view own trades" ON trades
      FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'Users can update own trades'
  ) THEN
    CREATE POLICY "Users can update own trades" ON trades
      FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
