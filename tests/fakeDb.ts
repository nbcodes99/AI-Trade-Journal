import { randomUUID } from "crypto";

export interface FakeDb {
  tables: Record<string, any[]>;
  rpcCalls: { name: string; args: any }[];
  claimResult: { data: any; error: any };
  failTradeInsert: boolean;
  client: any;
}

export const makeDb = (): FakeDb => {
  const db: FakeDb = {
    tables: { broker_connections: [], metaapi_usage: [], broker_trade_ids: [], trades: [] },
    rpcCalls: [],
    claimResult: { data: [], error: null },
    failTradeInsert: false,
    client: null,
  };

  const matchCol = (r: any, c: string) => r[c];

  db.client = {
    from: (table: string) => {
      const rows = () => (db.tables[table] ||= []);
      const filters: ((r: any) => boolean)[] = [];
      let mode: "select" | "update" | "delete" | "insert" | "upsert" = "select";
      let patch: any = {};
      let payload: any[] = [];
      let one: "single" | "maybe" | null = null;
      let orderBy: { col: string; asc: boolean } | null = null;
      let max = Infinity;
      let wantRows = false;

      const exec = () => {
        if (mode === "insert" || mode === "upsert") {
          if (table === "trades" && db.failTradeInsert) return { data: null, error: { message: "insert failed" } };
          const made = payload.map((p) => ({ id: p.id || randomUUID(), ...p }));
          if (mode === "upsert") {
            const fresh = made.filter(
              (m) => !rows().some((r) => r.broker_trade_id === m.broker_trade_id && r.user_id === m.user_id),
            );
            rows().push(...fresh);
            return { data: null, error: null };
          }
          rows().push(...made);
          if (!wantRows) return { data: null, error: null };
          return one ? { data: made[0], error: null } : { data: made, error: null };
        }
        let found = rows().filter((r) => filters.every((f) => f(r)));
        if (mode === "update") {
          found.forEach((r) => Object.assign(r, patch));
          return { data: null, error: null };
        }
        if (mode === "delete") {
          db.tables[table] = rows().filter((r) => !found.includes(r));
          return { data: null, error: null };
        }
        if (orderBy) {
          const { col, asc } = orderBy;
          found = [...found].sort((a, b) => {
            const av = a[col] ?? "";
            const bv = b[col] ?? "";
            return (av < bv ? -1 : av > bv ? 1 : 0) * (asc ? 1 : -1);
          });
        }
        found = found.slice(0, max);
        if (one === "single") return found[0] ? { data: { ...found[0] }, error: null } : { data: null, error: { message: "none" } };
        if (one === "maybe") return { data: found[0] ? { ...found[0] } : null, error: null };
        return { data: found.map((r) => ({ ...r })), error: null };
      };

      const q: any = {
        select: () => ((wantRows = true), q),
        eq: (c: string, v: any) => (filters.push((r) => matchCol(r, c) === v), q),
        neq: (c: string, v: any) => (filters.push((r) => matchCol(r, c) !== v), q),
        in: (c: string, v: any[]) => (filters.push((r) => v.includes(matchCol(r, c))), q),
        gte: (c: string, v: any) => (filters.push((r) => String(matchCol(r, c)) >= String(v)), q),
        not: (c: string, op: string, v: any) => (op === "is" && v === null ? filters.push((r) => r[c] !== null && r[c] !== undefined) : null, q),
        order: (col: string, o: any) => ((orderBy = { col, asc: o?.ascending !== false }), q),
        limit: (n: number) => ((max = n), q),
        update: (p: any) => ((mode = "update"), (patch = p), q),
        delete: () => ((mode = "delete"), q),
        insert: (p: any) => ((mode = "insert"), (payload = Array.isArray(p) ? p : [p]), q),
        upsert: (p: any) => ((mode = "upsert"), (payload = Array.isArray(p) ? p : [p]), q),
        single: () => ((one = "single"), q),
        maybeSingle: () => ((one = "maybe"), q),
        then: (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej),
      };
      return q;
    },

    rpc: async (name: string, args: any) => {
      db.rpcCalls.push({ name, args });
      const conn = (id: string) => db.tables.broker_connections.find((c) => c.id === id);
      const usage = (id: string) => db.tables.metaapi_usage.find((u) => u.id === id);
      if (name === "acquire_sync_lock") {
        const c = conn(args.p_connection_id);
        if (!c) return { data: false, error: null };
        if (c.sync_lock_until && Date.parse(c.sync_lock_until) > Date.now()) return { data: false, error: null };
        c.sync_lock_until = new Date(Date.now() + args.p_seconds * 1000).toISOString();
        return { data: true, error: null };
      }
      if (name === "release_sync_lock") {
        const c = conn(args.p_connection_id);
        if (c) c.sync_lock_until = null;
        return { data: null, error: null };
      }
      if (name === "close_usage") {
        const u = usage(args.p_usage_id);
        if (!u || u.undeployed_at) return { data: null, error: null };
        const secs = Math.max(0, Math.floor((Date.now() - Date.parse(u.deployed_at)) / 1000));
        const billed = Math.max(args.p_min_billed_hours, secs / 3600);
        Object.assign(u, {
          undeployed_at: new Date().toISOString(),
          close_reason: args.p_reason,
          deployed_seconds: secs,
          billed_hours: Math.round(billed * 100) / 100,
          est_cost_usd: Math.round(billed * args.p_hourly_rate * 10000) / 10000,
        });
        return { data: null, error: null };
      }
      if (name === "bump_usage") {
        const u = usage(args.p_usage_id);
        if (u) {
          u.syncs = (u.syncs || 0) + args.p_syncs;
          u.trades_imported = (u.trades_imported || 0) + args.p_trades;
          if (args.p_ready && !u.first_ready_at) u.first_ready_at = new Date().toISOString();
        }
        return { data: null, error: null };
      }
      if (name === "claim_synced_trades") return db.claimResult;
      return { data: 0, error: null };
    },
  };

  return db;
};
