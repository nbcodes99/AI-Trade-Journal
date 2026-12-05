import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const h = vi.hoisted(() => {
  process.env.SYNC_READY_POLL_MS = "5";
  return {
    db: null as any,
    meta: null as any,
  };
});

vi.mock("@supabase/supabase-js", async () => {
  const { makeDb } = await import("./fakeDb");
  h.db = makeDb();
  return { createClient: () => h.db.client };
});

vi.mock("./metaapi", () => {
  class HistoryNotReadyError extends Error {}
  const calls: any[] = [];
  const m: any = {
    accounts: new Map<string, any>(),
    calls,
    ready: true,
    deals: [] as any[],
    historyError: null as null | Error,
    accountErrors: [] as Error[],
    balance: 1000,
  };
  h.meta = m;
  const acct = (id: string) => {
    const a = m.accounts.get(id);
    if (!a) throw new Error("Failed to get account: 404");
    return a;
  };
  return {
    HistoryNotReadyError,
    getMetaAccount: async (id: string) => {
      if (m.accountErrors.length) throw m.accountErrors.shift();
      return { ...acct(id) };
    },
    deployMetaAccount: async (id: string) => {
      calls.push({ fn: "deploy", id });
      if (m.deployError) throw new Error(m.deployError);
      acct(id).state = "DEPLOYED";
    },
    undeployMetaAccount: async (id: string) => {
      calls.push({ fn: "undeploy", id });
      if (m.undeployError) throw new Error(m.undeployError);
      acct(id).state = "UNDEPLOYED";
    },
    listDeployedMetaAccounts: async () =>
      Array.from(m.accounts.entries())
        .filter(([, a]: any) => a.state === "DEPLOYED")
        .map(([id]: any) => ({ id, state: "DEPLOYED" })),
    probeAccountInfo: async () => ({ ok: false, region: "london", status: 202, body: "terminal is not connected", error: null, ms: 7 }),
    getAccountInfo: async (id: string) => {
      calls.push({ fn: "info", id });
      return acct(id).state === "DEPLOYED" && m.ready ? { balance: m.balance, currency: "USD" } : null;
    },
    getHistoryDeals: async (id: string, start: string, end: string) => {
      calls.push({ fn: "deals", id, start, end });
      if (m.historyError) throw m.historyError;
      return m.deals.filter((d: any) => d.time >= start);
    },
    getHistoryOrders: async () => [],
    getPositionDeals: async (id: string, pid: string) => {
      calls.push({ fn: "positionDeals", id, pid });
      return m.positionDeals?.[pid] || [];
    },
    getPositionOrders: async () => [],
  };
});

vi.mock("./riskAlerts", () => ({ evaluateAndEmailRisk: async () => {} }));

import { syncBrokerTrades } from "./brokerSync";
import { endWindow, startWindow, dropWindowRecord } from "./metaLifecycle";
import { planConnection, runCronTick, triggerUserSync } from "./syncScheduler";

const NOW = new Date("2026-11-10T12:00:00Z");
const at = (min: number) => new Date(NOW.getTime() + min * 60000).toISOString();
const adv = (min: number) => vi.setSystemTime(new Date(Date.now() + min * 60000));
const count = (fn: string) => h.meta.calls.filter((c: any) => c.fn === fn).length;

const dealPair = (pid: string, openMin: number, closeMin: number, px = 2300) => [
  { positionId: pid, entryType: "DEAL_ENTRY_IN", type: "DEAL_TYPE_BUY", symbol: "xauusd", volume: 0.01, price: px, profit: 0, commission: 0, swap: 0, time: at(openMin), orderId: pid },
  { positionId: pid, entryType: "DEAL_ENTRY_OUT", type: "DEAL_TYPE_SELL", symbol: "xauusd", volume: 0.01, price: px + 5, profit: 5, commission: 0, swap: 0, time: at(closeMin), orderId: pid },
];

