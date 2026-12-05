import { describe, it, expect } from "vitest";
import {
  backoffMinutes,
  billedHours,
  cooldownLeftMs,
  decideForCron,
  decideForEvent,
  estimateCostUsd,
  formatWait,
  getSyncConfig,
  isExpired,
  reconnectAvailableAt,
  syncFrom,
  windowEnd,
  windowMinutes,
  type PolicyConnection,
} from "./syncPolicy";

const cfg = getSyncConfig({});
const TUE = new Date("2026-11-10T12:00:00Z");
const ago = (now: Date, min: number) => new Date(now.getTime() - min * 60000).toISOString();
const open = (now: Date, o: Partial<PolicyConnection> = {}): PolicyConnection => ({
  is_active: true,
  deploy_state: "deployed",
  window_ends_at: ago(now, -100),
  last_synced_at: ago(now, 40),
  last_window_ended_at: null,
  consecutive_failures: 0,
  ...o,
});

describe("config", () => {
  it("defaults follow MetaApi FAQ: 6 hours per start, 30 minute sync, one window per 24 hours", () => {
    expect(cfg.minBilledHours).toBe(6);
    expect(cfg.syncIntervalMin).toBe(30);
    expect(cfg.hourlyRateUsd).toBe(0.0126);
    expect(cfg.reconnectCooldownHours).toBe(24);
  });
  it("reads env overrides and ignores junk", () => {
    const c = getSyncConfig({ METAAPI_MIN_BILLED_HOURS: "1", SYNC_INTERVAL_MINUTES: "abc", SYNC_RECONNECT_COOLDOWN_HOURS: "0" });
    expect(c.minBilledHours).toBe(1);
    expect(c.syncIntervalMin).toBe(30);
    expect(c.reconnectCooldownHours).toBe(0);
  });
});

describe("windows and cost", () => {
  it("window is the billed minimum minus a safety margin so a late cron tick never spills into a second bill", () => {
    expect(windowMinutes(cfg)).toBe(340);
    expect(windowEnd(TUE, cfg).toISOString()).toBe("2026-11-10T17:40:00.000Z");
  });
  it("with hourly billing the window shrinks to 40 minutes", () => {
    expect(windowMinutes(getSyncConfig({ METAAPI_MIN_BILLED_HOURS: "1" }))).toBe(40);
  });
  it("never shorter than 20 minutes", () => {
    expect(windowMinutes(getSyncConfig({ METAAPI_MIN_BILLED_HOURS: "0" }))).toBe(20);
  });
  it("a short deployment still bills the minimum, a long one bills real time", () => {
    expect(billedHours(600, cfg)).toBe(6);
    expect(billedHours(8 * 3600, cfg)).toBe(8);
    expect(estimateCostUsd(600, cfg)).toBeCloseTo(0.0756, 4);
  });
});

describe("reconnect cooldown", () => {
  it("opens 24 hours after the window started, not after it ended", () => {
    expect(reconnectAvailableAt(TUE, cfg)?.toISOString()).toBe("2026-11-11T12:00:00.000Z");
  });
  it("is switched off with a cooldown of 0", () => {
    expect(reconnectAvailableAt(TUE, getSyncConfig({ SYNC_RECONNECT_COOLDOWN_HOURS: "0" }))).toBeNull();
  });
  it("counts down and never goes below zero", () => {
    expect(cooldownLeftMs(ago(TUE, -90), TUE.getTime())).toBe(90 * 60000);
    expect(cooldownLeftMs(ago(TUE, 5), TUE.getTime())).toBe(0);
    expect(cooldownLeftMs(null, TUE.getTime())).toBe(0);
  });
  it("reads as hours and minutes", () => {
    expect(formatWait(18 * 3600000 + 20 * 60000)).toBe("18h 20m");
    expect(formatWait(3 * 3600000)).toBe("3h");
    expect(formatWait(25 * 60000)).toBe("25m");
    expect(formatWait(1000)).toBe("1m");
  });
});

