import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { broker_connections: [] as any[], profiles: [] as any[], broker_trade_ids: [] as any[] } as Record<string, any[]>,
  meta: {
    createMetaAccount: vi.fn(), deployMetaAccount: vi.fn(), getMetaAccount: vi.fn(), deleteMetaAccount: vi.fn(),
    undeployMetaAccount: vi.fn(), findMetaAccountByName: vi.fn(), probeAccountInfo: vi.fn(),
    isTimeoutError: (e: any) => e?.name === "TimeoutError" || e?.name === "AbortError" || e?.code === 23,
  },
  lastWindow: vi.fn(),
  decrypt: vi.fn(),
  startWindow: vi.fn(),
  dropWindowRecord: vi.fn(),
  planConnection: vi.fn(),
  triggerUserSync: vi.fn(),
  runCronTick: vi.fn(),
  syncBrokerTrades: vi.fn(),
  afterJobs: [] as (() => Promise<void>)[],
  failWrites: 0,
  failRead: false,
  failTable: "" as string,
  missingColumn: false,
  updateCalls: 0,
}));

vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => { h.afterJobs.push(fn); } }));
vi.mock("@/lib/metaLifecycle", () => ({ startWindow: h.startWindow, dropWindowRecord: h.dropWindowRecord }));
vi.mock("@/lib/syncScheduler", () => ({ planConnection: h.planConnection, triggerUserSync: h.triggerUserSync, runCronTick: h.runCronTick }));
vi.mock("@/lib/brokerSync", () => ({ syncBrokerTrades: h.syncBrokerTrades }));
vi.mock("@/lib/metaUsage", () => ({ lastCountedWindowStart: h.lastWindow }));

vi.mock("@/lib/metaapi", () => h.meta);
vi.mock("@/lib/encryption", () => ({ decrypt: h.decrypt, encrypt: (s: string) => s }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const filters: ((r: any) => boolean)[] = [];
      let mode: "select" | "update" | "delete" | "insert" = "select";
      let patch: any = {};
      let one: "single" | "maybe" | null = null;
      const q: any = {
        select: () => q,
        gte: (c: string, v: any) => (filters.push((r) => r[c] >= v), q),
        eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q),
        neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), q),
        in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), q),
        update: (p: any) => ((mode = "update"), (patch = p), q),
        insert: (p: any) => ((mode = "insert"), (patch = p), q),
        delete: () => ((mode = "delete"), q),
        single: () => ((one = "single"), q),
        maybeSingle: () => ((one = "maybe"), q),
        then: (res: any, rej: any) =>
          Promise.resolve().then(() => {
            if (mode === "insert") { const made = { id: "new-conn", ...patch }; (h.db[table] ||= []).push(made); return one === "single" ? { data: made, error: null } : { data: null, error: null }; }
            const rows = (h.db[table] ||= []).filter((r) => filters.every((f) => f(r)));
            if (mode === "update" && "reconnect_available_at" in patch) { h.updateCalls++; if (h.missingColumn) return { data: null, error: { message: "Could not find the 'reconnect_available_at' column of 'broker_connections' in the schema cache" } }; }
            if (mode === "update" && patch.is_active === false && h.failWrites > 0) { h.failWrites--; return { data: null, error: { message: "TypeError: fetch failed" } }; }
            if (mode === "select" && one && h.failRead && (!h.failTable || h.failTable === table)) return { data: null, error: { message: "TypeError: fetch failed" } };
            if (mode === "update") { rows.forEach((r) => Object.assign(r, patch)); return { data: null, error: null }; }
            if (mode === "delete") { h.db[table] = h.db[table].filter((r) => !rows.includes(r)); return { data: null, error: null }; }
            if (one === "single") return { data: rows[0] ?? null, error: rows[0] ? null : { message: "none" } };
            if (one === "maybe") return { data: rows[0] ?? null, error: null };
            return { data: rows.map((r) => ({ ...r })), error: null };
          }).then(res, rej),
      };
      return q;
    },
  }),
}));

import { POST as reconnect } from "./routes/reconnect";
import { DELETE as remove } from "./routes/remove";
import { POST as connect } from "./routes/connect";
import { DELETE as disconnect } from "./routes/disconnect";
import { GET as statusRoute } from "./routes/status";
import { POST as syncRoute } from "./routes/sync";
import { POST as syncAll, GET as syncAllStatus } from "./routes/syncAll";
import { GET as cron } from "./routes/cron";
import { GET as usage } from "./routes/usage";
import { GET as diagnose } from "./routes/diagnose";

const row = (o: any = {}) => ({ id: "c1", user_id: "u1", broker: "exness", account_login: "111", server_name: "Exness-MT5Real", platform: "mt5", account_password_enc: "secret", meta_account_id: "old-meta", is_active: false, sync_status: "disconnected", sync_error: "x", history_synced: true, account_balance: 0, ...o });
const call = (fn: any, body: any, id = "c1") => fn(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const missing = () => Object.assign(new Error("Failed to get account: 404"), { status: 404 });
const timeoutErr = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError", code: 23 });
const netErr = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });

beforeEach(() => {
  h.db.broker_connections = [row()];
  h.db.profiles = [{ id: "u1", plan: "pro" }];
  h.db.broker_trade_ids = [];
  h.decrypt.mockReset().mockReturnValue("plain-pass");
  h.meta.createMetaAccount.mockReset().mockResolvedValue({ id: "new-meta" });
  h.meta.deployMetaAccount.mockReset().mockResolvedValue(undefined);
  h.meta.getMetaAccount.mockReset().mockRejectedValue(missing());
  h.meta.deleteMetaAccount.mockReset().mockResolvedValue(undefined);
  h.meta.undeployMetaAccount.mockReset().mockResolvedValue(undefined);
  h.meta.probeAccountInfo.mockReset().mockResolvedValue({ ok: true, region: "london", status: 200, body: null, error: null, ms: 12 });
  h.meta.findMetaAccountByName.mockReset().mockResolvedValue(null);
  h.lastWindow.mockReset().mockResolvedValue(null);
  h.startWindow.mockReset().mockResolvedValue({});
  h.dropWindowRecord.mockReset().mockResolvedValue(null);
  h.planConnection.mockReset();
  h.triggerUserSync.mockReset();
  h.runCronTick.mockReset();
  h.syncBrokerTrades.mockReset().mockResolvedValue({ synced: 0, skipped: 0 });
  h.afterJobs.length = 0;
  h.failWrites = 0;
  h.failRead = false;
  h.failTable = "";
  h.missingColumn = false;
  h.updateCalls = 0;
  delete process.env.CRON_SECRET;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("reconnect route", () => {
  it("recreates the MetaApi account from the saved password and reactivates the same row", async () => {
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.createMetaAccount).toHaveBeenCalledWith(expect.objectContaining({ login: "111", password: "plain-pass", server: "Exness-MT5Real", platform: "mt5" }));
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ id: "c1", meta_account_id: "new-meta", broker: "exness" }), "reconnect");
    expect(h.meta.deployMetaAccount).not.toHaveBeenCalled();
    expect(h.db.broker_connections).toHaveLength(1);
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: true, sync_status: "deploying", sync_error: null, history_synced: false, meta_account_id: "new-meta", deploy_state: "undeployed", consecutive_failures: 0, sync_cursor: null, last_window_ended_at: null, reconnect_available_at: null });
  });

  it("looks for an account MetaApi already has under the same name, login and server before creating a new one", async () => {
    h.meta.findMetaAccountByName.mockResolvedValue({ id: "found-meta" });
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.findMetaAccountByName).toHaveBeenCalledWith({ name: "Glint_u1_exness", login: "111", server: "Exness-MT5Real" });
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "found-meta" }), "reconnect");
  });

  it("a timeout while creating gives a plain 504 and is not retried, so no duplicate account is made", async () => {
    h.meta.createMetaAccount.mockRejectedValue(timeoutErr());
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(504);
    expect((await res.json()).error).toMatch(/took too long/);
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(1);
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: false, sync_status: "disconnected" });
  });

  it("when the profile cannot be read it says the database is unreachable, never 'Pro subscription required'", async () => {
    h.failRead = true;
    h.failTable = "profiles";
    const res = await call(reconnect, { userId: "u1" });
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body.error).toMatch(/could not reach the database.*press Reconnect again/i);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("when the connection cannot be read it does not say 'Connection not found'", async () => {
    h.failRead = true;
    h.failTable = "broker_connections";
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(503);
    expect((await res.json()).error).not.toMatch(/not found/i);
  });

  it("a missing column says which SQL file to run instead of showing the raw database error", async () => {
    h.missingColumn = true;
    const res = await call(reconnect, { userId: "u1" });
    expect((await res.json()).error).toMatch(/Run sql\/008_reconnect_cooldown\.sql in the Supabase SQL editor/);
  });

  it("a timeout while creating, when MetaApi did finish the account, picks that account up and carries on", async () => {
    h.meta.findMetaAccountByName.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "late-meta" });
    h.meta.createMetaAccount.mockRejectedValue(timeoutErr());
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "late-meta" }), "reconnect");
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(1);
  });

  it("a timeout while checking the saved account never falls through to creating a new one", async () => {
    h.meta.getMetaAccount.mockRejectedValue(timeoutErr());
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(504);
    expect(h.meta.getMetaAccount).toHaveBeenCalledTimes(3);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("only a 404 means the saved account is gone, any other MetaApi error stops the reconnect", async () => {
    h.meta.getMetaAccount.mockRejectedValue(Object.assign(new Error("Failed to get account: 500"), { status: 500 }));
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(500);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("a window that cannot be started puts the row back to disconnected with the reason", async () => {
    h.startWindow.mockRejectedValue(new Error("deploy refused"));
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(500);
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: false, sync_status: "disconnected", sync_error: "deploy refused", deploy_state: "undeployed" });
    expect(h.db.broker_connections[0].reconnect_available_at ?? null).toBeNull();
  });

  it("refuses until the 24 hour wait is over and says how long is left", async () => {
    h.db.broker_connections = [row({ reconnect_available_at: new Date(Date.now() + 18 * 3600000 + 20 * 60000).toISOString() })];
    const res = await call(reconnect, { userId: "u1" });
    const body = await res.json();
    expect(res.status).toBe(429);
    expect(body.error).toMatch(/reconnect in 18h 2\dm/);
    expect(body.availableAt).toBeTruthy();
    expect(h.meta.getMetaAccount).not.toHaveBeenCalled();
    expect(h.startWindow).not.toHaveBeenCalled();
    expect(h.db.broker_connections[0].is_active).toBe(false);
  });

  it("works once the wait has passed and clears it", async () => {
    h.db.broker_connections = [row({ reconnect_available_at: new Date(Date.now() - 60000).toISOString() })];
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.db.broker_connections[0].reconnect_available_at).toBeNull();
  });

  it("reuses the MetaApi account when it still exists (for example a failed delete while offline)", async () => {
    h.meta.getMetaAccount.mockResolvedValue({ state: "UNDEPLOYED" });
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "old-meta" }), "reconnect");
    expect(h.db.broker_connections[0].meta_account_id).toBe("old-meta");
  });

  it("returns a clear 503 and leaves the row disconnected when MetaApi cannot be reached, after retrying", async () => {
    h.meta.createMetaAccount.mockRejectedValue(netErr());
    const res = await call(reconnect, { userId: "u1" });
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body.error).toMatch(/Can't reach MetaApi/);
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(3);
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: false, sync_status: "disconnected" });
  });

  it("recovers when the network drops once and then comes back", async () => {
    h.meta.createMetaAccount.mockRejectedValueOnce(netErr()).mockResolvedValue({ id: "new-meta" });
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(2);
  });

  it("a network error while checking the old account does not fall through to creating a duplicate", async () => {
    h.meta.getMetaAccount.mockRejectedValue(netErr());
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(503);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("passes real MetaApi errors through without retrying", async () => {
    h.meta.createMetaAccount.mockRejectedValue(new Error("Invalid account credentials"));
    const res = await call(reconnect, { userId: "u1" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Invalid account credentials");
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(1);
  });

  it("guards: unknown, other user's, already active, not pro, same-broker clash, unreadable password", async () => {
    expect((await call(reconnect, { userId: "u1" }, "nope")).status).toBe(404);
    expect((await call(reconnect, { userId: "u2" })).status).toBe(404);
    expect((await call(reconnect, {})).status).toBe(400);

    h.db.broker_connections = [row({ is_active: true })];
    expect((await call(reconnect, { userId: "u1" })).status).toBe(400);

    h.db.broker_connections = [row()];
    h.db.profiles = [{ id: "u1", plan: "free" }];
    expect((await call(reconnect, { userId: "u1" })).status).toBe(403);

    h.db.profiles = [{ id: "u1", plan: "pro" }];
    h.db.broker_connections = [row(), row({ id: "c2", account_login: "999", is_active: true, sync_status: "success" })];
    const clash = await call(reconnect, { userId: "u1" });
    expect(clash.status).toBe(400);
    expect((await clash.json()).error).toMatch(/Another account/);

    h.db.broker_connections = [row()];
    h.decrypt.mockImplementation(() => { throw new Error("bad"); });
    expect((await call(reconnect, { userId: "u1" })).status).toBe(422);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });
});

describe("remove route", () => {
  it("refuses to remove a connected account", async () => {
    h.db.broker_connections = [row({ is_active: true })];
    const res = await call(remove, { userId: "u1" });
    expect(res.status).toBe(400);
    expect(h.db.broker_connections).toHaveLength(1);
  });

  it("deletes the account and stale copies, keeps trade keys detached so nothing re-imports, and leaves other accounts alone", async () => {
    h.db.broker_connections = [
      row(),
      row({ id: "stale", created_at: "old" }),
      row({ id: "other", account_login: "222", meta_account_id: "other-meta" }),
      row({ id: "live", broker: "xm", is_active: true, meta_account_id: "live-meta" }),
      row({ id: "theirs", user_id: "u2", meta_account_id: "theirs-meta" }),
    ];
    h.db.broker_trade_ids = [
      { broker_trade_id: "exness:111:1", user_id: "u1", broker_connection_id: "c1", trade_id: "t1" },
      { broker_trade_id: "exness:111:2", user_id: "u1", broker_connection_id: "stale", trade_id: "t2" },
      { broker_trade_id: "exness:222:9", user_id: "u1", broker_connection_id: "other", trade_id: "t3" },
    ];
    const res = await call(remove, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.db.broker_connections.map((r) => r.id).sort()).toEqual(["live", "other", "theirs"]);
    expect(h.db.broker_trade_ids.map((r) => [r.broker_trade_id, r.broker_connection_id])).toEqual([
      ["exness:111:1", null], ["exness:111:2", null], ["exness:222:9", "other"],
    ]);
    expect(h.meta.deleteMetaAccount).toHaveBeenCalledWith("old-meta");
  });

  it("keeps the MetaApi account when another connection still uses it", async () => {
    h.db.broker_connections = [row(), row({ id: "twin", account_login: "999", is_active: true })];
    const res = await call(remove, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.deleteMetaAccount).not.toHaveBeenCalled();
    expect(h.db.broker_connections.map((r) => r.id)).toEqual(["twin"]);
  });

  it("deletes the MetaApi account when only the rows being removed use it", async () => {
    h.db.broker_connections = [row(), row({ id: "stale", created_at: "old" })];
    await call(remove, { userId: "u1" });
    expect(h.meta.deleteMetaAccount).toHaveBeenCalledWith("old-meta");
  });

  it("still removes when MetaApi cannot be reached", async () => {
    h.meta.deleteMetaAccount.mockRejectedValue(netErr());
    const res = await call(remove, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.db.broker_connections).toHaveLength(0);
  });

  it("another user cannot remove my account", async () => {
    const res = await call(remove, { userId: "u2" });
    expect(res.status).toBe(404);
    expect(h.db.broker_connections).toHaveLength(1);
  });
});

const req = (body?: any, url = "http://x/y") => new Request(url, { method: "POST", body: JSON.stringify(body ?? {}) });
const ctx = (id = "c1") => ({ params: Promise.resolve({ id }) });
const runAfter = async () => { for (const j of h.afterJobs.splice(0)) await j(); };

describe("connect route", () => {
  const body = { userId: "u1", broker: "exness", brokerDisplayName: "Exness", accountLogin: "111", accountPassword: "pw", serverName: "S", platform: "mt5" };
  beforeEach(() => { h.db.broker_connections = []; });

  it("creates the account, saves the row, and opens one managed window instead of deploying directly", async () => {
    const res = await connect(req(body));
    expect(res.status).toBe(200);
    expect(h.meta.createMetaAccount).toHaveBeenCalledTimes(1);
    expect(h.meta.deployMetaAccount).not.toHaveBeenCalled();
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "new-meta", user_id: "u1" }), "connect");
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: true, sync_status: "deploying", deploy_state: "undeployed", account_password_enc: "pw" });
  });

  it("if the window cannot be started, the MetaApi account and the row are removed again", async () => {
    h.startWindow.mockRejectedValue(new Error("deploy refused"));
    const res = await connect(req(body));
    expect(res.status).toBe(500);
    expect(h.meta.deleteMetaAccount).toHaveBeenCalledWith("new-meta");
    expect(h.db.broker_connections).toHaveLength(0);
  });

  it("an account that already had a window in the last 24 hours cannot be connected again by removing it", async () => {
    h.lastWindow.mockResolvedValue(new Date(Date.now() - 6 * 3600000));
    const res = await connect(req(body));
    const out = await res.json();
    expect(res.status).toBe(429);
    expect(out.error).toMatch(/connect it again in 1[78]h/);
    expect(h.lastWindow).toHaveBeenCalledWith("u1", "exness", "111", 24);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
    expect(h.db.broker_connections).toHaveLength(0);
  });

  it("an old window outside the 24 hours does not block a new connection", async () => {
    h.lastWindow.mockResolvedValue(new Date(Date.now() - 25 * 3600000));
    expect((await connect(req(body))).status).toBe(200);
  });

  it("a timeout while creating gives a plain 504", async () => {
    h.meta.createMetaAccount.mockRejectedValue(timeoutErr());
    const res = await connect(req(body));
    expect(res.status).toBe(504);
    expect((await res.json()).error).toMatch(/took too long/);
  });

  it("a timeout while creating, when MetaApi did finish the account, uses that account instead of failing", async () => {
    h.meta.createMetaAccount.mockRejectedValue(timeoutErr());
    h.meta.findMetaAccountByName.mockResolvedValue({ id: "late-meta" });
    const res = await connect(req(body));
    expect(res.status).toBe(200);
    expect(h.meta.findMetaAccountByName).toHaveBeenCalledWith(expect.objectContaining({ login: "111" }));
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "late-meta" }), "connect");
    expect(h.db.broker_connections.at(-1)).toMatchObject({ meta_account_id: "late-meta", is_active: true });
  });

  it("an 'already exists' answer from MetaApi uses the account that is already there", async () => {
    h.meta.createMetaAccount.mockRejectedValue(new Error("Specified account already exists"));
    h.meta.findMetaAccountByName.mockResolvedValue({ id: "old-meta" });
    expect((await connect(req(body))).status).toBe(200);
    expect(h.startWindow).toHaveBeenCalledWith(expect.objectContaining({ meta_account_id: "old-meta" }), "connect");
  });

  it("an unrelated MetaApi error is not looked up, it is shown as it is", async () => {
    h.meta.createMetaAccount.mockRejectedValue(new Error("Invalid server"));
    const res = await connect(req(body));
    expect(res.status).toBe(500);
    expect(h.meta.findMetaAccountByName).not.toHaveBeenCalled();
  });

  it("when the profile cannot be read, connect says the database is unreachable instead of asking for Pro", async () => {
    h.failRead = true;
    h.failTable = "profiles";
    const res = await connect(req(body));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/press Connect again/i);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("free plan is refused before anything is created", async () => {
    h.db.profiles = [{ id: "u1", plan: "free" }];
    expect((await connect(req(body))).status).toBe(403);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });
});