const addConn = (o: any = {}) => {
  const row = {
    id: "c1", user_id: "u1", broker: "exness", account_login: "111", meta_account_id: "m1",
    is_active: true, history_synced: false, trades_synced: 0, sync_status: "deploying",
    deploy_state: "undeployed", consecutive_failures: 0, last_seen_at: NOW.toISOString(),
    last_synced_at: null, sync_cursor: null, ...o,
  };
  h.db.tables.broker_connections.push(row);
  if (!h.meta.accounts.has(row.meta_account_id)) h.meta.accounts.set(row.meta_account_id, { state: "UNDEPLOYED", region: "london", connectionStatus: "DISCONNECTED" });
  return row;
};
const conn = (id = "c1") => h.db.tables.broker_connections.find((c: any) => c.id === id);
const usageRows = () => h.db.tables.metaapi_usage;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  Object.keys(h.db.tables).forEach((k) => (h.db.tables[k] = []));
  h.db.rpcCalls = [];
  h.db.claimResult = { data: [], error: null };
  h.db.failTradeInsert = false;
  h.meta.accounts.clear();
  h.meta.calls.length = 0;
  h.meta.ready = true;
  h.meta.deals = [];
  h.meta.historyError = null;
  h.meta.accountErrors = [];
  h.meta.deployError = null;
  h.meta.undeployError = null;
  h.meta.positionDeals = {};
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("connect then first import", () => {
  it("deploys once, backfills, leaves the window open and does not undeploy mid-window", async () => {
    addConn();
    h.meta.deals = [...dealPair("1", -300, -280), ...dealPair("2", -200, -190, 2310)];
    await startWindow(conn(), "connect");
    expect(conn().deploy_state).toBe("deploying");
    expect(usageRows()).toHaveLength(1);

    const r = await syncBrokerTrades("c1", { trigger: "connect" });
    expect(r).toMatchObject({ synced: 2, skipped: 0 });
    expect(h.db.tables.trades).toHaveLength(2);
    expect(conn()).toMatchObject({ deploy_state: "deployed", sync_status: "success", history_synced: true, trades_synced: 2, consecutive_failures: 0 });
    expect(conn().sync_cursor).toBe(NOW.toISOString());
    expect(h.meta.calls.find((c: any) => c.fn === "deals").start).toBe("2005-01-01T00:00:00.000Z");
    expect(count("deploy")).toBe(1);
    expect(count("undeploy")).toBe(0);
    expect(usageRows()[0]).toMatchObject({ syncs: 1, trades_imported: 2, trigger: "connect" });
    expect(usageRows()[0].first_ready_at).toBeTruthy();
    expect(usageRows()[0].undeployed_at).toBeUndefined();
  });

  it("window length is under 6 hours so the billed minimum is not exceeded", async () => {
    addConn();
    await startWindow(conn(), "connect");
    const mins = (Date.parse(conn().window_ends_at) - Date.parse(conn().deployed_at)) / 60000;
    expect(mins).toBe(340);
  });
});

describe("incremental sync", () => {
  it("asks only for trades since the cursor (3 hour overlap), not 14 days or all time", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    await syncBrokerTrades("c1", { trigger: "scheduled" });
    const call = h.meta.calls.find((c: any) => c.fn === "deals");
    expect(call.start).toBe(new Date(Date.parse(at(-30)) - 3 * 3600000).toISOString());
    expect(conn().sync_cursor).toBe(NOW.toISOString());
  });

  it("a trade closed before the cursor window is never fetched again", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    h.meta.deals = [...dealPair("old", -2000, -1990), ...dealPair("new", -20, -10)];
    const r = await syncBrokerTrades("c1");
    expect(r.synced).toBe(1);
    expect(h.db.tables.trades[0].closed_at).toBe(at(-10));
  });

  it("a position opened before the window and closed inside it is completed from its own history", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    const [openDeal, closeDeal] = dealPair("long-one", -2000, -10);
    h.meta.deals = [closeDeal];
    h.meta.positionDeals = { "long-one": [openDeal, closeDeal] };
    const r = await syncBrokerTrades("c1");
    expect(r.synced).toBe(1);
    expect(count("positionDeals")).toBe(1);
    expect(h.db.tables.trades[0].opened_at).toBe(at(-2000));
  });

  it("running the same window twice never imports a trade twice", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    h.meta.deals = dealPair("5", -20, -10);
    expect((await syncBrokerTrades("c1")).synced).toBe(1);
    adv(31);
    const again = await syncBrokerTrades("c1");
    expect(again).toMatchObject({ synced: 0, skipped: 1 });
    expect(h.db.tables.trades).toHaveLength(1);
  });

  it("positions the journal already holds (adopted by the database) are not inserted", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    h.meta.deals = [...dealPair("7", -20, -10), ...dealPair("8", -20, -9)];
    h.db.claimResult = { data: ["exness:111:7"], error: null };
    const r = await syncBrokerTrades("c1");
    expect(r).toMatchObject({ synced: 1, skipped: 1 });
    const call = h.db.rpcCalls.find((c: any) => c.name === "claim_synced_trades");
    expect(call.args.p_candidates.map((c: any) => c.ck).sort()).toEqual(["exness:111:7", "exness:111:8"]);
  });

  it("a failed trade insert rolls its keys back so the next sync retries", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    h.meta.deals = dealPair("9", -20, -10);
    h.db.failTradeInsert = true;
    const r = await syncBrokerTrades("c1");
    expect(r.error).toBe("insert failed");
    expect(h.db.tables.broker_trade_ids).toHaveLength(0);
    expect(conn().sync_cursor).toBe(at(-30));
  });
});

