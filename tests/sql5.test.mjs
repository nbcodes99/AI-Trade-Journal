import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const rd = (f) => readFileSync(`/mnt/user-data/outputs/glint-journal/sql/${f}`, "utf8");
const U1 = "00000000-0000-0000-0000-000000000001";
const C1 = "10000000-0000-0000-0000-000000000001";
const C2 = "10000000-0000-0000-0000-000000000002";

await db.exec(`
CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
CREATE TABLE broker_connections (
  id uuid PRIMARY KEY, user_id uuid, broker text, account_login text, is_active boolean DEFAULT true,
  history_synced boolean DEFAULT false, last_synced_at timestamptz
);
INSERT INTO broker_connections (id, user_id, broker, account_login, is_active, history_synced, last_synced_at) VALUES
 ('${C1}','${U1}','exness','111', true, true, '2026-11-01T10:00:00Z'),
 ('${C2}','${U1}','xm','222', true, false, NULL);
`);

await db.exec(rd("005_metaapi_lifecycle.sql"));
await db.exec(rd("005_metaapi_lifecycle.sql"));
console.log("005 applied twice (idempotent)");

const conn = async (id) => (await db.query(`SELECT * FROM broker_connections WHERE id=$1`, [id])).rows[0];

let c1 = await conn(C1);
assert.equal(c1.deploy_state, "undeployed");
assert.equal(new Date(c1.sync_cursor).toISOString(), "2026-11-01T10:00:00.000Z");
assert.ok(c1.last_seen_at);
let c2 = await conn(C2);
assert.equal(c2.sync_cursor, null);
assert.equal(c2.consecutive_failures, 0);
console.log("1. existing connections: cursor starts at last sync, nothing is deployed, owners count as seen");

await assert.rejects(db.query(`UPDATE broker_connections SET deploy_state='running' WHERE id=$1`, [C1]));
console.log("2. deploy_state only accepts undeployed, deploying, deployed");

assert.equal((await db.query(`SELECT acquire_sync_lock($1, 60) ok`, [C1])).rows[0].ok, true);
assert.equal((await db.query(`SELECT acquire_sync_lock($1, 60) ok`, [C1])).rows[0].ok, false);
assert.equal((await db.query(`SELECT acquire_sync_lock($1, 60) ok`, [C2])).rows[0].ok, true);
await db.query(`SELECT release_sync_lock($1)`, [C1]);
assert.equal((await db.query(`SELECT acquire_sync_lock($1, 60) ok`, [C1])).rows[0].ok, true);
await db.query(`UPDATE broker_connections SET sync_lock_until = now() - interval '1 second' WHERE id=$1`, [C1]);
assert.equal((await db.query(`SELECT acquire_sync_lock($1, 60) ok`, [C1])).rows[0].ok, true);
assert.equal((await db.query(`SELECT acquire_sync_lock('99999999-0000-0000-0000-000000000000', 60) ok`)).rows[0].ok, false);
console.log("3. lock: second caller is refused, release frees it, an expired lock can be taken over, unknown id is refused");

const open = async (conn, trigger, startedAgo) =>
  (await db.query(
    `INSERT INTO metaapi_usage (connection_id, user_id, meta_account_id, broker, account_login, trigger, deployed_at)
     VALUES ($1::uuid,$2::uuid,'meta-'||$1::text,'exness','111',$3, now() - ($4 || ' seconds')::interval) RETURNING id`,
    [conn, U1, trigger, String(startedAgo)])).rows[0].id;
const usage = async (id) => (await db.query(`SELECT * FROM metaapi_usage WHERE id=$1`, [id])).rows[0];

const short = await open(C1, "login", 40 * 60);
await db.query(`SELECT bump_usage($1, 0, 0, true)`, [short]);
await db.query(`SELECT bump_usage($1, 1, 3, true)`, [short]);
await db.query(`SELECT bump_usage($1, 1, 0, false)`, [short]);
await db.query(`SELECT close_usage($1, 'window_end', 6, 0.0126)`, [short]);
let u = await usage(short);
assert.equal(u.syncs, 2);
assert.equal(u.trades_imported, 3);
assert.ok(u.first_ready_at);
assert.ok(Math.abs(u.deployed_seconds - 2400) <= 2);
assert.equal(Number(u.billed_hours), 6);
assert.equal(Number(u.est_cost_usd), 0.0756);
assert.equal(u.close_reason, "window_end");
console.log("4. a 40 minute deployment is billed at the 6 hour minimum: $0.0756");

const long = await open(C1, "scheduled", 8 * 3600);
await db.query(`SELECT close_usage($1, 'sweep', 6, 0.0126)`, [long]);
u = await usage(long);
assert.equal(Number(u.billed_hours), 8);
assert.equal(Number(u.est_cost_usd), 0.1008);
console.log("5. an 8 hour deployment is billed for 8 hours: $0.1008");

const first = (await usage(long)).undeployed_at;
await db.query(`SELECT close_usage($1, 'again', 6, 0.0126)`, [long]);
u = await usage(long);
assert.equal(u.close_reason, "sweep");
assert.equal(u.undeployed_at.toISOString(), first.toISOString());
console.log("6. closing twice changes nothing");

const hourly = await open(C2, "manual", 600);
await db.query(`SELECT close_usage($1, 'window_end', 1, 0.0126)`, [hourly]);
assert.equal(Number((await usage(hourly)).billed_hours), 1);
console.log("7. with a 1 hour minimum the same 10 minutes bills 1 hour");

await open(C2, "login", 3600);
const rows = (await db.query(`SELECT * FROM metaapi_cost_by_account ORDER BY account_key`)).rows;
const a1 = rows.find((r) => r.account_key === C1);
assert.equal(Number(a1.deployments), 2);
assert.equal(Number(a1.open_deployments), 0);
assert.equal(Number(a1.billed_hours), 14);
assert.equal(Number(a1.est_cost_usd), 0.1764);
assert.equal(Number(a1.syncs), 2);
assert.equal(Number(a1.trades_imported), 3);
const a2 = rows.find((r) => r.account_key === C2);
assert.equal(Number(a2.open_deployments), 1);
assert.ok(Number(a2.deployed_hours) >= 1.1);
console.log("8. per account view adds up billed hours and cost, open windows are counted");

const daily = (await db.query(`SELECT * FROM metaapi_cost_daily`)).rows;
assert.equal(daily.length >= 1, true);
assert.equal(Number(daily.reduce((a, r) => a + Number(r.deployments), 0)), 4);
console.log("9. daily view covers every deployment");

await db.query(`DELETE FROM broker_connections WHERE id=$1`, [C2]);
const kept = (await db.query(`SELECT count(*)::int n FROM metaapi_usage WHERE connection_id IS NULL`)).rows[0].n;
assert.equal(kept, 2);
console.log("10. deleting a connection keeps its cost history");

const grants = (await db.query(`
  SELECT has_function_privilege('authenticated','acquire_sync_lock(uuid,int)','EXECUTE') a,
         has_function_privilege('anon','close_usage(uuid,text,numeric,numeric)','EXECUTE') b,
         has_function_privilege('service_role','close_usage(uuid,text,numeric,numeric)','EXECUTE') c,
         has_table_privilege('authenticated','metaapi_usage','SELECT') d,
         has_table_privilege('anon','metaapi_cost_by_account','SELECT') e`)).rows[0];
assert.deepEqual(grants, { a: false, b: false, c: true, d: false, e: false });
console.log("11. browser roles cannot call the lifecycle functions or read the cost tables");
console.log("sql5: all checks passed");
