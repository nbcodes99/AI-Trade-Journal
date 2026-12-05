import { describe, it, expect } from "vitest";
import {
  cooldownLeftMs,
  decideForCron,
  getSyncConfig,
  reconnectAvailableAt,
  windowEnd,
  type PolicyConnection,
  type SyncConfig,
} from "./syncPolicy";

const MIN = 60000;
const HOUR = 60 * MIN;
const DAYS = 30;
const START = Date.parse("2026-11-02T00:00:00Z");

interface Persona {
  name: string;
  wantsConnect: (day: number, minuteOfDay: number) => boolean;
}

const personas: Persona[] = [
  { name: "Reconnects the moment it is allowed", wantsConnect: () => true },
  { name: "Tries at 08:00 and again at 20:00", wantsConnect: (_d, m) => (m >= 8 * 60 && m < 8 * 60 + 10) || (m >= 20 * 60 && m < 20 * 60 + 10) },
  { name: "Reconnects on Mondays only", wantsConnect: (d, m) => d % 7 === 0 && m >= 9 * 60 && m < 9 * 60 + 10 },
  { name: "Connects once and never comes back", wantsConnect: (d, m) => d === 0 && m >= 10 * 60 && m < 10 * 60 + 10 },
];

const simulate = (p: Persona, cfg: SyncConfig) => {
  let conn: PolicyConnection & { deployed_at?: number } | null = null;
  let availableAt: string | null = null;
  let windows = 0;
  let deployedHours = 0;
  let syncs = 0;
  let waitedOnCooldown = 0;

  for (let t = START; t < START + DAYS * 24 * HOUR; t += 10 * MIN) {
    const now = new Date(t);
    const day = Math.floor((t - START) / (24 * HOUR));
    const minuteOfDay = now.getUTCHours() * 60 + now.getUTCMinutes();

    if (!conn && p.wantsConnect(day, minuteOfDay)) {
      if (cooldownLeftMs(availableAt, t) > 0) {
        waitedOnCooldown++;
      } else {
        windows++;
        conn = {
          is_active: true,
          deploy_state: "deployed",
          deployed_at: t,
          window_ends_at: windowEnd(now, cfg).toISOString(),
          last_synced_at: new Date(t + 3 * MIN).toISOString(),
          last_window_ended_at: null,
          consecutive_failures: 0,
        };
        availableAt = reconnectAvailableAt(now, cfg)?.toISOString() ?? null;
        syncs++;
      }
    }

    if (conn) {
      const a = decideForCron(conn, now, cfg);
      if (a.type === "sync") {
        conn.last_synced_at = now.toISOString();
        syncs++;
      } else if (a.type === "undeploy") {
        deployedHours += (t - (conn.deployed_at as number)) / HOUR;
        conn = null;
      }
    }
  }
  if (conn) deployedHours += (START + DAYS * 24 * HOUR - (conn.deployed_at as number)) / HOUR;

  const billedHours = windows * Math.max(cfg.minBilledHours, deployedHours / Math.max(windows, 1));
  return { windows, deployedHours, billedHours, costUsd: billedHours * cfg.hourlyRateUsd, syncs, waitedOnCooldown };
};

describe("30 day cost with one window per 24 hours", () => {
  const g2 = getSyncConfig({});
  const g1 = getSyncConfig({ METAAPI_ACCOUNT_TYPE: "cloud-g1" });

  it("the busiest possible account gets a window every 24 hours and never more", () => {
    const r = simulate(personas[0], g2);
    expect(r.windows).toBe(DAYS);
    expect(r.costUsd).toBeCloseTo(DAYS * 6 * 0.0126, 1);
    expect(r.deployedHours / r.windows).toBeLessThan(6);
  });

  it("a user who asks again too early is told to wait, and costs nothing extra", () => {
    const r = simulate(personas[1], g2);
    expect(r.windows).toBe(DAYS);
    expect(r.waitedOnCooldown).toBeGreaterThan(0);
  });

  it("casual and one-off users cost almost nothing", () => {
    expect(simulate(personas[2], g2).windows).toBeLessThanOrEqual(5);
    const once = simulate(personas[3], g2);
    expect(once.windows).toBe(1);
    expect(once.costUsd).toBeCloseTo(6 * 0.0126, 3);
  });

  it("the worst case on cloud-g1 stays under 10 dollars a month per account", () => {
    expect(simulate(personas[0], g1).costUsd).toBeLessThan(10);
  });

  it("switching the cooldown off lets a user reconnect straight away", () => {
    const off = getSyncConfig({ SYNC_RECONNECT_COOLDOWN_HOURS: "0" });
    expect(simulate(personas[0], off).windows).toBeGreaterThan(DAYS);
  });
});