describe("undeploy", () => {
  it("the sync that runs after the window ends undeploys and closes the cost row", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
    await startWindow(conn(), "login");
    adv(341);
    const r = await syncBrokerTrades("c1");
    expect(r.undeployed).toBe(true);
    expect(conn()).toMatchObject({ deploy_state: "undeployed", current_usage_id: null });
    expect(conn().last_window_ended_at).toBeTruthy();
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected" });
    expect(Date.parse(conn().reconnect_available_at)).toBe(NOW.getTime() + 24 * 3600000);
    expect(count("undeploy")).toBe(1);
    const u = usageRows()[0];
    expect(u.close_reason).toBe("window_end");
    expect(u.billed_hours).toBeCloseTo(6, 1);
    expect(u.est_cost_usd).toBeCloseTo(6 * 0.0126, 3);
  });

  it("if MetaApi refuses to undeploy, the window stays recorded so the next tick retries", async () => {
    addConn();
    await startWindow(conn(), "login");
    h.meta.undeployError = "503";
    expect(await endWindow(conn(), "window_end")).toBe(false);
    expect(conn().deploy_state).toBe("deploying");
    expect(usageRows()[0].undeployed_at).toBeUndefined();
    h.meta.undeployError = null;
    expect(conn().is_active).toBe(true);
    expect(await endWindow(conn(), "window_end")).toBe(true);
    expect(conn()).toMatchObject({ deploy_state: "undeployed", is_active: false });
  });

  it("an account found running without a window is synced once and undeployed right away", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    const r = await syncBrokerTrades("c1");
    expect(r.undeployed).toBe(true);
    expect(count("undeploy")).toBe(1);
    expect(h.meta.accounts.get("m1").state).toBe("UNDEPLOYED");
    expect(conn().is_active).toBe(false);
  });

  it("a record that says deployed while MetaApi says undeployed is cleaned up without calling deploy", async () => {
    addConn({ history_synced: true, last_synced_at: at(-30), sync_status: "deploying", deploy_state: "deployed", deployed_at: at(-600), window_ends_at: at(100) });
    const r = await syncBrokerTrades("c1");
    expect(r.idle).toBe(true);
    expect(conn()).toMatchObject({ deploy_state: "undeployed", sync_status: "disconnected", is_active: false, reconnect_available_at: null });
    expect(conn().sync_error).toMatch(/Reconnect/);
    expect(count("deploy")).toBe(0);
  });
});

