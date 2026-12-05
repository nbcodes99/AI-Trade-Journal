// @ts-ignore Vitest is provided by the test environment; its types may be unavailable to the app type-checker.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { syncBrokerTrades } from "@/lib/brokerSync";

const state: any = {
  rpcResult: { data: [], error: null },
  inserted: [] as any[],
  claims: [] as any[],
  rpcCalls: [] as any[],
  existing: [] as string[],
};

vi.mock("./metaapi", () => {
  const t = (m: number) => new Date(Date.UTC(2026, 10, 3, 10, m)).toISOString();
  const deal = (
    pid: string,
    entryType: string,
    type: string,
    price: number,
    m: number,
  ) => ({
    positionId: pid,
    entryType,
    type,
    symbol: "xauusd",
    volume: 0.01,
    price,
    profit: entryType === "DEAL_ENTRY_OUT" ? 5 : 0,
    commission: 0,
    swap: 0,
    time: t(m),
    orderId: pid,
  });
  const deals = ["1", "2", "3"].flatMap((p) => {
    const px = p === "3" ? 2320 : 2300;
    return [
      deal(p, "DEAL_ENTRY_IN", "DEAL_TYPE_BUY", px, 0),
      deal(p, "DEAL_ENTRY_OUT", "DEAL_TYPE_SELL", px + 5, 30),
    ];
  });
  return {
    HistoryNotReadyError: class extends Error {},
    deployMetaAccount: async () => ({}),
    getAccountInfo: async () => ({ balance: 1000, currency: "USD" }),
    getHistoryDeals: async () => deals,
    getHistoryOrders: async () => [],
    getMetaAccount: async () => ({ state: "DEPLOYED" }),
    getPositionDeals: async () => [],
    getPositionOrders: async () => [],
  };
});
vi.mock("./riskAlerts", () => ({ evaluateAndEmailRisk: async () => {} }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      return name === "claim_synced_trades"
        ? state.rpcResult
        : { data: 0, error: null };
    },
    from: (table: string) => {
      const q: any = {
        _t: table,
        select: () => q,
        eq: () => q,
        update: () => q,
        delete: () => q,
        single: async () => ({
          data: {
            id: "c1",
            user_id: "u1",
            is_active: true,
            meta_account_id: "m",
            broker: "exness",
            account_login: "111",
            history_synced: false,
            trades_synced: 0,
          },
        }),
        in: async () => ({
          data: state.existing.map((k: any) => ({ broker_trade_id: k })),
        }),
        upsert: async (rows: any[]) => {
          state.claims.push(...rows);
          return { error: null };
        },
        insert: async (rows: any[]) => {
          state.inserted.push(...rows);
          return { error: null };
        },
        then: (res: any) => res({ error: null }),
      };
      return q;
    },
  }),
}));

// import { syncBrokerTrades } from "../lib/brokerSync";

beforeEach(() => {
  state.rpcResult = { data: [], error: null };
  state.inserted = [];
  state.claims = [];
  state.rpcCalls = [];
  state.existing = [];
});

describe("sync dedup wiring", () => {
  it("sends only not-yet-keyed positions, in the shape SQL expects", async () => {
    state.existing = ["exness:111:3"];
    await syncBrokerTrades("c1");
    const call = state.rpcCalls.find(
      (c: any) => c.name === "claim_synced_trades",
    );
    expect(call.args.p_candidates.map((c: any) => c.ck)).toEqual([
      "exness:111:1",
      "exness:111:2",
    ]);
    expect(call.args.p_candidates[0]).toMatchObject({
      asset: "XAUUSD",
      dir: "long",
      vol: 0.01,
      px_in: 2300,
      px_out: 2305,
      d_close: "2026-11-03",
    });
    expect(call.args.p_user_id).toBe("u1");
  });

  it("does not insert positions the database says are already journaled", async () => {
    state.rpcResult = { data: ["exness:111:1"], error: null };
    const r = await syncBrokerTrades("c1");
    expect(r).toMatchObject({ synced: 2, skipped: 1 });
    expect(state.inserted.length).toBe(2);
    expect(state.claims.map((c: any) => c.broker_trade_id).sort()).toEqual([
      "exness:111:2",
      "exness:111:3",
    ]);
  });

  it("skips everything when every position is already journaled", async () => {
    state.rpcResult = {
      data: ["exness:111:1", "exness:111:2", "exness:111:3"],
      error: null,
    };
    const r = await syncBrokerTrades("c1");
    expect(r).toMatchObject({ synced: 0, skipped: 3 });
    expect(state.inserted.length).toBe(0);
  });

  it("keeps syncing (key check only) when sql/004 is not installed yet", async () => {
    state.rpcResult = {
      data: null,
      error: { code: "PGRST202", message: "not found" },
    };
    const r = await syncBrokerTrades("c1");
    expect(r.synced).toBe(3);
  });

  it("aborts the sync on any other dedup error instead of risking duplicates", async () => {
    state.rpcResult = { data: null, error: { code: "XX000", message: "boom" } };
    const r = await syncBrokerTrades("c1");
    expect(r.error).toBe("boom");
    expect(state.inserted.length).toBe(0);
  });
});