describe("disconnect route", () => {
  it("undeploys but keeps the MetaApi account, so Reconnect never has to create it again", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "deployed", deployed_at: "2026-11-10T08:00:00.000Z", current_usage_id: "u-1", sync_status: "success" })];
    const res = await call(disconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.undeployMetaAccount).toHaveBeenCalledWith("old-meta");
    expect(h.meta.deleteMetaAccount).not.toHaveBeenCalled();
    expect(h.dropWindowRecord).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "disconnect");
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: false, sync_status: "disconnected", account_balance: 0 });
  });

  it("does not stop a MetaApi account that another connected row is using", async () => {
    h.db.broker_connections = [
      row({ is_active: true, deploy_state: "undeployed", sync_status: "success" }),
      row({ id: "twin", is_active: true, deploy_state: "deployed" }),
    ];
    const res = await call(disconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.meta.undeployMetaAccount).not.toHaveBeenCalled();
    expect(h.db.broker_connections[0].is_active).toBe(false);
    expect(h.db.broker_connections[1].is_active).toBe(true);
  });

  it("a save that fails once is tried again, and the answer is success only because it really saved", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "undeployed", sync_status: "success" })];
    h.failWrites = 1;
    const res = await call(disconnect, { userId: "u1" });
    expect(res.status).toBe(200);
    expect(h.db.broker_connections[0]).toMatchObject({ is_active: false, sync_status: "disconnected" });
  });

  it("a save that never goes through is an error, never a success, and the row is left active", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "undeployed", sync_status: "success" })];
    h.failWrites = 5;
    const res = await call(disconnect, { userId: "u1" });
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/Press Disconnect again/);
    expect(h.db.broker_connections[0].is_active).toBe(true);
  });

  it("a missing column says which SQL file to run, and is not retried", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "undeployed", sync_status: "success" })];
    h.missingColumn = true;
    const res = await call(disconnect, { userId: "u1" });
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).toMatch(/Run sql\/008_reconnect_cooldown\.sql in the Supabase SQL editor/);
    expect(h.updateCalls).toBe(1);
    expect(h.db.broker_connections[0].is_active).toBe(true);
  });

  it("a database that cannot be read says so, instead of claiming the connection does not exist", async () => {
    h.failRead = true;
    const res = await call(disconnect, { userId: "u1" });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/could not reach the database/);
    expect(h.meta.undeployMetaAccount).not.toHaveBeenCalled();
  });

  it("starts the 24 hour wait from when the window started, because that window is already paid for", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "deployed", deployed_at: "2026-11-10T08:00:00.000Z", sync_status: "success" })];
    const body = await (await call(disconnect, { userId: "u1" })).json();
    expect(h.db.broker_connections[0].reconnect_available_at).toBe("2026-11-11T08:00:00.000Z");
    expect(body.reconnectAvailableAt).toBe("2026-11-11T08:00:00.000Z");
  });

  it("does not touch the window log or start a wait when nothing was deployed", async () => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "undeployed" })];
    await call(disconnect, { userId: "u1" });
    expect(h.dropWindowRecord).not.toHaveBeenCalled();
    expect(h.db.broker_connections[0].reconnect_available_at).toBeNull();
  });

  it("still disconnects when MetaApi cannot be reached", async () => {
    h.meta.undeployMetaAccount.mockRejectedValue(netErr());
    h.db.broker_connections = [row({ is_active: true })];
    expect((await call(disconnect, { userId: "u1" })).status).toBe(200);
    expect(h.db.broker_connections[0].is_active).toBe(false);
  });
});