describe("readiness and failures", () => {
  it("not ready yet: stays deploying, window stays open, no failure counted", async () => {
    addConn();
    await startWindow(conn(), "connect");
    h.meta.ready = false;
    const r = await syncBrokerTrades("c1", { deadlineMs: 30 });
    expect(r.pending).toBe(true);
    expect(conn()).toMatchObject({ sync_status: "deploying", consecutive_failures: 0, deploy_state: "deploying" });
    expect(count("undeploy")).toBe(0);
    h.meta.ready = true;
    h.meta.deals = dealPair("3", -20, -10);
    const done = await syncBrokerTrades("c1");
    expect(done.synced).toBe(1);
    expect(count("deploy")).toBe(1);
  });

  it("never connects after 15 minutes: undeploys at once, backs off, tells the user", async () => {
    addConn();
    await startWindow(conn(), "connect");
    h.meta.ready = false;
    adv(16);
    const r = await syncBrokerTrades("c1", { deadlineMs: 30 });
    expect(r.error).toMatch(/Could not connect/);
    expect(count("undeploy")).toBe(1);
    expect(conn()).toMatchObject({ deploy_state: "undeployed", sync_status: "error", consecutive_failures: 1, is_active: false, reconnect_available_at: null });
    expect(Date.parse(conn().next_attempt_at)).toBe(Date.now() + 60 * 60000);
    expect(usageRows()[0].close_reason).toBe("connect_failed");
  });

  it("the log for a failed connect says what MetaApi reported and which login and server were tried", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    addConn({ server_name: "Exness-MT5Real" });
    await startWindow(conn(), "connect");
    h.meta.ready = false;
    adv(16);
    await syncBrokerTrades("c1", { deadlineMs: 30 });
    const line = log.mock.calls.map((c) => String(c[0])).find((l) => l.includes('"event":"connect_failed"'));
    expect(JSON.parse(line!)).toMatchObject({ connectionId: "c1", waitedMinutes: 16, server: "Exness-MT5Real", login: expect.any(String), clientApi: { status: 202, body: "terminal is not connected" } });
  });

  it("a window nobody was watching for 30 hours is closed by the next tick with a single undeploy and a single bill line", async () => {
    addConn();
    await startWindow(conn(), "connect");
    h.meta.ready = false;
    adv(30 * 60);
    const summary = await runCronTick();
    expect(summary.undeployed + summary.errors).toBeGreaterThan(0);
    expect(count("undeploy")).toBe(1);
    expect(conn()).toMatchObject({ is_active: false, deploy_state: "undeployed" });
    await runCronTick();
    expect(count("undeploy")).toBe(1);
  });

  it("slow but connected after 15 minutes is not treated as a failure", async () => {
    addConn();
    await startWindow(conn(), "connect");
    h.meta.ready = false;
    h.meta.accounts.get("m1").connectionStatus = "CONNECTED";
    adv(16);
    const r = await syncBrokerTrades("c1", { deadlineMs: 30 });
    expect(r.pending).toBe(true);
    expect(count("undeploy")).toBe(0);
  });

  it("deploy call failing closes the cost row and leaves nothing deployed", async () => {
    addConn();
    h.meta.deployError = "MetaApi down";
    await expect(startWindow(conn(), "login")).rejects.toThrow("MetaApi down");
    expect(conn()).toMatchObject({ deploy_state: "undeployed", window_ends_at: null });
    expect(usageRows()[0].close_reason).toBe("deploy_failed");
  });

  it("sync errors are counted, and the fifth one ends the window and pauses", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
    await startWindow(conn(), "login");
    h.meta.historyError = new Error("boom");
    for (let i = 1; i <= 4; i++) {
      const r = await syncBrokerTrades("c1");
      expect(r.error).toBe("boom");
      expect(conn().consecutive_failures).toBe(i);
      expect(count("undeploy")).toBe(0);
    }
    await syncBrokerTrades("c1");
    expect(conn().consecutive_failures).toBe(5);
    expect(count("undeploy")).toBe(1);
    expect(usageRows()[0].close_reason).toBe("paused");
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected", sync_error: "boom" });
    expect(conn().reconnect_available_at).toBeTruthy();
    const next = await planConnection(conn(), "login");
    expect(next.plan).toMatchObject({ action: "skip", reason: "inactive_connection" });
  });

  describe("network timeouts", () => {
    const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError", code: 23 });
    beforeEach(() => {
      vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
    });

    it("one timeout on the account lookup is retried straight away and the sync carries on", async () => {
      addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
      await startWindow(conn(), "login");
      h.meta.accountErrors = [timeout()];
      const r = await syncBrokerTrades("c1");
      expect(r.error).toBeUndefined();
      expect(conn()).toMatchObject({ sync_status: "success", consecutive_failures: 0 });
    });

    it("two timeouts in a row do not count as failures, show no error and ask for a retry in 2 minutes", async () => {
      addConn();
      await startWindow(conn(), "connect");
      h.meta.accountErrors = [timeout(), timeout()];
      const r = await syncBrokerTrades("c1");
      expect(r.error).toMatch(/try again in 2 minutes/);
      expect(conn()).toMatchObject({ sync_status: "pending", sync_error: null, is_active: true });
      expect(conn().consecutive_failures || 0).toBe(0);
      expect(Date.parse(conn().next_attempt_at)).toBe(NOW.getTime() + 2 * 60000);
    });

    it("an account that already has history stays Connected while the retry waits", async () => {
      addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
      await startWindow(conn(), "login");
      h.meta.accountErrors = [timeout(), timeout()];
      await syncBrokerTrades("c1");
      expect(conn()).toMatchObject({ sync_status: "success", sync_error: null });
    });

    it("repeated timeouts never pause the connection or burn the window", async () => {
      addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
      await startWindow(conn(), "login");
      for (let i = 0; i < 8; i++) {
        h.meta.accountErrors = [timeout(), timeout()];
        await syncBrokerTrades("c1");
      }
      expect(conn().is_active).toBe(true);
      expect(conn().deploy_state).not.toBe("undeployed");
      expect(conn().consecutive_failures || 0).toBe(0);
      expect(count("undeploy")).toBe(0);
    });

    it("a network error with a cause code is treated the same way", async () => {
      addConn();
      await startWindow(conn(), "connect");
      const net = Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
      h.meta.accountErrors = [net, net];
      await syncBrokerTrades("c1");
      expect(conn().consecutive_failures || 0).toBe(0);
    });

    it("the log says which step timed out", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      addConn();
      await startWindow(conn(), "connect");
      h.meta.accountErrors = [timeout(), timeout()];
      await syncBrokerTrades("c1");
      expect(log.mock.calls.flat().join(" ")).toMatch(/"event":"sync_failed".*"stage":"account".*"transient":true/);
    });
  });

  it("history still synchronising is pending, not an error", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
    await startWindow(conn(), "login");
    const { HistoryNotReadyError } = await import("./metaapi");
    h.meta.historyError = new HistoryNotReadyError();
    const r = await syncBrokerTrades("c1");
    expect(r.pending).toBe(true);
    expect(conn().consecutive_failures).toBe(0);
  });

  it("success resets the failure count", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30), consecutive_failures: 3, next_attempt_at: at(-5) });
    await startWindow(conn(), "manual");
    await syncBrokerTrades("c1");
    expect(conn()).toMatchObject({ consecutive_failures: 0, next_attempt_at: null });
  });
});

