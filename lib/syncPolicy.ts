export type SyncTrigger =
  | "connect"
  | "reconnect"
  | "login"
  | "dashboard"
  | "journal"
  | "manual"
  | "scheduled"
  | "status";

export interface SyncConfig {
  minBilledHours: number;
  hourlyRateUsd: number;
  syncIntervalMin: number;
  eventMinGapMin: number;
  manualMinGapSec: number;
  windowSafetyMin: number;
  reconnectCooldownHours: number;
  maxFailures: number;
  connectFailMin: number;
  overlapMin: number;
  lockSeconds: number;
}

const readNumber = (raw: string | undefined, fallback: number, min = 0) => {
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= min ? n : fallback;
};

export const getSyncConfig = (
  env: Record<string, string | undefined> = process.env,
): SyncConfig => ({
  minBilledHours: readNumber(env.METAAPI_MIN_BILLED_HOURS, 6),
  hourlyRateUsd: readNumber(
    env.METAAPI_HOURLY_RATE_USD,
    env.METAAPI_ACCOUNT_TYPE === "cloud-g1" ? 0.039375 : 0.0126,
  ),
  syncIntervalMin: readNumber(env.SYNC_INTERVAL_MINUTES, 30, 5),
  eventMinGapMin: readNumber(env.SYNC_EVENT_MIN_GAP_MINUTES, 3),
  manualMinGapSec: readNumber(env.SYNC_MANUAL_MIN_GAP_SECONDS, 30),
  windowSafetyMin: readNumber(env.SYNC_WINDOW_SAFETY_MINUTES, 20),
  reconnectCooldownHours: readNumber(env.SYNC_RECONNECT_COOLDOWN_HOURS, 24),
  maxFailures: readNumber(env.SYNC_MAX_FAILURES, 5, 1),
  connectFailMin: readNumber(env.SYNC_CONNECT_FAIL_MINUTES, 15, 1),
  overlapMin: readNumber(env.SYNC_OVERLAP_MINUTES, 180),
  lockSeconds: readNumber(env.SYNC_LOCK_SECONDS, 280, 30),
});

export interface PolicyConnection {
  is_active: boolean;
  deploy_state?: string | null;
  window_ends_at?: string | null;
  last_synced_at?: string | null;
  last_window_ended_at?: string | null;
  next_attempt_at?: string | null;
  consecutive_failures?: number | null;
  reconnect_available_at?: string | null;
}

export type Action =
  | { type: "skip"; reason: string }
  | { type: "sync" }
  | { type: "resume" }
  | { type: "undeploy"; reason: string };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

export const windowMinutes = (cfg: SyncConfig) =>
  Math.max(20, Math.round(cfg.minBilledHours * 60 - cfg.windowSafetyMin));

export const windowEnd = (start: Date, cfg: SyncConfig) =>
  new Date(start.getTime() + windowMinutes(cfg) * MIN);

export const billedHours = (deployedSeconds: number, cfg: SyncConfig) =>
  Math.max(cfg.minBilledHours, Math.max(0, deployedSeconds) / 3600);

export const estimateCostUsd = (deployedSeconds: number, cfg: SyncConfig) =>
  billedHours(deployedSeconds, cfg) * cfg.hourlyRateUsd;

export const reconnectAvailableAt = (
  windowStart: Date,
  cfg: SyncConfig,
): Date | null =>
  cfg.reconnectCooldownHours > 0
    ? new Date(windowStart.getTime() + cfg.reconnectCooldownHours * HOUR)
    : null;

export const cooldownLeftMs = (
  availableAt: string | null | undefined,
  now: number,
) => {
  const t = ms(availableAt);
  return Number.isFinite(t) ? Math.max(0, t - now) : 0;
};

export const formatWait = (waitMs: number) => {
  const totalMin = Math.max(1, Math.ceil(waitMs / MIN));
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

const ageMin = (iso: string | null | undefined, now: Date) => {
  const t = ms(iso);
  return Number.isFinite(t) ? (now.getTime() - t) / MIN : Infinity;
};

const blocked = (
  c: PolicyConnection,
  now: Date,
  cfg: SyncConfig,
): string | null => {
  if ((c.consecutive_failures || 0) >= cfg.maxFailures) return "paused";
  const next = ms(c.next_attempt_at);
  if (Number.isFinite(next) && next > now.getTime()) return "backoff";
  return null;
};

const windowIsOver = (c: PolicyConnection, now: Date) => {
  const end = ms(c.window_ends_at);
  return !Number.isFinite(end) || end <= now.getTime();
};

export const isExpired = (c: PolicyConnection, now: Date) => {
  if (!c.is_active) return false;
  const state = c.deploy_state || "undeployed";
  if (state === "undeployed") return Boolean(c.last_window_ended_at);
  return windowIsOver(c, now);
};

const expiry = (c: PolicyConnection, now: Date): Action | null => {
  if (!c.is_active) return { type: "skip", reason: "inactive_connection" };
  const state = c.deploy_state || "undeployed";
  if (state === "undeployed") {
    return c.last_window_ended_at
      ? { type: "undeploy", reason: "window_end" }
      : { type: "skip", reason: "starting" };
  }
  if (windowIsOver(c, now)) return { type: "undeploy", reason: "window_end" };
  return null;
};

export const decideForEvent = (
  c: PolicyConnection,
  trigger: SyncTrigger,
  now: Date,
  cfg: SyncConfig,
): Action => {
  const done = expiry(c, now);
  if (done) return done;

  const manual = trigger === "manual";
  if (!manual) {
    const why = blocked(c, now, cfg);
    if (why) return { type: "skip", reason: why };
  }

  if (c.deploy_state === "deploying") return { type: "resume" };

  const gap = manual ? cfg.manualMinGapSec / 60 : cfg.eventMinGapMin;
  if (ageMin(c.last_synced_at, now) < gap)
    return { type: "skip", reason: "fresh" };
  return { type: "sync" };
};

export const decideForCron = (
  c: PolicyConnection,
  now: Date,
  cfg: SyncConfig,
): Action => {
  const done = expiry(c, now);
  if (done) return done;
  if (c.deploy_state === "deploying") return { type: "resume" };
  return ageMin(c.last_synced_at, now) >= cfg.syncIntervalMin
    ? { type: "sync" }
    : { type: "skip", reason: "not_due" };
};

export const backoffMinutes = (failures: number) =>
  Math.min(24 * 60, 60 * 4 ** Math.max(0, failures - 1));

export const syncFrom = (
  c: {
    history_synced?: boolean | null;
    sync_cursor?: string | null;
    last_synced_at?: string | null;
  },
  cfg: SyncConfig,
): { backfill: boolean; from: Date | null } => {
  if (!c.history_synced) return { backfill: true, from: null };
  const anchor = ms(c.sync_cursor) || ms(c.last_synced_at);
  if (!Number.isFinite(anchor) || !anchor)
    return { backfill: true, from: null };
  return { backfill: false, from: new Date(anchor - cfg.overlapMin * MIN) };
};
