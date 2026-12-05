import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const rd = (f) => readFileSync(`/mnt/user-data/outputs/glint-journal/sql/${f}`, "utf8");
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";
const C1 = "10000000-0000-0000-0000-000000000001";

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

const ins = async (u, asset, type, entry, open, vol = 0.01, pnl = 1, src = "broker_sync") =>
  (await db.query(
    `INSERT INTO trades (user_id, broker_connection_id, source, asset, trade_type, entry, exit, position_size, pnl, opened_at, closed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$9::timestamptz + interval '1 hour') RETURNING id`,
    [u, C1, src, asset, type, entry, vol, pnl, open, ],
  )).rows[0].id;

const a1 = await ins(U1, "XAUUSD", "long", 2300, "2026-11-03T10:00:00Z");
const a2 = await ins(U1, "XAUUSD", "long", 2300, "2026-11-03T10:00:20Z");
const ladder = await ins(U1, "XAUUSD", "long", 2312, "2026-11-03T10:25:00Z", 0.02, 3);
const far = await ins(U1, "XAUUSD", "long", 2300, "2026-11-05T10:00:00Z");
const short = await ins(U1, "XAUUSD", "short", 2300, "2026-11-03T10:00:30Z");
const other = await ins(U1, "EURUSD", "long", 1.08, "2026-11-03T10:00:30Z");
const manual = await ins(U1, "XAUUSD", "long", 2300, "2026-11-03T10:00:40Z", 1, 1, "manual");
const u2 = await ins(U2, "XAUUSD", "long", 2300, "2026-11-03T10:00:50Z");

for (const f of ["001_journal_flow.sql", "002_journal_groups.sql", "003_journal_merge.sql"]) await db.exec(rd(f));
await db.exec(rd("003_journal_merge.sql"));
console.log("001, 002, 003 applied, 003 twice (idempotent)");

const grp = async (id) => (await db.query(`SELECT journal_group_id g FROM trades WHERE id=$1`, [id])).rows[0].g;
const as = (uid) => db.exec(`SET app.uid='${uid}'; SET ROLE authenticated;`);
const reset = () => db.exec(`RESET ROLE`);

assert.equal(await grp(a1), await grp(a2));
assert.notEqual(await grp(a1), await grp(ladder));
console.log("setup: identical entries auto-grouped, laddered entry (2312) is not");

await as(U1);
let c = (await db.query(`SELECT * FROM journal_merge_candidates($1)`, [a1])).rows;
await reset();
assert.equal(c.length, 1);
assert.equal(c[0].lead_id, ladder);
assert.equal(Number(c[0].total_volume), 0.02);
assert.equal(Number(c[0].entry), 2312);
console.log("candidates for the group: only the laddered XAUUSD long (not far-away, short, other pair, manual or other user)");

await as(U2);
c = (await db.query(`SELECT * FROM journal_merge_candidates($1)`, [a1])).rows;
await reset();
assert.equal(c.length, 0);
console.log("another user gets no candidates for my trade");

await as(U1);
const gid = (await db.query(`SELECT merge_journal_groups(ARRAY[$1,$2]::uuid[]) g`, [a1, ladder])).rows[0].g;
await reset();
assert.equal(await grp(a1), gid);
assert.equal(await grp(a2), gid);
assert.equal(await grp(ladder), gid);
console.log("merge pulls in the whole group of each pick (a1, a2 and the ladder row now share one group)");

await as(U1);
let r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
const merged = r.find((x) => x.asset === "XAUUSD" && x.trade_type === "long" && x.positions === 3);
assert.ok(merged);
assert.equal(Number(merged.total_volume), 0.04);
console.log("bell list now shows one 3-position item, 0.04 lots");

assert.equal((await db.query(`SELECT link_journal_groups($1) n`, [U1])).rows[0].n, 0);
assert.equal(await grp(ladder), gid);
console.log("next sync does not undo a manual merge");

await as(U1);
await db.query(`SELECT split_journal_group($1)`, [gid]);
await reset();
assert.equal(new Set([await grp(a1), await grp(a2), await grp(ladder)]).size, 3);
console.log("split puts them all apart");

await as(U1);
c = (await db.query(`SELECT * FROM journal_merge_candidates($1)`, [a1])).rows;
await reset();
assert.equal(c.length, 2);
assert.deepEqual(new Set(c.map((x) => x.lead_id)), new Set([a2, ladder]));
console.log("after a split the pieces are offered back as candidates");

await as(U1);
await db.query(`SELECT merge_journal_groups(ARRAY[$1,$2,$3]::uuid[])`, [a1, a2, ladder]);
r = (await db.query(`SELECT * FROM incomplete_journals(30)`)).rows;
await reset();
assert.equal(r.find((x) => x.asset === "XAUUSD" && x.trade_type === "long" && x.positions === 3).positions, 3);
assert.equal(new Set([await grp(a1), await grp(a2), await grp(ladder)]).size, 1);
console.log("split then merge round trip: back to a single journal");

const bad = async (ids, re, uid = U1) => {
  await as(uid);
  try {
    await assert.rejects(db.query(`SELECT merge_journal_groups($1::uuid[])`, [ids]), re);
  } finally {
    await reset();
  }
};
await bad([a1], /at least two/);
await bad([a1, a1], /at least two/);
await bad([a1, short], /same pair and direction/);
await bad([a1, other], /same pair and direction/);
await bad([a1, manual], /missing or already journaled/);
await bad([a1, u2], /missing or already journaled/);
console.log("rejects: single pick, different direction, different pair, manual trade, other user's trade");

await db.query(`UPDATE trades SET strategy='s', emotions=ARRAY['Calm'], confidence_level=5, plan_adherence='mostly_followed', execution_rating=5, journal_status='complete' WHERE id=$1`, [far]);
await bad([a1, far], /missing or already journaled/);
console.log("rejects: already journaled trades");

const before = await grp(u2);
await as(U1);
await db.query(`SELECT merge_journal_groups(ARRAY[$1,$2]::uuid[])`, [a1, ladder]);
await reset();
assert.equal(await grp(u2), before);
console.log("other users' rows are never touched");
console.log("ALL MERGE SQL TESTS PASSED");