describe("one sync at a time", () => {
  it("a second trigger while one is running gets pending and does nothing", async () => {
    addConn({ history_synced: true, sync_cursor: at(-30), last_synced_at: at(-30) });
    await startWindow(conn(), "login");
    h.meta.deals = dealPair("4", -20, -10);
    const [a, b] = await Promise.all([syncBrokerTrades("c1"), syncBrokerTrades("c1")]);
    const results = [a, b];
    expect(results.filter((r) => r.pending)).toHaveLength(1);
    expect(results.filter((r) => r.synced === 1)).toHaveLength(1);
    expect(h.db.tables.trades).toHaveLength(1);
    expect(conn().sync_lock_until).toBeNull();
  });
});

describe("user events", () => {
  const openWindow = async (o: Record<string, any> = {}) => {
    addConn({ history_synced: true, last_synced_at: at(-120), sync_cursor: at(-120), sync_status: "success", ...o });
    await startWindow(conn(), "connect");
    await syncBrokerTrades("c1");
    conn().last_synced_at = at(-120);
    h.db.tables.broker_connections[0].last_synced_at = at(-120);
  };

  it("login with fresh data inside the window does nothing", async () => {
    await openWindow();
    h.db.tables.broker_connections[0].last_synced_at = at(-1);
    const plan = await triggerUserSync("u1", "login");
    expect(plan.results[0]).toMatchObject({ action: "skip", reason: "fresh" });
    expect(count("deploy")).toBe(1);
    expect(conn().last_seen_at).toBe(NOW.toISOString());
  });

  it("login with stale data inside the window syncs for free and starts no new window", async () => {
    await openWindow();
    h.meta.deals = dealPair("11", -100, -90);
    const plan = await triggerUserSync("u1", "login");
    expect(plan.results[0].action).toBe("sync");
    const out = await plan.run();
    expect(out.get("c1")?.synced).toBe(1);
    expect(count("deploy")).toBe(1);
    expect(usageRows()).toHaveLength(1);
  });

  it("opening the dashboard while connecting resumes instead of deploying a second time", async () => {
    addConn({ history_synced: true, last_synced_at: at(-120), sync_cursor: at(-120), sync_status: "success" });
    await startWindow(conn(), "connect");
    const second = await triggerUserSync("u1", "dashboard");
    expect(second.results[0].action).toBe("resume");
    expect(count("deploy")).toBe(1);
    expect(usageRows()).toHaveLength(1);
  });

  it("a visit never opens a window for a connection that has none: it disconnects it", async () => {
    addConn({ history_synced: true, last_synced_at: at(-600), sync_cursor: at(-600), sync_status: "success", last_window_ended_at: at(-700) });
    const plan = await triggerUserSync("u1", "dashboard");
    expect(plan.results[0]).toMatchObject({ action: "undeploy", reason: "window_end" });
    expect(count("deploy")).toBe(0);
    expect(usageRows()).toHaveLength(0);
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected" });
  });

  it("the Sync button cannot open a window either", async () => {
    addConn({ history_synced: true, last_synced_at: at(-600), sync_cursor: at(-600), sync_status: "success", last_window_ended_at: at(-700) });
    const plan = await triggerUserSync("u1", "manual", "c1");
    expect(plan.results[0].action).toBe("undeploy");
    expect(count("deploy")).toBe(0);
  });

  it("manual sync inside the window works even when data is recent", async () => {
    await openWindow();
    h.db.tables.broker_connections[0].last_synced_at = at(-5);
    const plan = await triggerUserSync("u1", "manual", "c1");
    expect(plan.results[0].action).toBe("sync");
  });

  it("a visit after the window ran out does a final import, undeploys and disconnects with a 24 hour wait from the window start", async () => {
    await openWindow();
    const startedAt = Date.parse(conn().deployed_at);
    adv(345);
    const before = h.db.tables.trades.length;
    h.meta.deals = dealPair("12", -20, -10);
    const plan = await triggerUserSync("u1", "login");
    expect(plan.results[0]).toMatchObject({ action: "undeploy", reason: "window_end" });
    expect(h.db.tables.trades.length).toBe(before + 1);
    expect(count("undeploy")).toBe(1);
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected", deploy_state: "undeployed" });
    expect(Date.parse(conn().reconnect_available_at)).toBe(startedAt + 24 * 3600000);
    expect(usageRows()[0].close_reason).toBe("window_end");
  });

  it("with deferEnd the visit returns at once and the window is closed only when the background job runs", async () => {
    await openWindow();
    const startedAt = Date.parse(conn().deployed_at);
    adv(345);
    const before = h.db.tables.trades.length;
    h.meta.deals = dealPair("13", -20, -10);
    const plan = await triggerUserSync("u1", "login", undefined, { deferEnd: true });
    expect(plan.results[0]).toMatchObject({ action: "undeploy", reason: "window_end" });
    expect(plan.closing).toEqual(["c1"]);
    expect(plan.work).toEqual([]);
    expect(count("undeploy")).toBe(0);
    expect(conn()).toMatchObject({ is_active: true, deploy_state: "deployed" });
    await plan.run();
    expect(h.db.tables.trades.length).toBe(before + 1);
    expect(count("undeploy")).toBe(1);
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected", deploy_state: "undeployed" });
    expect(Date.parse(conn().reconnect_available_at)).toBe(startedAt + 24 * 3600000);
  });

  it("a failing background close does not stop the other work", async () => {
    await openWindow();
    adv(345);
    h.meta.undeployError = "MetaApi down";
    const plan = await triggerUserSync("u1", "login", undefined, { deferEnd: true });
    await expect(plan.run()).resolves.toBeInstanceOf(Map);
  });

  it("a disconnect write that fails once is tried again and then sticks", async () => {
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
    await openWindow();
    adv(345);
    h.db.failDisconnectWrites = 1;
    const plan = await triggerUserSync("u1", "login");
    expect(plan.results[0].action).toBe("undeploy");
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected" });
    expect(h.db.failDisconnectWrites).toBe(0);
  });

  it("a disconnect write that never goes through is not logged as done, the row stays active and the next visit tries again", async () => {
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await openWindow();
    adv(345);
    h.db.failDisconnectWrites = 6;
    await expect(triggerUserSync("u1", "login")).resolves.toBeTruthy();
    expect(conn().is_active).toBe(true);
    expect(log.mock.calls.flat().join(" ")).not.toMatch(/"event":"disconnected"/);
    expect(log.mock.calls.flat().join(" ")).toMatch(/disconnect_save_failed/);
    await triggerUserSync("u1", "login");
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected" });
  });

  it("a missing column is logged with the file to run and is not retried three times", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const real = h.db.client.from;
    let hits = 0;
    h.db.client.from = (t: string) => {
      const q: any = real(t);
      const upd = q.update;
      q.update = (p: any) => {
        if ("reconnect_available_at" in p) {
          hits++;
          return { eq: () => Promise.resolve({ data: null, error: { message: "Could not find the 'reconnect_available_at' column of 'broker_connections' in the schema cache" } }) };
        }
        return upd(p);
      };
      return q;
    };
    await openWindow();
    adv(345);
    await triggerUserSync("u1", "login");
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThanOrEqual(2);
    expect(log.mock.calls.flat().join(" ")).toMatch(/disconnect_save_failed.*sql\/008_reconnect_cooldown\.sql/);
    h.db.client.from = real;
  });

  it("with the cooldown switched off no wait is recorded", async () => {
    process.env.SYNC_RECONNECT_COOLDOWN_HOURS = "0";
    try {
      await openWindow();
      adv(345);
      await triggerUserSync("u1", "login");
      expect(conn()).toMatchObject({ is_active: false, reconnect_available_at: null });
    } finally {
      delete process.env.SYNC_RECONNECT_COOLDOWN_HOURS;
    }
  });
});