describe("manual sync route", () => {
  beforeEach(() => { h.db.broker_connections = [row({ is_active: true, sync_status: "success" })]; });
  const plan = (action: string, extra: any = {}, run = async () => new Map([["c1", { synced: 3, skipped: 1 }]])) =>
    h.triggerUserSync.mockResolvedValue({ results: [{ connectionId: "c1", action, ...extra }], work: ["c1"], run });

  it("deployed account: waits for the sync and returns the counts", async () => {
    plan("sync");
    const res = await call(syncRoute, { userId: "u1" });
    expect(await res.json()).toMatchObject({ success: true, synced: 3, skipped: 1 });
    expect(h.triggerUserSync).toHaveBeenCalledWith("u1", "manual", "c1");
    expect(h.afterJobs).toHaveLength(0);
  });

  it("account still connecting: answers at once, the import finishes in the background", async () => {
    const run = vi.fn().mockResolvedValue(new Map());
    plan("resume", {}, run);
    const res = await call(syncRoute, { userId: "u1" });
    expect(await res.json()).toMatchObject({ success: true, started: true });
    expect(run).not.toHaveBeenCalled();
    await runAfter();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a window that has ended is closed and reported, never restarted", async () => {
    plan("undeploy", { reason: "window_end" });
    const body = await (await call(syncRoute, { userId: "u1" })).json();
    expect(body).toMatchObject({ success: true, ended: true });
    expect(h.afterJobs).toHaveLength(0);
  });

  it("a connection that is still starting gets a readable message", async () => {
    plan("skip", { reason: "starting" });
    const body = await (await call(syncRoute, { userId: "u1" })).json();
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/Still connecting/);
  });

  it("already fresh is a success with nothing to do", async () => {
    plan("skip", { reason: "fresh" });
    expect(await (await call(syncRoute, { userId: "u1" })).json()).toMatchObject({ success: true, fresh: true });
  });

  it("someone else's connection is refused", async () => {
    expect((await call(syncRoute, { userId: "u2" })).status).toBe(403);
    expect(h.triggerUserSync).not.toHaveBeenCalled();
  });
});

