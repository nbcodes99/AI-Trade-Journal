import { admin } from "./supabaseAdmin";
import {
  getAccountInfo,
  getMetaAccount,
  HistoryNotReadyError,
  probeRegions,
} from "./metaapi";
import {
  classify,
  clearTrace,
  failureMessage,
  takeSnapshot,
  timelineFor,
  traceConnect,
} from "./connectDiagnostic";
import { importTrades } from "./brokerImport";
import {
  deactivateConnection,
  dropWindowRecord,
  endWindow,
  recordFailure,
  recordTransient,
} from "./metaLifecycle";
import { isTransientError } from "./netErrors";
import { bumpUsage, logMeta } from "./metaUsage";
import { evaluateAndEmailRisk } from "./riskAlerts";
import { getSyncConfig, syncFrom, type SyncTrigger } from "./syncPolicy";

export interface SyncResult {
  synced: number;
  skipped: number;
  error?: string;
  pending?: boolean;
  idle?: boolean;
  undeployed?: boolean;
}

export interface SyncOptions {
  trigger?: SyncTrigger;
  deadlineMs?: number;
}

const DEFAULT_DEADLINE_MS = 240000;
const READY_STEP_MS = Number(process.env.SYNC_READY_POLL_MS) || 10000;
const DEPLOY_GRACE_MS = 5 * 60 * 1000;

const num = (v: any) => Number(v) || 0;
const round = (n: number, p: number) => Math.round(n * 10 ** p) / 10 ** p;
const currencyFactor = (c?: string) =>
  c && c.toUpperCase() === "USC" ? 0.01 : 1;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withOneRetry = async <T>(task: () => Promise<T>): Promise<T> => {
  try {
    return await task();
  } catch (err) {
    if (!isTransientError(err)) throw err;
    await sleep(1000);
    return task();
  }
};

const setState = (id: string, patch: Record<string, any>) =>
  admin.from("broker_connections").update(patch).eq("id", id);

export const syncBrokerTrades = async (
  connectionId: string,
  opts: SyncOptions = {},
): Promise<SyncResult> => {
  const cfg = getSyncConfig();
  const trigger = opts.trigger ?? "scheduled";
  const deadline = performance.now() + (opts.deadlineMs ?? DEFAULT_DEADLINE_MS);

  const { data: first } = await admin
    .from("broker_connections")
    .select("*")
    .eq("id", connectionId)
    .single();
  if (!first || !first.is_active)
    return { synced: 0, skipped: 0, error: "Connection not found" };
  if (!first.meta_account_id)
    return { synced: 0, skipped: 0, error: "MetaApi account not configured" };

  const lock = await admin.rpc("acquire_sync_lock", {
    p_connection_id: connectionId,
    p_seconds: cfg.lockSeconds,
  });
  if (lock.error) {
    return {
      synced: 0,
      skipped: 0,
      error: "Run sql/005_metaapi_lifecycle.sql in Supabase first.",
    };
  }
  if (!lock.data) return { synced: 0, skipped: 0, pending: true };

  try {
    const { data: fresh } = await admin
      .from("broker_connections")
      .select("*")
      .eq("id", connectionId)
      .single();
    const conn = fresh || first;
    if (!conn.is_active)
      return { synced: 0, skipped: 0, error: "Connection not found" };
    return await run(conn, trigger, deadline, cfg);
  } finally {
    await Promise.resolve(
      admin.rpc("release_sync_lock", { p_connection_id: connectionId }),
    ).catch(() => null);
  }
};