describe("reconnect cooldown lookup", () => {
  it("returns the latest real window start in the last 24 hours and ignores failed starts", async () => {
    const { lastCountedWindowStart } = await import("./metaUsage");
    h.db.tables.metaapi_usage.push(
      { id: "x1", user_id: "u1", broker: "exness", account_login: "123", deployed_at: at(-600), close_reason: "window_end" },
      { id: "x2", user_id: "u1", broker: "exness", account_login: "123", deployed_at: at(-120), close_reason: "deploy_failed" },
      { id: "x3", user_id: "u1", broker: "exness", account_login: "123", deployed_at: at(-60), close_reason: "connect_failed" },
      { id: "x4", user_id: "u1", broker: "exness", account_login: "999", deployed_at: at(-30), close_reason: "window_end" },
      { id: "x5", user_id: "u1", broker: "exness", account_login: "123", deployed_at: at(-60 * 30), close_reason: "window_end" },
    );
    const found = await lastCountedWindowStart("u1", "exness", "123", 24);
    expect(found?.toISOString()).toBe(at(-600));
    expect(await lastCountedWindowStart("u1", "exness", "555", 24)).toBeNull();
    expect(await lastCountedWindowStart("u1", "exness", "123", 0)).toBeNull();
  });
});

describe("cron tick", () => {
  it("sweeps accounts that are running with no window, such as every account deployed by the old code", async () => {
    addConn({ id: "legacy1", meta_account_id: "L1", history_synced: true, last_synced_at: at(-5), sync_cursor: at(-5), last_seen_at: at(-60 * 24 * 30) });
    addConn({ id: "legacy2", user_id: "u2", meta_account_id: "L2", history_synced: true, last_synced_at: at(-5), sync_cursor: at(-5), last_seen_at: at(-60 * 24 * 30) });
    h.meta.accounts.get("L1").state = "DEPLOYED";
    h.meta.accounts.get("L2").state = "DEPLOYED";
    const s = await runCronTick();
    expect(s.reconcile).toMatchObject({ running: 2, undeployed: 2 });
    expect(h.meta.accounts.get("L1").state).toBe("UNDEPLOYED");
    expect(h.meta.accounts.get("L2").state).toBe("UNDEPLOYED");
    expect(count("deploy")).toBe(0);
  });

  it("leaves accounts that belong to something else alone", async () => {
    h.meta.accounts.set("dev-account", { state: "DEPLOYED", region: "london" });
    const s = await runCronTick();
    expect(s.reconcile).toMatchObject({ running: 1, undeployed: 0, unknown: 1 });
    expect(h.meta.accounts.get("dev-account").state).toBe("DEPLOYED");
  });

  it("ends an expired window with a final import, undeploys it and disconnects the account", async () => {
    addConn({ history_synced: true, last_synced_at: at(-10), deploy_state: "deployed", deployed_at: at(-345), window_ends_at: at(-5) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    const s = await runCronTick();
    expect(s.undeployed).toBe(1);
    expect(conn()).toMatchObject({ deploy_state: "undeployed", is_active: false, sync_status: "disconnected" });
    expect(Date.parse(conn().reconnect_available_at)).toBe(Date.parse(at(-345)) + 24 * 3600000);
    expect(h.meta.accounts.get("m1").state).toBe("UNDEPLOYED");
    expect(count("undeploy")).toBe(1);
  });

  it("syncs a deployed account only when 30 minutes have passed", async () => {
    addConn({ history_synced: true, last_synced_at: at(-20), sync_cursor: at(-20), deploy_state: "deployed", deployed_at: at(-60), window_ends_at: at(200) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    let s = await runCronTick();
    expect(s.synced).toBe(0);
    expect(s.skipped.not_due).toBe(1);
    adv(15);
    s = await runCronTick();
    expect(s.synced).toBe(1);
    expect(count("deals")).toBe(1);
  });

  it("never starts a window: a connected account with no window and a finished one is disconnected", async () => {
    addConn({ history_synced: true, last_synced_at: at(-300), sync_cursor: at(-300), last_seen_at: at(-60), last_window_ended_at: at(-700), sync_status: "success" });
    const s = await runCronTick();
    expect(s.undeployed).toBe(1);
    expect(count("deploy")).toBe(0);
    expect(usageRows()).toHaveLength(0);
    expect(conn()).toMatchObject({ is_active: false, sync_status: "disconnected" });
    expect(Date.parse(conn().reconnect_available_at)).toBe(Date.parse(at(-700)) + 24 * 3600000);
  });

  it("leaves an account that is connecting right now alone", async () => {
    addConn({ history_synced: false, last_synced_at: null, sync_status: "deploying", last_window_ended_at: null });
    const s = await runCronTick();
    expect(s.skipped.starting).toBe(1);
    expect(conn().is_active).toBe(true);
  });

  it("an account that was already disconnected is not touched", async () => {
    addConn({ is_active: false, sync_status: "disconnected", reconnect_available_at: at(-60 * -10) });
    const s = await runCronTick();
    expect(s.undeployed).toBe(0);
    expect(conn().reconnect_available_at).toBe(at(-60 * -10));
  });

  it("a disconnected connection that still has a window recorded is cleaned up", async () => {
    addConn({ is_active: false, sync_status: "disconnected", deploy_state: "deployed", deployed_at: at(-100), window_ends_at: at(100) });
    await runCronTick();
    expect(conn().deploy_state).toBe("undeployed");
  });

  it("an api failure while listing running accounts does not stop the rest of the tick", async () => {
    addConn({ history_synced: true, last_synced_at: at(-10), deploy_state: "deployed", deployed_at: at(-345), window_ends_at: at(-5) });
    h.meta.accounts.get("m1").state = "DEPLOYED";
    const metaMod: any = await import("./metaapi");
    const spy = vi.spyOn(metaMod, "listDeployedMetaAccounts").mockRejectedValueOnce(new Error("list down"));
    const s = await runCronTick();
    expect((s.reconcile as any).error).toBe("list down");
    expect(s.undeployed).toBe(1);
    spy.mockRestore();
  });
});
