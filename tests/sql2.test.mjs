import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const m1 = readFileSync("/mnt/user-data/outputs/glint-journal/sql/001_journal_flow.sql", "utf8");
const m2 = readFileSync("/mnt/user-data/outputs/glint-journal/sql/002_journal_groups.sql", "utf8");
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";
const C1 = "10000000-0000-0000-0000-000000000001";
const C2 = "10000000-0000-0000-0000-000000000002";
const C3 = "10000000-0000-0000-0000-000000000003";

await db.exec(`
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE ROLE authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, source text, broker_connection_id uuid,
  asset text, trade_type text, entry numeric, exit numeric, position_size numeric, pnl numeric,
  emotion text, setup text, closed_at timestamptz, opened_at timestamptz,
  created_at timestamptz DEFAULT clock_timestamp()
);
GRANT ALL ON trades TO authenticated;
`);

const ins = async (u, c, asset, type, entry, open, close, vol = 0.01, pnl = 1, src = "broker_sync") =>
  (await db.query(
    `INSERT INTO trades (user_id, broker_connection_id, source, asset, trade_type, entry, exit, position_size, pnl, opened_at, closed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10) RETURNING id`,
    [u, c, src, asset, type, entry, vol, pnl, open, close],
  )).rows[0].id;

const scale = [];
for (const t of ["10:00:00", "10:00:20", "10:00:45", "10:01:10"])
  scale.push(await ins(U1, C1, "XAUUSD", "long", 2300, `2026-11-03T${t}Z`, "2026-11-03T12:00:00Z"));
const mt4a = await ins(U1, C1, "EURUSD", "short", 1.085, "2026-11-03T11:00:00Z", "2026-11-03T11:30:00Z", 0.01, 15);
const mt4b = await ins(U1, C1, "EURUSD", "short", 1.085, "2026-11-03T11:00:00Z", "2026-11-03T13:00:00Z", 0.01, 25);
await ins(U1, C1, "GBPUSD", "long", 1.26, "2026-11-03T12:00:00Z", "2026-11-03T14:00:00Z");
await ins(U1, C1, "GBPUSD", "long", 1.265, "2026-11-03T12:02:00Z", "2026-11-03T14:00:00Z");
await ins(U1, C1, "USDJPY", "long", 150, "2026-11-03T12:00:00Z", "2026-11-03T14:00:00Z");
await ins(U1, C1, "USDJPY", "short", 150, "2026-11-03T12:00:00Z", "2026-11-03T14:00:00Z");
await ins(U1, C1, "NAS100", "long", 21000, "2026-11-03T09:00:00Z", "2026-11-03T15:00:00Z");
await ins(U1, C1, "NAS100", "long", 21000, "2026-11-03T09:30:00Z", "2026-11-03T15:00:00Z");
await ins(U1, C2, "XAUUSD", "long", 2300, "2026-11-03T10:00:30Z", "2026-11-03T12:00:00Z");
const manual = await ins(U1, null, "MANUAL", "long", 1, "2026-11-03T10:00:00Z", "2026-11-03T10:30:00Z", 1, 1, null);
const u2a = await ins(U2, C3, "XAUUSD", "long", 2300, "2026-11-03T10:00:00Z", "2026-11-03T12:00:00Z");
const u2b = await ins(U2, C3, "XAUUSD", "long", 2300, "2026-11-03T10:00:10Z", "2026-11-03T12:00:00Z");

await db.exec(m1);
await db.exec(m2);
await db.exec(m2);
console.log("migrations 001 + 002 applied, 002 twice (idempotent)");

const grp = async (id) => (await db.query(`SELECT journal_group_id g FROM trades WHERE id=$1`, [id])).rows[0].g;
const ga = new Set(await Promise.all(scale.map(grp)));
assert.equal(ga.size, 1);
console.log("4 x 0.01 identical entries -> 1 group");
assert.equal(await grp(mt4a), await grp(mt4b));
console.log("MT4 partial-close remainder (same entry/open, different exit) -> 1 group");

const distinctGroups = async (asset, user = U1, conn = null) =>
  (await db.query(`SELECT count(DISTINCT journal_group_id)::int n FROM trades WHERE user_id=$1 AND asset=$2 ${conn ? "AND broker_connection_id='" + conn + "'" : ""}`, [user, asset])).rows[0].n;
assert.equal(await distinctGroups("GBPUSD"), 2);
console.log("different entry price -> not grouped");
assert.equal(await distinctGroups("USDJPY"), 2);
console.log("different direction -> not grouped");
assert.equal(await distinctGroups("NAS100"), 2);
console.log("opened 30 min apart -> not grouped");
assert.notEqual(await grp((await db.query(`SELECT id FROM trades WHERE broker_connection_id=$1 AND asset='XAUUSD'`, [C2])).rows[0].id), [...ga][0]);
console.log("other broker connection -> not grouped");
assert.equal((await db.query(`SELECT journal_group_id FROM trades WHERE id=$1`, [manual])).rows[0].journal_group_id, null);
console.log("manual trade untouched");
assert.equal(await grp(u2a), await grp(u2b));
assert.notEqual(await grp(u2a), [...ga][0]);
console.log("other user's rows group separately");

