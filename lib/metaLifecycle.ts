import { admin } from "./supabaseAdmin";
import { writeWithRetry } from "./dbRetry";
import { deployMetaAccount, listDeployedMetaAccounts, undeployMetaAccount } from "./metaapi";
import { closeUsage, FREE_CLOSE_REASONS, logMeta, openUsage } from "./metaUsage";
import { backoffMinutes, getSyncConfig, reconnectAvailableAt, windowEnd, type SyncConfig, type SyncTrigger } from "./syncPolicy";

export interface LifecycleConnection {
  id: string;
  user_id?: string | null;
  meta_account_id: string;
  broker?: string | null;
  account_login?: string | null;
  current_usage_id?: string | null;
  deployed_at?: string | null;
  last_window_ended_at?: string | null;
}

const patch = (id: string, values: Record<string, any>) => admin.from("broker_connections").update(values).eq("id", id);

export const startWindow = async (conn: LifecycleConnection, trigger: SyncTrigger) => {
  const cfg = getSyncConfig();
  const now = new Date();
  const endsAt = windowEnd(now, cfg);
  const usageId = await openUsage(conn, trigger, endsAt);

  await patch(conn.id, {
    deploy_state: "deploying",
    deployed_at: now.toISOString(),
    window_ends_at: endsAt.toISOString(),
    current_usage_id: usageId,
    sync_status: "deploying",
    sync_error: null,
  });

  try {
    await deployMetaAccount(conn.meta_account_id);
  } catch (err: any) {
    await closeUsage(usageId, "deploy_failed");
    await patch(conn.id, {
      deploy_state: "undeployed",
      deployed_at: null,
      window_ends_at: null,
      current_usage_id: null,
      last_window_ended_at: new Date().toISOString(),
    });
    logMeta("deploy_failed", { connectionId: conn.id, metaAccountId: conn.meta_account_id, trigger, error: err?.message });
    throw err;
  }

  logMeta("deploy", {
    connectionId: conn.id,
    metaAccountId: conn.meta_account_id,
    trigger,
    windowEndsAt: endsAt.toISOString(),
    windowMinutes: Math.round((endsAt.getTime() - now.getTime()) / 60000),
  });

  return { usageId, endsAt, deployedAt: now };
};

export const dropWindowRecord = async (conn: LifecycleConnection, reason: string) => {
  const usage = await closeUsage(conn.current_usage_id, reason);
  await patch(conn.id, {
    deploy_state: "undeployed",
    deployed_at: null,
    window_ends_at: null,
    current_usage_id: null,
    last_window_ended_at: new Date().toISOString(),
  });
  return usage;
};

export const deactivateConnection = async (conn: LifecycleConnection, reason: string) => {
  const cfg = getSyncConfig();
  const counted = !FREE_CLOSE_REASONS.includes(reason);
  const startedMs = Date.parse(conn.deployed_at || conn.last_window_ended_at || "");
  const started = new Date(Number.isFinite(startedMs) ? startedMs : Date.now());
  const availableAt = counted ? reconnectAvailableAt(started, cfg) : null;
  await writeWithRetry(() =>
    patch(conn.id, {
      is_active: false,
      sync_status: "disconnected",
      sync_lock_until: null,
      reconnect_available_at: availableAt ? availableAt.toISOString() : null,
    }),
  );
  logMeta("disconnected", {
    connectionId: conn.id,
    metaAccountId: conn.meta_account_id,
    reason,
    reconnectAvailableAt: availableAt ? availableAt.toISOString() : null,
  });
};

export const endWindow = async (conn: LifecycleConnection, reason: string): Promise<boolean> => {
  try {
    await undeployMetaAccount(conn.meta_account_id);
  } catch (err: any) {
    logMeta("undeploy_failed", { connectionId: conn.id, metaAccountId: conn.meta_account_id, reason, error: err?.message });
    return false;
  }
  const usage = await dropWindowRecord(conn, reason);
  await deactivateConnection(conn, reason);
  logMeta("undeploy", {
    connectionId: conn.id,
    metaAccountId: conn.meta_account_id,
    reason,
    deployedSeconds: usage?.deployed_seconds ?? null,
    billedHours: usage?.billed_hours ?? null,
    estCostUsd: usage?.est_cost_usd ?? null,
    syncs: usage?.syncs ?? null,
    tradesImported: usage?.trades_imported ?? null,
  });
  return true;
};

export const reconcileDeployed = async () => {
  const deployed = await listDeployedMetaAccounts();
  if (!deployed.length) return { running: 0, undeployed: 0, unknown: 0 };

  const ids = deployed.map((a) => a.id);
  const known = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await admin
      .from("broker_connections")
      .select("id, user_id, meta_account_id, broker, account_login, is_active, deploy_state, window_ends_at, current_usage_id")
      .in("meta_account_id", ids.slice(i, i + 100));
    (data || []).forEach((r: any) => known.set(r.meta_account_id, r));
  }

  let undeployed = 0;
  let unknown = 0;

  for (const acct of deployed) {
    const row = known.get(acct.id);
    if (!row) {
      unknown++;
      logMeta("unknown_deployed_account", { metaAccountId: acct.id, name: acct.name });
      continue;
    }
    const legit = row.is_active && row.deploy_state !== "undeployed";
    if (legit) continue;
    try {
      await undeployMetaAccount(acct.id);
      if (row.deploy_state !== "undeployed") await dropWindowRecord(row, "sweep");
      undeployed++;
      logMeta("sweep_undeploy", { connectionId: row.id, metaAccountId: acct.id, hadWindow: row.deploy_state !== "undeployed" });
    } catch (err: any) {
      logMeta("sweep_failed", { connectionId: row.id, metaAccountId: acct.id, error: err?.message });
    }
  }

  return { running: deployed.length, undeployed, unknown };
};

export const TRANSIENT_RETRY_MINUTES = 2;

export const recordTransient = async (conn: LifecycleConnection & { history_synced?: boolean | null }, message: string) => {
  const retryAt = new Date(Date.now() + TRANSIENT_RETRY_MINUTES * 60000);
  await patch(conn.id, {
    sync_status: conn.history_synced ? "success" : "pending",
    sync_error: null,
    sync_started_at: null,
    next_attempt_at: retryAt.toISOString(),
  });
  logMeta("transient_failure", { connectionId: conn.id, retryAt: retryAt.toISOString(), message });
  return {
    synced: 0,
    skipped: 0,
    error: `Could not reach MetaApi in time. Glint will try again in ${TRANSIENT_RETRY_MINUTES} minutes.`,
  };
};

export const recordFailure = async (
  conn: LifecycleConnection & { consecutive_failures?: number | null },
  message: string,
  cfg: SyncConfig,
  windowClosed: boolean,
) => {
  const failures = (conn.consecutive_failures || 0) + 1;
  const retryAt = new Date(Date.now() + backoffMinutes(failures) * 60000);
  await patch(conn.id, {
    sync_status: "error",
    sync_error: message,
    sync_started_at: null,
    consecutive_failures: failures,
    next_attempt_at: retryAt.toISOString(),
  });
  if (!windowClosed && failures >= cfg.maxFailures) await endWindow(conn, "paused");
  logMeta("failure", { connectionId: conn.id, failures, retryAt: retryAt.toISOString(), message });
  return { synced: 0, skipped: 0, error: message };
};