describe("sync-all (login, dashboard, journal)", () => {
  it("returns immediately and runs the work after the response", async () => {
    const run = vi.fn().mockResolvedValue(new Map());
    h.triggerUserSync.mockResolvedValue({ results: [{ connectionId: "c1", action: "sync" }], work: ["c1"], closing: [], run });
    const res = await syncAll(req({ userId: "u1", trigger: "login" }));
    expect(await res.json()).toMatchObject({ success: true, working: true });
    expect(h.triggerUserSync).toHaveBeenCalledWith("u1", "login", undefined, { deferEnd: true });
    expect(run).not.toHaveBeenCalled();
    await runAfter();
    expect(run).toHaveBeenCalled();
  });

  it("fresh data means no background work at all", async () => {
    h.triggerUserSync.mockResolvedValue({ results: [{ connectionId: "c1", action: "skip", reason: "fresh" }], work: [], closing: [], run: vi.fn() });
    const body = await (await syncAll(req({ userId: "u1", trigger: "dashboard" }))).json();
    expect(body.working).toBe(false);
    expect(h.afterJobs).toHaveLength(0);
  });

  it("a window that has ended is closed in the background, so the visit is never kept waiting for it", async () => {
    const run = vi.fn().mockResolvedValue(new Map());
    h.triggerUserSync.mockResolvedValue({ results: [{ connectionId: "c1", action: "undeploy", reason: "window_end" }], work: [], closing: ["c1"], run });
    const body = await (await syncAll(req({ userId: "u1", trigger: "dashboard" }))).json();
    expect(body.working).toBe(true);
    expect(run).not.toHaveBeenCalled();
    await runAfter();
    expect(run).toHaveBeenCalled();
  });

  it("an unknown trigger name is treated as a dashboard open, never as a manual refresh", async () => {
    h.triggerUserSync.mockResolvedValue({ results: [], work: [], closing: [], run: vi.fn() });
    await syncAll(req({ userId: "u1", trigger: "scheduled" }));
    expect(h.triggerUserSync).toHaveBeenCalledWith("u1", "dashboard", undefined, { deferEnd: true });
  });

  it("needs a user", async () => {
    expect((await syncAll(req({}))).status).toBe(400);
  });

  it("GET reports whether anything is still syncing and the newest sync time", async () => {
    h.db.broker_connections = [
      row({ is_active: true, sync_status: "syncing", last_synced_at: "2026-11-10T10:00:00Z" }),
      row({ id: "c2", is_active: true, sync_status: "success", last_synced_at: "2026-11-10T11:00:00Z" }),
    ];
    const res = await syncAllStatus(new Request("http://x/api/brokers/sync-all?userId=u1"));
    expect(await res.json()).toEqual({ syncing: true, lastSyncedAt: "2026-11-10T11:00:00Z" });
  });
});

