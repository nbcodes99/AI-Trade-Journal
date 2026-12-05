import { randomUUID } from "crypto";
import { admin } from "./supabaseAdmin";
import { getHistoryDeals, getHistoryOrders, getPositionDeals, getPositionOrders } from "./metaapi";

export interface ImportConnection {
  id: string;
  user_id: string;
  broker: string;
  account_login: string;
}

export interface ImportInput {
  connection: ImportConnection;
  metaId: string;
  region?: string;
  from: Date | null;
  currentBalance: number;
  factor: number;
}

export interface ImportResult {
  synced: number;
  skipped: number;
}

const HISTORY_START = "2005-01-01T00:00:00.000Z";
const OUT_TYPES = ["DEAL_ENTRY_OUT", "DEAL_ENTRY_OUT_BY", "DEAL_ENTRY_INOUT"];

const num = (v: any) => Number(v) || 0;
const net = (d: any) => num(d.profit) + num(d.commission) + num(d.swap) + num(d.fee);
const isTradeDeal = (d: any) => d.type === "DEAL_TYPE_BUY" || d.type === "DEAL_TYPE_SELL";
const dealTime = (d: any) => Date.parse(d.time || d.brokerTime) || 0;
const round = (n: number, p: number) => Math.round(n * 10 ** p) / 10 ** p;

const wavg = (rows: any[]) => {
  const vol = rows.reduce((a, d) => a + num(d.volume), 0);
  if (vol <= 0) return num(rows[0]?.price);
  return rows.reduce((a, d) => a + num(d.price) * num(d.volume), 0) / vol;
};

const groupPositions = (deals: any[]) => {
  const map = new Map<string, { ins: any[]; outs: any[] }>();
  deals.filter(isTradeDeal).forEach((d) => {
    const pid = String(d.positionId || "");
    if (!pid) return;
    const g = map.get(pid) || { ins: [], outs: [] };
    if (d.entryType === "DEAL_ENTRY_IN") g.ins.push(d);
    else if (OUT_TYPES.includes(d.entryType)) g.outs.push(d);
    map.set(pid, g);
  });
  return map;
};

const groupOrders = (orders: any[]) => {
  const map = new Map<string, any[]>();
  orders.forEach((o) => {
    const pid = String(o.positionId || "");
    if (!pid) return;
    const arr = map.get(pid) || [];
    arr.push(o);
    map.set(pid, arr);
  });
  map.forEach((arr) => arr.sort((a, b) => dealTime(a) - dealTime(b)));
  return map;
};

const makeBalanceAt = (deals: any[], currentBalance: number) => {
  const sorted = [...deals].sort((a, b) => dealTime(a) - dealTime(b));
  const times = sorted.map(dealTime);
  const cum: number[] = [0];
  sorted.forEach((d) => cum.push(cum[cum.length - 1] + net(d)));
  const total = cum[cum.length - 1];
  return (ts: number) => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < ts) lo = mid + 1;
      else hi = mid;
    }
    return currentBalance - (total - cum[lo]);
  };
};

const levels = (ins: any[], posOrders: any[]) => {
  const openId = String(ins[0]?.orderId ?? "");
  const open = posOrders.find((o) => String(o.id) === openId);
  const pick = (key: "stopLoss" | "takeProfit") => {
    const direct = num(open?.[key]);
    if (direct > 0) return direct;
    const fallback = [...posOrders]
      .reverse()
      .map((o) => num(o[key]))
      .find((v) => v > 0);
    return fallback || 0;
  };
  return { sl: pick("stopLoss"), tp: pick("takeProfit") };
};

