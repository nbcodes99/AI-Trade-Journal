import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const rd = (f) => readFileSync(`/mnt/user-data/outputs/glint-journal/sql/${f}`, "utf8");
const U1 = "00000000-0000-0000-0000-000000000001";
const U2 = "00000000-0000-0000-0000-000000000002";
const C1 = "10000000-0000-0000-0000-000000000001";
const C2 = "10000000-0000-0000-0000-000000000002";

await db.exec(`
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE ROLE authenticated; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE broker_connections (id uuid PRIMARY KEY, user_id uuid, broker text, account_login text);
CREATE TABLE trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, source text, broker_connection_id uuid,
  asset text, trade_type text, entry numeric, exit numeric, position_size numeric, pnl numeric,
  emotion text, setup text, closed_at timestamptz, opened_at timestamptz, date date,
  created_at timestamptz DEFAULT clock_timestamp()
);
CREATE TABLE broker_trade_ids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_trade_id text NOT NULL,
  broker_connection_id uuid NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, trade_id uuid,
  UNIQUE (broker_trade_id, user_id)
);
INSERT INTO broker_connections VALUES ('${C1}','${U1}','exness','111'), ('${C2}','${U1}','icmarkets','111');
`);
for (const f of ["001_journal_flow.sql", "002_journal_groups.sql", "003_journal_merge.sql", "004_sync_dedup.sql"]) await db.exec(rd(f));
await db.exec(rd("004_sync_dedup.sql"));
console.log("001-004 applied, 004 twice (idempotent)");

const trade = async (u, o = {}) => {
  const d = { asset: "XAUUSD", type: "long", entry: 2300, exit: 2305, vol: 0.01, close: "2026-11-03T11:00:00Z", src: "broker_sync", date: "2026-11-03", conn: C1, ...o };
  return (await db.query(
    `INSERT INTO trades (user_id, broker_connection_id, source, asset, trade_type, entry, exit, position_size, pnl, opened_at, closed_at, date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,$9::timestamptz - interval '1 hour',$9,$10) RETURNING id`,
    [u, d.conn, d.src, d.asset, d.type, d.entry, d.exit, d.vol, d.close, d.date])).rows[0].id;
};
const manual = async (u, o = {}) => {
  const id = await trade(u, { src: "manual", ...o });
  await db.query(`UPDATE trades SET closed_at=NULL, opened_at=NULL WHERE id=$1`, [id]);
  return id;
};
const cand = (ck, o = {}) => ({ ck, asset: "XAUUSD", dir: "long", vol: 0.01, px_in: 2300, px_out: 2305, t_close: "2026-11-03T11:00:00Z", d_close: "2026-11-03", ...o });
const claim = async (u, cands, conn = C2) =>
  (await db.query(`SELECT claim_synced_trades($1,$2,$3::jsonb) k`, [u, conn, JSON.stringify(cands)])).rows.map((r) => r.k);
const claims = async () => (await db.query(`SELECT broker_trade_id, trade_id, broker_connection_id FROM broker_trade_ids ORDER BY broker_trade_id`)).rows;

// 1. hand-journaled trade is never duplicated by sync
const m = await manual(U1);
let got = await claim(U1, [cand("exness:111:900")]);
assert.deepEqual(got, ["exness:111:900"]);
assert.equal((await claims())[0].trade_id, m);
console.log("1. manual trade (date only) is adopted, not duplicated; key now points at it");

// 2. idempotent / stays skipped: running again with a new key the same manual trade is already claimed
got = await claim(U1, [cand("exness:111:900")]);
assert.deepEqual(got, []);
console.log("2. same key again: nothing new adopted (the app's own key check skips it first)");

// 3. one manual trade vs four identical positions: only one is skipped
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
const m2 = await manual(U1);
got = await claim(U1, ["a", "b", "c", "d"].map((x) => cand(`exness:111:${x}`)));
assert.equal(got.length, 1);
assert.equal((await claims()).length, 1);
console.log("3. 4 identical 0.01 positions vs 1 journaled copy: exactly 1 skipped, 3 still sync");

// 4. a later identical sibling does not steal a claimed trade
got = await claim(U1, [cand("exness:111:e")]);
assert.deepEqual(got, []);
console.log("4. a new identical sibling does not steal the already-claimed row");

