-- 006: the journal carousel saves the strategy you type into trades.strategy.
-- The trades table, the trade page and the insights all read trades.setup, which only manual
-- journaling filled. This keeps the two in step.
--   * existing completed journals get their setup filled from the strategy
--   * from now on, saving a strategy also saves it as the setup, whichever code path saved it
--   * a setup chosen by hand is never overwritten unless the strategy itself changes

UPDATE trades
SET setup = btrim(strategy)
WHERE (setup IS NULL OR btrim(setup) = '')
  AND strategy IS NOT NULL
  AND btrim(strategy) <> '';

CREATE OR REPLACE FUNCTION trades_setup_from_strategy()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.strategy IS NULL OR btrim(NEW.strategy) = '' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.setup IS NULL OR btrim(NEW.setup) = '' THEN
      NEW.setup := btrim(NEW.strategy);
    END IF;
  ELSIF NEW.strategy IS DISTINCT FROM OLD.strategy THEN
    IF NEW.setup IS NOT DISTINCT FROM OLD.setup THEN
      NEW.setup := btrim(NEW.strategy);
    END IF;
  ELSIF NEW.setup IS NULL OR btrim(NEW.setup) = '' THEN
    NEW.setup := btrim(NEW.strategy);
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trades_setup_from_strategy_trg ON trades;
CREATE TRIGGER trades_setup_from_strategy_trg
BEFORE INSERT OR UPDATE ON trades
FOR EACH ROW EXECUTE FUNCTION trades_setup_from_strategy();