describe("visits and the Sync button", () => {
  it("inside an open window a visit syncs for free, but not more than every 3 minutes", () => {
    expect(decideForEvent(open(TUE), "login", TUE, cfg)).toEqual({ type: "sync" });
    expect(decideForEvent(open(TUE, { last_synced_at: ago(TUE, 1) }), "journal", TUE, cfg)).toEqual({ type: "skip", reason: "fresh" });
  });
  it("a window that is still connecting is resumed, never redeployed", () => {
    expect(decideForEvent(open(TUE, { deploy_state: "deploying" }), "dashboard", TUE, cfg)).toEqual({ type: "resume" });
  });
  it("a visit never starts a window", () => {
    const ended = open(TUE, { deploy_state: "undeployed", window_ends_at: null, last_window_ended_at: ago(TUE, 30) });
    ["login", "dashboard", "journal", "status", "scheduled"].forEach((t) =>
      expect(decideForEvent(ended, t as any, TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" }),
    );
  });
  it("the Sync button never starts a window either", () => {
    const ended = open(TUE, { deploy_state: "undeployed", window_ends_at: null, last_window_ended_at: ago(TUE, 30) });
    expect(decideForEvent(ended, "manual", TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
  });
  it("manual sync inside a window is allowed after 30 seconds and ignores backoff", () => {
    const c = open(TUE, { consecutive_failures: 7, last_synced_at: new Date(TUE.getTime() - 20000).toISOString() });
    expect(decideForEvent(c, "manual", TUE, cfg)).toEqual({ type: "skip", reason: "fresh" });
    expect(decideForEvent({ ...c, last_synced_at: new Date(TUE.getTime() - 40000).toISOString() }, "manual", TUE, cfg)).toEqual({ type: "sync" });
  });
  it("a window that ran out is closed by the next visit", () => {
    expect(decideForEvent(open(TUE, { window_ends_at: ago(TUE, 1) }), "login", TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
    expect(decideForEvent(open(TUE, { window_ends_at: null }), "manual", TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
  });
  it("a row that is connecting for the first time is left alone", () => {
    const fresh = open(TUE, { deploy_state: "undeployed", window_ends_at: null, last_window_ended_at: null });
    expect(decideForEvent(fresh, "login", TUE, cfg)).toEqual({ type: "skip", reason: "starting" });
  });
  it("paused and backed off connections are left alone by automatic visits", () => {
    expect(decideForEvent(open(TUE, { consecutive_failures: 5 }), "login", TUE, cfg)).toEqual({ type: "skip", reason: "paused" });
    expect(decideForEvent(open(TUE, { next_attempt_at: ago(TUE, -30) }), "login", TUE, cfg)).toEqual({ type: "skip", reason: "backoff" });
  });
  it("a disconnected connection is skipped", () => {
    expect(decideForEvent(open(TUE, { is_active: false }), "manual", TUE, cfg)).toEqual({ type: "skip", reason: "inactive_connection" });
  });
});

describe("scheduled sync", () => {
  it("syncs a deployed connection when 30 minutes have passed", () => {
    expect(decideForCron(open(TUE, { last_synced_at: ago(TUE, 31) }), TUE, cfg)).toEqual({ type: "sync" });
    expect(decideForCron(open(TUE, { last_synced_at: ago(TUE, 20) }), TUE, cfg)).toEqual({ type: "skip", reason: "not_due" });
  });
  it("ends the window and disconnects when it is over, with no second window after it", () => {
    expect(decideForCron(open(TUE, { window_ends_at: ago(TUE, 1) }), TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
    expect(decideForCron(open(TUE, { window_ends_at: null }), TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
  });
  it("never starts a window by itself", () => {
    const idle = open(TUE, { deploy_state: "undeployed", window_ends_at: null, last_window_ended_at: ago(TUE, 700), last_synced_at: ago(TUE, 900) });
    expect(decideForCron(idle, TUE, cfg)).toEqual({ type: "undeploy", reason: "window_end" });
  });
  it("resumes a window that is still connecting", () => {
    expect(decideForCron(open(TUE, { deploy_state: "deploying" }), TUE, cfg)).toEqual({ type: "resume" });
  });
  it("skips disconnected rows", () => {
    expect(decideForCron(open(TUE, { is_active: false }), TUE, cfg)).toEqual({ type: "skip", reason: "inactive_connection" });
  });
});

describe("expired rows", () => {
  it("tells a connected row whose window is over from one that is still running or still starting", () => {
    expect(isExpired(open(TUE), TUE)).toBe(false);
    expect(isExpired(open(TUE, { window_ends_at: ago(TUE, 1) }), TUE)).toBe(true);
    expect(isExpired(open(TUE, { deploy_state: "undeployed", window_ends_at: null, last_window_ended_at: ago(TUE, 5) }), TUE)).toBe(true);
    expect(isExpired(open(TUE, { deploy_state: "undeployed", window_ends_at: null }), TUE)).toBe(false);
    expect(isExpired(open(TUE, { is_active: false, window_ends_at: ago(TUE, 1) }), TUE)).toBe(false);
  });
});

describe("failure backoff", () => {
  it("1h, 4h, 16h, then 24h at most", () => {
    expect([1, 2, 3, 4, 5].map(backoffMinutes)).toEqual([60, 240, 960, 1440, 1440]);
  });
});

describe("incremental window", () => {
  it("first import is a full backfill", () => {
    expect(syncFrom({ history_synced: false }, cfg)).toEqual({ backfill: true, from: null });
  });
  it("later syncs start 3 hours before the cursor, not 14 days back", () => {
    const r = syncFrom({ history_synced: true, sync_cursor: "2026-11-10T10:00:00.000Z" }, cfg);
    expect(r.backfill).toBe(false);
    expect(r.from?.toISOString()).toBe("2026-11-10T07:00:00.000Z");
  });
  it("falls back to last_synced_at for rows from before the cursor existed", () => {
    expect(syncFrom({ history_synced: true, last_synced_at: "2026-11-10T10:00:00.000Z" }, cfg).from?.toISOString()).toBe("2026-11-10T07:00:00.000Z");
  });
  it("backfills when the connection claims to be synced but has no position to resume from", () => {
    expect(syncFrom({ history_synced: true }, cfg)).toEqual({ backfill: true, from: null });
  });
});
