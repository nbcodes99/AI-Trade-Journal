import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = readFileSync("/mnt/user-data/outputs/glint-journal/sql/006_setup_from_strategy.sql", "utf8");

await db.exec(`
CREATE TABLE trades (id serial PRIMARY KEY, user_id text, strategy text, setup text, journal_status text);
INSERT INTO trades (user_id, strategy, setup, journal_status) VALUES
 ('u','Breakout retest',NULL,'complete'),
 ('u','  Liquidity sweep  ','','complete'),
 ('u','Trend follow','Manual pick','complete'),
 ('u',NULL,NULL,'incomplete'),
 ('u','   ',NULL,'incomplete');
`);

await db.exec(sql);
await db.exec(sql);
const rows = async () => (await db.query(`SELECT id, strategy, setup FROM trades ORDER BY id`)).rows;

let r = await rows();
assert.equal(r[0].setup, "Breakout retest");
assert.equal(r[1].setup, "Liquidity sweep");
assert.equal(r[2].setup, "Manual pick");
assert.equal(r[3].setup, null);
assert.equal(r[4].setup, null);
console.log("1. backfill fills missing setups from the strategy, trims it, leaves hand-picked setups and empty strategies alone (applied twice)");

await db.query(`UPDATE trades SET strategy='Range fade' WHERE id=4`);
assert.equal((await rows())[3].setup, "Range fade");
console.log("2. the carousel saving a strategy on an incomplete trade sets the setup");

await db.query(`UPDATE trades SET strategy='Breakout retest v2' WHERE id=1`);
assert.equal((await rows())[0].setup, "Breakout retest v2");
console.log("3. editing the strategy updates a setup that was only ever copied from it");

await db.query(`UPDATE trades SET strategy='Something else' WHERE id=3`);
assert.equal((await rows())[2].setup, "Something else");
console.log("4. editing the strategy of a trade whose setup was not touched in that update follows the strategy");

await db.query(`UPDATE trades SET strategy='Edited', setup='Chosen by hand' WHERE id=3`);
assert.equal((await rows())[2].setup, "Chosen by hand");
console.log("5. when setup and strategy are both changed in one update, the explicit setup wins");

await db.query(`UPDATE trades SET journal_status='complete' WHERE id=4`);
assert.equal((await rows())[3].setup, "Range fade");
console.log("6. unrelated updates keep the setup");

await db.query(`INSERT INTO trades (user_id, strategy) VALUES ('u','New trade strategy')`);
assert.equal((await rows())[5].setup, "New trade strategy");
await db.query(`INSERT INTO trades (user_id, strategy, setup) VALUES ('u','A','B')`);
assert.equal((await rows())[6].setup, "B");
console.log("7. inserts copy the strategy only when no setup was given");

await db.query(`UPDATE trades SET strategy=NULL WHERE id=1`);
assert.equal((await rows())[0].setup, "Breakout retest v2");
console.log("8. clearing the strategy does not wipe the setup");
console.log("sql6: all checks passed");
