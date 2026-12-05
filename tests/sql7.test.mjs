import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = readFileSync("/mnt/user-data/outputs/glint-journal/sql/007_mistakes.sql", "utf8");

await db.exec(`CREATE TABLE trades (id serial PRIMARY KEY, user_id text, journal_status text);
INSERT INTO trades (user_id, journal_status) VALUES ('u','complete'), ('u','incomplete');`);

await db.exec(sql);
await db.exec(sql);
console.log("1. the migration applies cleanly and can be run twice");

let r = (await db.query(`SELECT mistakes FROM trades ORDER BY id`)).rows;
assert.deepEqual(r.map((x) => x.mistakes), [null, null]);
console.log("2. existing trades get no mistakes");

await db.query(`UPDATE trades SET mistakes = ARRAY['entered_early','moved_stop'] WHERE id = 1`);
r = (await db.query(`SELECT mistakes FROM trades WHERE id = 1`)).rows;
assert.deepEqual(r[0].mistakes, ["entered_early", "moved_stop"]);
await db.query(`UPDATE trades SET mistakes = NULL WHERE id = 1`);
r = (await db.query(`SELECT mistakes FROM trades WHERE id = 1`)).rows;
assert.equal(r[0].mistakes, null);
console.log("3. picks can be saved and cleared");
console.log("sql7: all checks passed");