export const importTrades = async (input: ImportInput): Promise<ImportResult> => {
  const { connection, metaId, region, from, currentBalance, factor } = input;
  const backfill = from === null;
  const start = backfill ? HISTORY_START : from.toISOString();
  const end = new Date(Date.now() + 86400000).toISOString();

  const deals = await getHistoryDeals(metaId, start, end, region);
  const orders = await getHistoryOrders(metaId, start, end, region);

  const positions = groupPositions(deals);
  const orderMap = groupOrders(orders);
  const balanceAt = makeBalanceAt(deals, currentBalance);

  const candidates: { key: string; row: Record<string, any> }[] = [];
  let skipped = 0;

  for (const [pid, g] of Array.from(positions.entries())) {
    if (!g.outs.length) continue;

    let ins = g.ins;
    let outs = g.outs;
    let posOrders = orderMap.get(pid) || [];

    const volIn = () => ins.reduce((a, d) => a + num(d.volume), 0);
    const volOut = () => outs.reduce((a, d) => a + num(d.volume), 0);

    if (!backfill && (!ins.length || volOut() < volIn() * 0.999)) {
      const full = (await getPositionDeals(metaId, pid, region)).filter(isTradeDeal);
      const fullIns = full.filter((d: any) => d.entryType === "DEAL_ENTRY_IN");
      const fullOuts = full.filter((d: any) => OUT_TYPES.includes(d.entryType));
      if (fullIns.length) {
        ins = fullIns;
        if (fullOuts.length) outs = fullOuts;
        posOrders = (await getPositionOrders(metaId, pid, region)).sort(
          (a: any, b: any) => dealTime(a) - dealTime(b),
        );
      }
    }

    if (!ins.length) {
      skipped++;
      continue;
    }

    const inVol = volIn();
    const outVol = volOut();
    if (outVol < inVol * 0.999) {
      skipped++;
      continue;
    }

    const all = [...ins, ...outs];
    const openedMs = Math.min(...ins.map(dealTime));
    const closedMs = Math.max(...outs.map(dealTime));
    const pnlRaw = all.reduce((a, d) => a + net(d), 0);
    const balBefore = balanceAt(openedMs);
    const { sl, tp } = levels(ins, posOrders);
    const pnl = round(pnlRaw * factor, 2);
    const commission = round(Math.abs(all.reduce((a, d) => a + num(d.commission), 0)) * factor, 2);

    candidates.push({
      key: `${connection.broker}:${connection.account_login}:${pid}`,
      row: {
        user_id: connection.user_id,
        broker_connection_id: connection.id,
        source: "broker_sync",
        asset: String(ins[0].symbol || "UNKNOWN").toUpperCase(),
        trade_type: ins[0].type === "DEAL_TYPE_BUY" ? "long" : "short",
        entry: round(wavg(ins), 5),
        exit: round(wavg(outs), 5),
        stop_loss: sl || null,
        take_profit: tp || null,
        position_size: round(inVol, 2),
        commission,
        pnl,
        roi: balBefore > 0 ? round((pnlRaw / balBefore) * 100, 4) : 0,
        result: pnl > 0 ? "win" : pnl < 0 ? "loss" : "breakeven",
        date: new Date(closedMs).toISOString().slice(0, 10),
        opened_at: new Date(openedMs).toISOString(),
        closed_at: new Date(closedMs).toISOString(),
        account_balance: balBefore > 0 ? round(balBefore * factor, 2) : null,
        notes: null,
        journal_status: "incomplete",
      },
    });
  }

  const existing = new Set<string>();
  const keys = candidates.map((c) => c.key);
  for (let i = 0; i < keys.length; i += 100) {
    const { data } = await admin
      .from("broker_trade_ids")
      .select("broker_trade_id")
      .eq("user_id", connection.user_id)
      .in("broker_trade_id", keys.slice(i, i + 100));
    (data || []).forEach((r: any) => existing.add(r.broker_trade_id));
  }

  let fresh = candidates.filter((c) => !existing.has(c.key));
  skipped += candidates.length - fresh.length;

  if (fresh.length) {
    const adopted = new Set<string>();
    const ordered = [...fresh].sort((a, b) => a.row.closed_at.localeCompare(b.row.closed_at));
    for (let i = 0; i < ordered.length; i += 200) {
      const payload = ordered.slice(i, i + 200).map((c) => ({
        ck: c.key,
        asset: c.row.asset,
        dir: c.row.trade_type,
        vol: c.row.position_size,
        px_in: c.row.entry,
        px_out: c.row.exit,
        t_close: c.row.closed_at,
        d_close: c.row.date,
      }));
      const { data, error } = await admin.rpc("claim_synced_trades", {
        p_user_id: connection.user_id,
        p_connection_id: connection.id,
        p_candidates: payload,
      });
      if (error) {
        if (error.code === "PGRST202" || error.code === "42883") break;
        throw new Error(error.message);
      }
      (data || []).forEach((k: any) =>
        adopted.add(String(typeof k === "string" ? k : Object.values(k as object)[0])),
      );
    }
    if (adopted.size) {
      fresh = fresh.filter((c) => !adopted.has(c.key));
      skipped += adopted.size;
    }
  }

  let synced = 0;

  for (let i = 0; i < fresh.length; i += 300) {
    const chunk = fresh.slice(i, i + 300).map((c) => ({ ...c, id: randomUUID() }));
    const claims = chunk.map((c) => ({
      broker_trade_id: c.key,
      broker_connection_id: connection.id,
      user_id: connection.user_id,
      trade_id: c.id,
    }));

    const { error: claimErr } = await admin
      .from("broker_trade_ids")
      .upsert(claims, { onConflict: "broker_trade_id,user_id", ignoreDuplicates: true });
    if (claimErr) throw new Error(claimErr.message);

    const { error: tradeErr } = await admin.from("trades").insert(chunk.map((c) => ({ id: c.id, ...c.row })));
    if (tradeErr) {
      await admin
        .from("broker_trade_ids")
        .delete()
        .eq("user_id", connection.user_id)
        .in("trade_id", chunk.map((c) => c.id));
      throw new Error(tradeErr.message);
    }
    synced += chunk.length;
  }

  if (synced > 0) {
    await Promise.resolve(admin.rpc("link_journal_groups", { p_user_id: connection.user_id })).catch(() => null);
  }

  return { synced, skipped };
};