// 5. reconnect after keys were wiped (connection deleted)
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
const s1 = await trade(U1), s2 = await trade(U1, { entry: 2310, exit: 2312, close: "2026-11-03T12:00:00Z" });
await db.query(`INSERT INTO broker_trade_ids (broker_trade_id, broker_connection_id, user_id, trade_id) VALUES ('exness:111:1',$1,$2,$3),('exness:111:2',$1,$2,$4)`, [C1, U1, s1, s2]);
await db.query(`DELETE FROM broker_connections WHERE id=$1`, [C1]);
let rows = await claims();
assert.equal(rows.length, 2);
assert.ok(rows.every((r) => r.broker_connection_id === null));
console.log("5a. deleting a connection no longer deletes its trade keys (FK is SET NULL)");

await db.exec(`DELETE FROM broker_trade_ids`); // simulate keys lost anyway (old data / pre-004 cascade)
got = await claim(U1, [
  cand("exness:111:1"),
  cand("exness:111:2", { px_in: 2310, px_out: 2312, t_close: "2026-11-03T12:00:00Z" }),
  cand("exness:111:3", { px_in: 2320, px_out: 2322, t_close: "2026-11-03T13:00:00Z" }),
], C2);
assert.deepEqual(got.sort(), ["exness:111:1", "exness:111:2"]);
console.log("5b. keys lost: reconnect adopts the 2 existing synced trades by fingerprint, the genuinely new one (3) still syncs");

// 6. same account under a different broker label
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
const t = await trade(U1, { conn: C2 });
await db.query(`INSERT INTO broker_trade_ids (broker_trade_id, broker_connection_id, user_id, trade_id) VALUES ('exness:111:77',$1,$2,$3)`, [C2, U1, t]);
got = await claim(U1, [cand("icmarkets:111:77")]);
assert.deepEqual(got, ["icmarkets:111:77"]);
assert.equal((await claims()).find((r) => r.broker_trade_id === "icmarkets:111:77").trade_id, t);
console.log("6. same account + position id under another broker tile is recognised and adopted");

// same account suffix but a different trade (id collision across brokers) is NOT adopted
got = await claim(U1, [cand("xm:111:77", { px_in: 1999, px_out: 2001 })]);
assert.deepEqual(got, []);
console.log("6b. position id collision with different prices is not mistaken for the same trade");

// 7. things that must still sync
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
await trade(U1);
for (const [name, o] of [
  ["other pair", { asset: "EURUSD" }],
  ["other direction", { dir: "short" }],
  ["other size", { vol: 0.02 }],
  ["other entry", { px_in: 2310 }],
  ["other exit", { px_out: 2320 }],
  ["other day (+3 days)", { t_close: "2026-11-06T11:00:00Z", d_close: "2026-11-06" }],
  ["same day but 2h later (synced rows match by time)", { t_close: "2026-11-03T13:00:00Z" }],
]) {
  assert.deepEqual(await claim(U1, [cand("k:" + name, o)]), [], name);
}
console.log("7. different pair / direction / size / entry / exit / day / time all still sync");

// 8. other users are isolated
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
await trade(U2);
assert.deepEqual(await claim(U1, [cand("exness:111:5")]), []);
await manual(U2, { type: "buy" });
assert.deepEqual(await claim(U1, [cand("exness:111:6")]), []);
console.log("8. another user's identical trade never blocks mine");

// 9. hand entry quirks: buy/sell wording, lowercase asset, slightly off prices, date a day off
await db.exec(`DELETE FROM broker_trade_ids; DELETE FROM trades;`);
await manual(U1, { asset: "xauusd", type: "buy", entry: 2300.2, exit: 2305.1, date: "2026-11-02" });
assert.deepEqual(await claim(U1, [cand("exness:111:8")]), ["exness:111:8"]);
console.log("9. hand-typed 'buy', lowercase pair, prices off by cents and a date a day off still count as the same trade");

// 10. permissions
await db.exec(`SET ROLE authenticated`);
await assert.rejects(() => db.query(`SELECT claim_synced_trades($1,$2,'[]'::jsonb)`, [U1, C2]), /permission denied/);
await db.exec(`RESET ROLE`);
console.log("10. signed-in users cannot call it (server only)");

console.log("ALL SYNC DEDUP SQL TESTS PASSED");
