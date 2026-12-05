import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = readFileSync("/mnt/user-data/outputs/glint-journal/sql/008_reconnect_cooldown.sql", "utf8");

await db.exec(`
CREATE TABLE broker_connections (id text PRIMARY KEY, is_active boolean, deploy_state text, last_window_ended_at timestamptz, sync_status text, sync_lock_until timestamptz);
CREATE TABLE metaapi_usage (id serial PRIMARY KEY, connection_id text, deployed_at timestamptz, close_reason text);
INSERT INTO broker_connections VALUES
  ('stuck', true, 'undeployed', now() - interval '1 hour', 'success', NULL),
  ('live', true, 'deployed', now() - interval '1 hour', 'success', NULL),
  ('fresh', true, 'undeployed', NULL, 'deploying', NULL),
  ('old', false, 'undeployed', now() - interval '3 days', 'disconnected', NULL),
  ('failed', false, 'undeployed', now() - interval '1 hour', 'disconnected', NULL);
INSERT INTO metaapi_usage (connection_id, deployed_at, close_reason) VALUES
  ('stuck', now() - interval '7 hours', 'window_end'),
  ('old', now() - interval '3 days', 'window_end'),
  ('failed', now() - interval '2 hours', 'connect_failed');
`);

await db.exec(sql);
await db.exec(sql);
console.log("1. the migration applies cleanly and can be run twice");

const rows = Object.fromEntries((await db.query(`SELECT id, is_active, sync_status, reconnect_available_at FROM broker_connections`)).rows.map((r) => [r.id, r]));
assert.equal(rows.stuck.is_active, false);
assert.equal(rows.stuck.sync_status, "disconnected");
assert.equal(rows.live.is_active, true);
assert.equal(rows.fresh.is_active, true);
console.log("2. only connected accounts without a running window are disconnected");

const hoursLeft = (r) => (new Date(r.reconnect_available_at).getTime() - Date.now()) / 3600000;
assert.ok(hoursLeft(rows.stuck) > 16.9 && hoursLeft(rows.stuck) < 17.1);
console.log("3. the wait is 24 hours from the start of the last window");

assert.equal(rows.old.reconnect_available_at, null);
assert.equal(rows.failed.reconnect_available_at, null);
assert.equal(rows.live.reconnect_available_at, null);
console.log("4. an old window, a failed start and a live account get no wait");
console.log("sql8: all checks passed");