const run = async (
  conn: any,
  trigger: SyncTrigger,
  deadline: number,
  cfg: ReturnType<typeof getSyncConfig>,
) => {
  const metaId: string = conn.meta_account_id;
  const readyStarted = Date.now();
  let stage = "account";

  try {
    const account = await withOneRetry(() => getMetaAccount(metaId));
    const running = account.state === "DEPLOYED";
    const region: string | undefined =
      account.region || conn.meta_region || undefined;
    let usageId: string | null = conn.current_usage_id ?? null;
    let windowEndsAt: number = Date.parse(conn.window_ends_at || "") || 0;
    let adopted = false;

    const deployedAtMs = Date.parse(conn.deployed_at || "") || 0;
    const deployInFlight =
      conn.deploy_state === "deploying" &&
      deployedAtMs > 0 &&
      Date.now() - deployedAtMs < DEPLOY_GRACE_MS;

    if (!running && !deployInFlight) {
      if (conn.deploy_state !== "undeployed") {
        await dropWindowRecord(conn, "external");
        await deactivateConnection(conn, "external");
        await setState(conn.id, {
          sync_error:
            "The broker connection stopped. Press Reconnect to start it again.",
        });
        logMeta("window_dropped", {
          connectionId: conn.id,
          metaAccountId: metaId,
          reason: "account_not_deployed",
          state: account.state ?? null,
          connectionStatus: account.connectionStatus ?? null,
          deployState: conn.deploy_state,
        });
        return { synced: 0, skipped: 0, idle: true };
      }
      if (["deploying", "syncing"].includes(conn.sync_status)) {
        await setState(conn.id, {
          sync_status: conn.history_synced ? "success" : "pending",
        });
      }
      return { synced: 0, skipped: 0, idle: true };
    }

    if (running && conn.deploy_state === "undeployed") {
      adopted = true;
      usageId = null;
      windowEndsAt = 0;
      logMeta("adopted_running_account", {
        connectionId: conn.id,
        metaAccountId: metaId,
        trigger,
      });
    }

    if (region && region !== conn.meta_region)
      await setState(conn.id, { meta_region: region });

    stage = "account_info";
    let info: any = null;
    for (;;) {
      info = await getAccountInfo(metaId, region);
      if (info) break;
      await traceConnect(conn, deployedAtMs || null, region).catch(() => null);
      if (performance.now() + READY_STEP_MS > deadline) break;
      await sleep(READY_STEP_MS);
    }

    if (!info) {
      const waitedMin = deployedAtMs ? (Date.now() - deployedAtMs) / 60000 : 0;
      let status: string | undefined = account.connectionStatus;
      if (waitedMin >= cfg.connectFailMin) {
        const latest = await getMetaAccount(metaId).catch(() => null);
        status = latest?.connectionStatus ?? status;
      }
      if (waitedMin >= cfg.connectFailMin && status !== "CONNECTED") {
        const snapshot = await takeSnapshot({
          metaId,
          region,
          deployedAtMs: deployedAtMs || null,
        }).catch(() => null);
        const verdict = snapshot ? classify(snapshot) : null;
        const regions = await probeRegions(metaId).catch(() => null);
        logMeta("connect_failed", {
          connectionId: conn.id,
          metaAccountId: metaId,
          waitedMinutes: Math.round(waitedMin),
          limitMinutes: cfg.connectFailMin,
          state: snapshot?.state ?? account.state,
          connectionStatus: snapshot?.connectionStatus ?? status,
          region: region || null,
          login: conn.account_login,
          server: conn.server_name,
          platform: conn.platform,
          clientApi: snapshot?.client ?? null,
          verdict: verdict?.code ?? "unknown",
          summary: verdict?.summary ?? null,
          next: verdict?.next ?? [],
          snapshot,
          regions,
          timeline: timelineFor(conn.id),
        });
        clearTrace(conn.id);
        await endWindow(conn, "connect_failed");
        return await recordFailure(
          conn,
          failureMessage(verdict?.code, conn.server_name),
          cfg,
          true,
        );
      }
      await setState(conn.id, { sync_status: "deploying", sync_error: null });
      return { synced: 0, skipped: 0, pending: true };
    }

    const readySeconds = deployedAtMs
      ? Math.round((Date.now() - deployedAtMs) / 1000)
      : null;
    const connectTimeline = timelineFor(conn.id);
    if (connectTimeline.length) {
      logMeta("connect_ready", {
        connectionId: conn.id,
        metaAccountId: metaId,
        readySeconds,
        timeline: connectTimeline,
      });
    }
    clearTrace(conn.id);
    await bumpUsage(usageId, 0, 0, true);
    if (conn.deploy_state === "deploying")
      await setState(conn.id, { deploy_state: "deployed" });

    const syncStart = new Date();
    await setState(conn.id, {
      sync_status: "syncing",
      sync_started_at: syncStart.toISOString(),
      sync_error: null,
    });

    const factor = currencyFactor(info.currency);
    const currentBalance = num(info.balance);
    await setState(conn.id, {
      account_balance: round(currentBalance * factor, 2),
      account_currency: info.currency || "USD",
    });

    stage = "import";
    const { from } = syncFrom(conn, cfg);
    const result = await importTrades({
      connection: {
        id: conn.id,
        user_id: conn.user_id,
        broker: conn.broker,
        account_login: conn.account_login,
      },
      metaId,
      region,
      from,
      currentBalance,
      factor,
    });

    await setState(conn.id, {
      last_synced_at: new Date().toISOString(),
      sync_cursor: syncStart.toISOString(),
      sync_status: "success",
      sync_error: null,
      sync_started_at: null,
      history_synced: true,
      trades_synced: (conn.trades_synced || 0) + result.synced,
      consecutive_failures: 0,
      next_attempt_at: null,
    });
    await bumpUsage(usageId, 1, result.synced, true);

    logMeta("sync", {
      connectionId: conn.id,
      metaAccountId: metaId,
      trigger,
      mode: from ? "incremental" : "backfill",
      from: from ? from.toISOString() : null,
      synced: result.synced,
      skipped: result.skipped,
      readySeconds,
      totalSeconds: Math.round((Date.now() - readyStarted) / 1000),
    });

    if (result.synced > 0)
      await evaluateAndEmailRisk(conn.user_id).catch(() => null);

    const windowOver = adopted || windowEndsAt <= Date.now();
    if (windowOver) {
      const closed = await endWindow(
        { ...conn, current_usage_id: usageId },
        adopted ? "adopted" : "window_end",
      );
      return { ...result, undeployed: closed };
    }
    return result;
  } catch (err: any) {
    if (err instanceof HistoryNotReadyError) {
      await setState(conn.id, {
        sync_status: "deploying",
        sync_error: null,
        sync_started_at: null,
      });
      return { synced: 0, skipped: 0, pending: true };
    }
    const transient = isTransientError(err);
    logMeta("sync_failed", {
      connectionId: conn.id,
      metaAccountId: metaId,
      trigger,
      stage,
      transient,
      error: err?.message,
      cause: err?.cause?.code,
    });
    if (transient)
      return await recordTransient(conn, err?.message || "Network timeout");
    return await recordFailure(
      conn,
      err?.message || "Unknown sync error",
      cfg,
      false,
    );
  }
};