describe("status route", () => {
  const get = (id = "c1") => statusRoute(new Request(`http://x/s?userId=u1`), ctx(id));

  it("a database that cannot be read is a 503, not a 404, so the page tries again later", async () => {
    h.failRead = true;
    const res = await get();
    expect(res.status).toBe(503);
  });

  it("reads the database only and never calls MetaApi", async () => {
    h.db.broker_connections = [row({ is_active: true, sync_status: "success", deploy_state: "undeployed" })];
    const res = await get();
    expect(await res.json()).toMatchObject({ status: "idle" });
    expect(h.meta.getMetaAccount).not.toHaveBeenCalled();
    expect(h.planConnection).not.toHaveBeenCalled();
  });

  it("a connected account whose window ran out is closed and the new state comes back", async () => {
    h.db.broker_connections = [row({ is_active: true, sync_status: "success", deploy_state: "deployed", window_ends_at: new Date(Date.now() - 60000).toISOString() })];
    h.planConnection.mockImplementation(async (c: any) => {
      Object.assign(h.db.broker_connections[0], { is_active: false, sync_status: "disconnected", deploy_state: "undeployed" });
      return { plan: { action: "undeploy" }, run: false };
    });
    const body = await (await get()).json();
    expect(h.planConnection).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "status");
    expect(body.connection).toMatchObject({ is_active: false, sync_status: "disconnected" });
    expect(body.status).toBe("idle");
  });

  it("a connecting account nudges the sync in the background", async () => {
    h.db.broker_connections = [row({ is_active: true, sync_status: "deploying", deploy_state: "deploying" })];
    h.planConnection.mockResolvedValue({ plan: { action: "resume" }, run: true });
    await get();
    expect(h.planConnection).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "status");
    await runAfter();
    expect(h.syncBrokerTrades).toHaveBeenCalledWith("c1", { trigger: "status" });
  });

  it("does nothing while another run holds the lock", async () => {
    h.db.broker_connections = [row({ is_active: true, sync_status: "syncing", sync_lock_until: new Date(Date.now() + 60000).toISOString() })];
    await get();
    expect(h.planConnection).not.toHaveBeenCalled();
    expect(h.afterJobs).toHaveLength(0);
  });

  it("a syncing status with nobody running is reset so the page stops spinning", async () => {
    h.db.broker_connections = [row({ is_active: true, sync_status: "syncing", history_synced: true })];
    h.planConnection.mockResolvedValue({ plan: { action: "skip" }, run: false });
    const body = await (await get()).json();
    expect(body.connection.sync_status).toBe("success");
    expect(h.db.broker_connections[0].sync_status).toBe("success");
  });

  it("another user gets 404", async () => {
    h.db.broker_connections = [row({ is_active: true })];
    expect((await statusRoute(new Request("http://x/s?userId=u2"), ctx())).status).toBe(404);
  });
});