const as = async (uid) => db.exec(`SET app.uid='${uid}'; SET ROLE authenticated;`);
const reset = async () => db.exec(`RESET ROLE`);

await as(U1);
let r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
assert.equal(r.length, 9);
assert.equal(Number(r[0].total_groups), 9);
const rowA = r.find((x) => x.asset === "XAUUSD" && x.positions === 4);
assert.ok(rowA);
assert.equal(Number(rowA.total_volume), 0.04);
assert.equal(Number(rowA.total_pnl), 4);
assert.equal(rowA.trade_type, "long");
const rowB = r.find((x) => x.asset === "EURUSD");
assert.equal(rowB.positions, 2);
assert.equal(Number(rowB.total_pnl), 40);
assert.ok(scale.includes(rowA.lead_id));
console.log("bell list: 9 groups (not 16 rows), scale-in shows 4 positions / 0.04 lots / +4 P&L, partial pair shows 2");

await as(U1);
r = (await db.query(`SELECT * FROM incomplete_journals(3)`)).rows;
await reset();
assert.equal(r.length, 3);
assert.equal(Number(r[0].total_groups), 9);
console.log("limit respected, total_groups still reports 9");

await as(U2);
r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
assert.equal(r.length, 1);
assert.equal(r[0].positions, 2);
console.log("RLS/auth.uid: user 2 sees only their own group");

const gidA = [...ga][0];
await db.query(`UPDATE trades SET strategy='OB retest', emotions=ARRAY['Calm'], emotion='calm', confidence_level=7, plan_adherence='mostly_followed', execution_rating=8, notes='scaled in x4', journal_status='complete' WHERE user_id=$1 AND journal_group_id=$2`, [U1, gidA]);
r = (await db.query(`SELECT count(*)::int n FROM trades WHERE journal_group_id=$1 AND journal_status='complete'`, [gidA])).rows[0];
assert.equal(r.n, 4);
console.log("one group update completes all 4 rows (trigger accepts each)");
await as(U1);
r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
assert.equal(r.length, 8);
assert.ok(!r.find((x) => x.asset === "XAUUSD" && x.positions === 4));
console.log("completed group leaves the bell list");

const late = await ins(U1, C1, "XAUUSD", "long", 2300.2, "2026-11-03T10:02:00Z", "2026-11-03T12:10:00Z");
const afterInsert = (await db.query(`SELECT journal_status s, journal_group_id g FROM trades WHERE id=$1`, [late])).rows[0];
assert.equal(afterInsert.s, "incomplete");
const linked = (await db.query(`SELECT link_journal_groups($1) n`, [U1])).rows[0].n;
assert.equal(linked, 1);
const lateRow = (await db.query(`SELECT journal_status s, journal_group_id g, strategy, emotions, confidence_level c, execution_rating e, notes FROM trades WHERE id=$1`, [late])).rows[0];
assert.equal(lateRow.g, gidA);
assert.equal(lateRow.s, "complete");
assert.equal(lateRow.strategy, "OB retest");
assert.deepEqual(lateRow.emotions, ["Calm"]);
assert.equal(Number(lateRow.c), 7);
assert.equal(lateRow.e, 8);
console.log("late-syncing sibling of an already journaled trade inherits the journal and is Complete");

assert.equal((await db.query(`SELECT link_journal_groups($1) n`, [U1])).rows[0].n, 0);
console.log("re-running the linker changes nothing");

await as(U1);
const callLink = db.query(`SELECT link_journal_groups($1)`, [U1]);
await assert.rejects(callLink, /permission denied/);
await reset();
console.log("authenticated users cannot call the linker directly");

const gidB = await grp(mt4a);
await as(U2);
let n = (await db.query(`SELECT split_journal_group($1) n`, [gidB])).rows[0].n;
await reset();
assert.equal(n, 0);
assert.equal(await grp(mt4a), await grp(mt4b));
console.log("another user cannot split my group");
await as(U1);
n = (await db.query(`SELECT split_journal_group($1) n`, [gidB])).rows[0].n;
r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
assert.equal(n, 2);
assert.notEqual(await grp(mt4a), await grp(mt4b));
assert.equal(r.filter((x) => x.asset === "EURUSD").length, 2);
console.log("Journal separately: split turns the pair into 2 independent journals");
assert.equal((await db.query(`SELECT link_journal_groups($1) n`, [U1])).rows[0].n, 0);
assert.notEqual(await grp(mt4a), await grp(mt4b));
console.log("split is not undone by the next sync");

await as(U1);
n = (await db.query(`SELECT split_journal_group($1) n`, [gidA])).rows[0].n;
await reset();
assert.equal(n, 0);
console.log("completed groups cannot be split");
console.log("ALL GROUP SQL TESTS PASSED");
