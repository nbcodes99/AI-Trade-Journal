import { admin } from "./supabaseAdmin";
import { syncBrokerTrades, type SyncResult } from "./brokerSync";
import { deactivateConnection, dropWindowRecord, endWindow, reconcileDeployed } from "./metaLifecycle";
import { logMeta } from "./metaUsage";
import { decideForCron, decideForEvent, getSyncConfig, type Action, type SyncTrigger } from "./syncPolicy";

export interface ConnectionPlan {
  connectionId: string;
  action: Action["type"];
  reason?: string;
  error?: string;
}

export interface Plan {
  results: ConnectionPlan[];
  work: string[];
  closing: string[];
  run: () => Promise<Map<string, SyncResult>>;
}

const CONCURRENCY = Number(process.env.SYNC_CONCURRENCY) || 4;
const CRON_BUDGET_MS = 270000;
const FINAL_SYNC_MS = 45000;

const pool = async <T,>(items: T[], size: number, task: (item: T) => Promise<void>) => {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await task(item);
    }
  });
  await Promise.all(workers);
};

const runAll = (ids: string[], trigger: SyncTrigger, deadlineMs?: number) => async () => {
  const out = new Map<string, SyncResult>();
  await pool(ids, CONCURRENCY, async (id) => {
    try {
      out.set(id, await syncBrokerTrades(id, { trigger, deadlineMs }));
    } catch (err: any) {
      out.set(id, { synced: 0, skipped: 0, error: err?.message || "Sync failed" });
    }
  });
  return out;
};

export const finishWindow = async (conn: any, reason: string): Promise<boolean> => {
  if (conn.deploy_state && conn.deploy_state !== "undeployed") {
    try {
      await syncBrokerTrades(conn.id, { trigger: "scheduled", deadlineMs: FINAL_SYNC_MS });
    } catch {}
  }
  const { data: latest } = await admin.from("broker_connections").select("*").eq("id", conn.id).single();
  const row: any = latest || conn;
  if (!row.is_active) return true;
  const lockUntil = Date.parse(row.sync_lock_until || "");
  if (Number.isFinite(lockUntil) && lockUntil > Date.now()) return false;
  try {
    if (!row.deploy_state || row.deploy_state === "undeployed") {
      await deactivateConnection(row, reason);
      return true;
    }
    return await endWindow(row, reason);
  } catch (err: any) {
    logMeta("disconnect_save_failed", { connectionId: conn.id, reason, error: err?.message });
    return false;
  }
};

export const planConnection = async (
  conn: any,
  trigger: SyncTrigger,
  now = new Date(),
  opts: { deferEnd?: boolean } = {},
): Promise<{ plan: ConnectionPlan; run: boolean; closing?: boolean }> => {
  const action = decideForEvent(conn, trigger, now, getSyncConfig());
  const plan: ConnectionPlan = {
    connectionId: conn.id,
    action: action.type,
    reason: action.type === "skip" || action.type === "undeploy" ? action.reason : undefined,
  };

  if (action.type === "undeploy") {
    if (opts.deferEnd) return { plan, run: false, closing: true };
    await finishWindow(conn, action.reason);
    return { plan, run: false };
  }
  return { plan, run: action.type === "sync" || action.type === "resume" };
};

export const triggerConnections = async (conns: any[], trigger: SyncTrigger, opts: { deferEnd?: boolean } = {}): Promise<Plan> => {
  const results: ConnectionPlan[] = [];
  const work: string[] = [];
  const closing: string[] = [];
  const closingRows: any[] = [];
  for (const conn of conns) {
    const { plan, run, closing: ending } = await planConnection(conn, trigger, new Date(), opts);
    results.push(plan);
    if (run) work.push(conn.id);
    if (ending) {
      closing.push(conn.id);
      closingRows.push({ conn, reason: plan.reason || "window_end" });
    }
  }
  const syncAll = runAll(work, trigger);
  const run = async () => {
    for (const { conn, reason } of closingRows) {
      try {
        await finishWindow(conn, reason);
      } catch (err: any) {
        logMeta("finish_window_failed", { connectionId: conn.id, error: err?.message });
      }
    }
    return syncAll();
  };
  return { results, work, closing, run };
};

export const triggerUserSync = async (
  userId: string,
  trigger: SyncTrigger,
  onlyId?: string,
  opts: { deferEnd?: boolean } = {},
): Promise<Plan> => {
  await admin
    .from("broker_connections")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_active", true);

  let query = admin.from("broker_connections").select("*").eq("user_id", userId).eq("is_active", true);
  if (onlyId) query = query.eq("id", onlyId);
  const { data } = await query;
  const conns = ((data || []) as any[]).filter((c) => c.meta_account_id);
  return triggerConnections(conns, trigger, opts);
};

export interface CronSummary {
  reconcile: { running: number; undeployed: number; unknown: number } | { error: string };
  undeployed: number;
  resumed: number;
  synced: number;
  skipped: Record<string, number>;
  errors: number;
  imported: number;
}

export const runCronTick = async (): Promise<CronSummary> => {
  const cfg = getSyncConfig();
  const began = Date.now();
  const summary: CronSummary = {
    reconcile: { running: 0, undeployed: 0, unknown: 0 },
    undeployed: 0,
    resumed: 0,
    synced: 0,
    skipped: {},
    errors: 0,
    imported: 0,
  };

  try {
    summary.reconcile = await reconcileDeployed();
  } catch (err: any) {
    summary.reconcile = { error: err?.message || "reconcile failed" };
    logMeta("reconcile_failed", { error: err?.message });
  }

  const { data: leftovers } = await admin
    .from("broker_connections")
    .select("*")
    .eq("is_active", false)
    .neq("deploy_state", "undeployed");
  for (const row of (leftovers || []) as any[]) {
    await dropWindowRecord(row, "inactive_connection");
  }

  const { data } = await admin
    .from("broker_connections")
    .select("*")
    .eq("is_active", true)
    .not("meta_account_id", "is", null)
    .order("last_synced_at", { ascending: true, nullsFirst: true })
    .limit(500);
  const conns = (data || []) as any[];
  const now = new Date();
  const work: string[] = [];
  const skip = (reason: string) => {
    summary.skipped[reason] = (summary.skipped[reason] || 0) + 1;
  };

  for (const conn of conns) {
    const action = decideForCron(conn, now, cfg);

    if (action.type === "undeploy") {
      if (await finishWindow(conn, action.reason)) summary.undeployed++;
      else summary.errors++;
    } else if (action.type === "skip") {
      skip(action.reason);
    } else {
      if (action.type === "resume") summary.resumed++;
      else summary.synced++;
      work.push(conn.id);
    }
  }

  if (work.length) {
    const remaining = Math.max(30000, CRON_BUDGET_MS - (Date.now() - began));
    const results = await runAll(work, "scheduled", remaining)();
    results.forEach((r) => {
      if (r.error) summary.errors++;
      summary.imported += r.synced;
    });
  }

  logMeta("cron_tick", { ...summary, ms: Date.now() - began });
  return summary;
};