describe("cron and usage routes", () => {
  it("cron runs the tick, and refuses a wrong secret when one is set", async () => {
    h.runCronTick.mockResolvedValue({ undeployed: 1 });
    expect((await cron(new Request("http://x"))).status).toBe(200);
    process.env.CRON_SECRET = "s3";
    expect((await cron(new Request("http://x", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    const ok = await cron(new Request("http://x", { headers: { authorization: "Bearer s3" } }));
    expect(await ok.json()).toMatchObject({ success: true, undeployed: 1 });
  });

  it("usage report is closed without a secret", async () => {
    expect((await usage(new Request("http://x"))).status).toBe(401);
    process.env.CRON_SECRET = "s3";
    expect((await usage(new Request("http://x"))).status).toBe(401);
    expect((await usage(new Request("http://x", { headers: { authorization: "wrong" } }))).status).toBe(401);
  });
});

describe("prop firm accounts", () => {
  const body = (o: any = {}) => ({ userId: "u1", broker: "prop", brokerDisplayName: "FTMO", accountLogin: "5001", accountPassword: "pw", serverName: "FTMO-Server3", platform: "mt5", ...o });
  const post = (b: any) => connect(new Request("http://x", { method: "POST", body: JSON.stringify(b) }));

  it("needs a firm name", async () => {
    h.db.broker_connections = [];
    const res = await post(body({ brokerDisplayName: "  " }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/prop firm/);
    expect(h.meta.createMetaAccount).not.toHaveBeenCalled();
  });

  it("saves the firm name as the display name and puts the login in the MetaApi account name", async () => {
    h.db.broker_connections = [];
    const res = await post(body({ brokerDisplayName: "  FTMO  " }));
    expect(res.status).toBe(200);
    expect(h.meta.createMetaAccount).toHaveBeenCalledWith(expect.objectContaining({ login: "5001", server: "FTMO-Server3", name: "Glint_" + "u1".slice(0, 8) + "_prop_5001" }));
    expect(h.db.broker_connections[0]).toMatchObject({ broker: "prop", broker_display_name: "FTMO", account_login: "5001" });
  });

  it("allows several prop accounts but not the same login twice", async () => {
    h.db.broker_connections = [row({ id: "p1", broker: "prop", broker_display_name: "FTMO", account_login: "5001", is_active: true })];
    expect((await post(body({ accountLogin: "5002" }))).status).toBe(200);
    const dup = await post(body({ accountLogin: "5001" }));
    expect(dup.status).toBe(400);
    expect((await dup.json()).error).toMatch(/already connected/);
  });

  it("keeps one account per normal broker", async () => {
    h.db.broker_connections = [row({ is_active: true })];
    const res = await post({ ...body(), broker: "exness", brokerDisplayName: "Exness", accountLogin: "999" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Already connected to this broker/);
  });

  it("reconnect ignores other prop accounts but refuses the same login", async () => {
    h.db.broker_connections = [
      row({ id: "p1", broker: "prop", account_login: "5001" }),
      row({ id: "p2", broker: "prop", account_login: "5002", is_active: true, sync_status: "success" }),
    ];
    expect((await call(reconnect, { userId: "u1" }, "p1")).status).toBe(200);
    h.db.broker_connections = [
      row({ id: "p1", broker: "prop", account_login: "5001" }),
      row({ id: "p3", broker: "prop", account_login: "5001", is_active: true, sync_status: "success" }),
    ];
    expect((await call(reconnect, { userId: "u1" }, "p1")).status).toBe(400);
  });
});

describe("MetaApi token problems", () => {
  const authErr = () => Object.assign(new Error("Broker connections are temporarily unavailable. Please try again later."), { code: "META_AUTH", status: 401 });

  it("connect answers 503 with a plain message and saves nothing", async () => {
    h.db.broker_connections = [];
    h.meta.createMetaAccount.mockRejectedValue(authErr());
    const res = await connect(new Request("http://x", { method: "POST", body: JSON.stringify({ userId: "u1", broker: "exness", brokerDisplayName: "Exness", accountLogin: "111", accountPassword: "pw", serverName: "S", platform: "mt5" }) }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("Broker connections are temporarily unavailable. Please try again later.");
    expect(h.db.broker_connections).toHaveLength(0);
  });
});

describe("diagnose route", () => {
  const look = (id = "c1", user = "u1") => diagnose(new Request(`http://x/d?userId=${user}`), ctx(id));
  const account = (o: any = {}) => ({ state: "DEPLOYED", connectionStatus: "CONNECTED", region: "london", login: "111", server: "Exness-MT5Real", platform: "mt5", type: "cloud-g2", reliability: "regular", name: "Glint_x", password: "never-shown", ...o });
  beforeEach(() => {
    h.db.broker_connections = [row({ is_active: true, deploy_state: "deployed", meta_account_id: "m1", meta_region: "london" })];
  });

  it("shows what MetaApi reports, whether login and server match, and never the password", async () => {
    h.meta.getMetaAccount.mockResolvedValue(account());
    const res = await look();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.metaApi).toMatchObject({ state: "DEPLOYED", connectionStatus: "CONNECTED", region: "london" });
    expect(body.matches).toEqual({ login: true, server: true });
    expect(body.explanation).toMatch(/Syncing should work/);
    expect(JSON.stringify(body)).not.toMatch(/never-shown|account_password|secret/);
    expect(h.meta.probeAccountInfo).toHaveBeenCalledWith("m1", "london");
  });

  it("deployed but not logged in to the broker says so and lists what to check", async () => {
    h.meta.getMetaAccount.mockResolvedValue(account({ connectionStatus: "DISCONNECTED" }));
    h.meta.probeAccountInfo.mockResolvedValue({ ok: false, region: "london", status: 202, body: "not connected", error: null, ms: 40 });
    const body = await (await look()).json();
    expect(body.clientApi).toMatchObject({ ok: false, status: 202, body: "not connected" });
    expect(body.explanation).toMatch(/not logged in to the broker/);
    expect(body.explanation).toMatch(/master password/);
  });

  it("a different login or server at MetaApi is flagged", async () => {
    h.meta.getMetaAccount.mockResolvedValue(account({ login: "999", server: "Other" }));
    expect((await (await look()).json()).matches).toEqual({ login: false, server: false });
  });

  it("connected at MetaApi but unreadable from here points at the network", async () => {
    h.meta.getMetaAccount.mockResolvedValue(account());
    h.meta.probeAccountInfo.mockResolvedValue({ ok: false, region: "london", status: null, body: null, error: "fetch failed (UND_ERR_CONNECT_TIMEOUT)", ms: 10000 });
    expect((await (await look()).json()).explanation).toMatch(/network between this computer and MetaApi/);
  });

  it("an account that is not deployed says to press Reconnect", async () => {
    h.meta.getMetaAccount.mockResolvedValue(account({ state: "UNDEPLOYED", connectionStatus: "DISCONNECTED" }));
    expect((await (await look()).json()).explanation).toMatch(/not running.*Reconnect/);
  });

  it("an unreadable MetaApi account is reported instead of crashing", async () => {
    h.meta.getMetaAccount.mockRejectedValue(new Error("boom"));
    const body = await (await look()).json();
    expect(body.metaApi).toBeNull();
    expect(body.explanation).toMatch(/could not read the account/);
  });

  it("another user cannot look at my account", async () => {
    expect((await look("c1", "u2")).status).toBe(404);
  });

  it("a database that cannot be read is a 503", async () => {
    h.failRead = true;
    expect((await look()).status).toBe(503);
  });
});
