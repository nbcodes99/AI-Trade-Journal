import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const migration = readFileSync("/mnt/user-data/outputs/glint-journal/sql/001_journal_flow.sql", "utf8");
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";

await db.exec(`
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE ROLE authenticated;
CREATE TABLE trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  source text,
  asset text, trade_type text, pnl numeric, emotion text, setup text,
  closed_at timestamptz, created_at timestamptz DEFAULT now()
);
GRANT ALL ON trades TO authenticated;
INSERT INTO trades (user_id, source, asset) VALUES
  ('${U1}', NULL, 'EURUSD'),
  ('${U1}', 'broker_sync', 'XAUUSD'),
  ('${U2}', 'broker_sync', 'GBPUSD');
`);

await db.exec(migration);
await db.exec(migration);
console.log("migration applied twice (idempotent)");

let r = await db.query(`SELECT asset, journal_status FROM trades ORDER BY asset`);
assert.deepEqual(r.rows.map(x => [x.asset, x.journal_status]), [["EURUSD","complete"],["GBPUSD","incomplete"],["XAUUSD","incomplete"]]);
console.log("backfill ok", JSON.stringify(r.rows));

await db.exec(`INSERT INTO trades (user_id, source, asset) VALUES ('${U1}','broker_sync','USDJPY')`);
await db.exec(`INSERT INTO trades (user_id, source, asset) VALUES ('${U1}',NULL,'NAS100')`);
await db.exec(`INSERT INTO trades (user_id, source, asset, journal_status) VALUES ('${U1}','broker_sync','EXPL','complete')`);
r = await db.query(`SELECT asset, journal_status FROM trades WHERE asset IN ('USDJPY','NAS100','EXPL') ORDER BY asset`);
assert.deepEqual(r.rows.map(x => x.journal_status), ["complete","complete","incomplete"]);
console.log("insert trigger ok: sync->incomplete, manual->complete, explicit respected");

const id = (await db.query(`SELECT id FROM trades WHERE asset='XAUUSD'`)).rows[0].id;
await assert.rejects(db.query(`UPDATE trades SET journal_status='complete' WHERE id='${id}'`), /journal_incomplete/);
console.log("cannot complete with nothing saved");

await db.query(`UPDATE trades SET strategy='OB retest', emotions=ARRAY['Calm','FOMO'], emotion='calm', confidence_level=7 WHERE id='${id}'`);
r = await db.query(`SELECT journal_status, strategy, emotions FROM trades WHERE id='${id}'`);
assert.equal(r.rows[0].journal_status, "incomplete");
console.log("partial save keeps incomplete");
await assert.rejects(db.query(`UPDATE trades SET journal_status='complete' WHERE id='${id}'`), /plan adherence/);
console.log("cannot complete with step 3 missing");

await assert.rejects(db.query(`UPDATE trades SET plan_adherence='bogus' WHERE id='${id}'`), /plan_adherence_check/);
await assert.rejects(db.query(`UPDATE trades SET execution_rating=11 WHERE id='${id}'`), /execution_rating_check/);
console.log("check constraints reject bad values");

await db.query(`UPDATE trades SET plan_adherence='mostly_followed', execution_rating=8, notes='n', journal_status='complete' WHERE id='${id}'`);
r = await db.query(`SELECT journal_status, journal_completed_at FROM trades WHERE id='${id}'`);
assert.equal(r.rows[0].journal_status, "complete");
assert.ok(r.rows[0].journal_completed_at);
console.log("completes with all four steps, completed_at set");

await db.exec(`SET app.uid='${U1}'; SET ROLE authenticated;`);
r = await db.query(`SELECT asset FROM trades ORDER BY asset`);
assert.ok(r.rows.every(x => x.asset !== "GBPUSD"));
const upd = await db.query(`UPDATE trades SET strategy='hijack' WHERE asset='GBPUSD' RETURNING id`);
assert.equal(upd.rows.length, 0);
console.log("RLS: user 1 cannot read or update user 2's trade");
await db.exec(`RESET ROLE`);
r = await db.query(`SELECT strategy FROM trades WHERE asset='GBPUSD'`);
assert.equal(r.rows[0].strategy, null);
console.log("ALL SQL TESTS PASSED");
