// @ts-ignore -- Vitest types may be unavailable in the editor's TypeScript project.
import { describe, it, expect } from "vitest";
import {
  bySession,
  bySetup,
  byEmotion,
  byDirection,
  computeDiscipline,
  computeKpis,
  equitySeries,
  filterRange,
  formatRatio,
  formatUsd,
  monotonePath,
} from "@/lib/insightsAnalytics";

const NOW = new Date(2026, 10, 15, 14, 0, 0).getTime();
const at = (daysAgo: number, hour = 10) =>
  new Date(2026, 10, 15 - daysAgo, hour, 0, 0).toISOString();
let n = 0;
const t = (daysAgo: number, pnl: number, o: any = {}) => ({
  id: `t${++n}`,
  pnl,
  roi: pnl,
  closed_at: at(daysAgo),
  ...o,
});

describe("range filter", () => {
  const trades = [t(0, 1), t(6, 1), t(7, 1), t(29, 1), t(30, 1), t(200, 1)];
  it("keeps whole days inside the window", () => {
    expect(filterRange(trades, "7d", NOW)).toHaveLength(2);
    expect(filterRange(trades, "30d", NOW)).toHaveLength(4);
    expect(filterRange(trades, "90d", NOW)).toHaveLength(5);
    expect(filterRange(trades, "all", NOW)).toHaveLength(6);
  });
  it("drops trades without a date", () => {
    expect(filterRange([{ id: "x", pnl: 1 }], "all", NOW)).toHaveLength(0);
  });
});

describe("kpis", () => {
  const trades = [
    t(5, 100, { result: "win", opened_at: at(5, 9), closed_at: at(5, 11) }),
    t(4, -40, { result: "loss", opened_at: at(4, 9), closed_at: at(4, 10) }),
    t(3, -20, { result: "loss" }),
    t(2, 60, { result: "win" }),
    t(1, 80, { result: "win" }),
    t(0, 80, { result: "win" }),
  ];
  const k = computeKpis(trades);
  it("counts and sums", () => {
    expect(k.count).toBe(6);
    expect(k.wins).toBe(4);
    expect(k.losses).toBe(2);
    expect(k.netPnl).toBe(260);
    expect(k.winRate).toBeCloseTo(66.67, 1);
    expect(k.expectancy).toBeCloseTo(43.33, 1);
  });
  it("profit factor, averages and payoff", () => {
    expect(k.grossWin).toBe(320);
    expect(k.grossLoss).toBe(60);
    expect(k.profitFactor).toBeCloseTo(5.33, 2);
    expect(k.avgWin).toBe(80);
    expect(k.avgLoss).toBe(30);
    expect(k.payoff).toBeCloseTo(2.67, 2);
  });
  it("streaks and extremes", () => {
    expect(k.longestWin).toBe(3);
    expect(k.longestLoss).toBe(2);
    expect(k.current).toEqual({ type: "win", length: 3 });
    expect(k.bestTrade).toBe(100);
    expect(k.worstTrade).toBe(-40);
  });
  it("hold time uses only trades with both timestamps", () => {
    expect(k.avgHoldMs).toBe(90 * 60000);
    expect(k.activeDays).toBe(6);
  });
  it("handles no losses, no trades and merged positions", () => {
    expect(computeKpis([t(1, 10, { result: "win" })]).profitFactor).toBe(
      Infinity,
    );
    const empty = computeKpis([]);
    expect(empty.count).toBe(0);
    expect(empty.winRate).toBeNull();
    expect(empty.profitFactor).toBeNull();
    const merged = computeKpis([
      t(1, 10, { journal_group_id: "G", result: "win" }),
      t(1, 5, { journal_group_id: "G", result: "win" }),
    ]);
    expect(merged.count).toBe(1);
    expect(merged.netPnl).toBe(15);
  });
});

describe("equity series", () => {
  const trades = [t(10, 100), t(8, 50), t(6, -70), t(5, -50), t(2, 200)];
  const s = equitySeries(trades, "30d", NOW);
  it("has one point per day and ends on the net", () => {
    expect(s.empty).toBe(false);
    expect(s.points).toHaveLength(30);
    expect(s.points[s.points.length - 1].value).toBe(230);
    expect(s.net).toBe(230);
  });
  it("carries the total across quiet days", () => {
    const idx = s.points.findIndex((p) => p.value === 100);
    expect(s.points[idx + 1].value).toBe(100);
  });
  it("finds the deepest drawdown from the running peak", () => {
    expect(s.drawdown?.amount).toBe(-120);
    expect(s.points[s.drawdown!.index].value).toBe(30);
  });
  it("is empty with fewer than two trades", () => {
    expect(equitySeries([t(1, 5)], "30d", NOW).empty).toBe(true);
    expect(equitySeries([], "30d", NOW).empty).toBe(true);
  });
  it("starts at the first trade for all time", () => {
    const all = equitySeries([t(100, 10), t(50, 10)], "all", NOW);
    expect(all.points).toHaveLength(101);
    expect(all.points[0].value).toBe(10);
  });
  it("reports no drawdown on a curve that only rises", () => {
    expect(equitySeries([t(5, 10), t(3, 10)], "7d", NOW).drawdown).toBeNull();
  });
});

describe("smooth line", () => {
  it("starts with M and uses cubic segments", () => {
    const d = monotonePath([
      { x: 0, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 5 },
    ]);
    expect(d.startsWith("M0.00,10.00")).toBe(true);
    expect((d.match(/C/g) || []).length).toBe(2);
  });
  it("does not overshoot a flat run", () => {
    const d = monotonePath([
      { x: 0, y: 50 },
      { x: 10, y: 50 },
      { x: 20, y: 10 },
      { x: 30, y: 10 },
    ]);
    const ys = [...d.matchAll(/(-?\d+\.\d+),(-?\d+\.\d+)/g)].map((m) =>
      Number(m[2]),
    );
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...ys)).toBeLessThanOrEqual(50);
  });
  it("copes with one and zero points", () => {
    expect(monotonePath([])).toBe("");
    expect(monotonePath([{ x: 1, y: 2 }])).toBe("M1,2");
  });
});

describe("breakdowns", () => {
  it("groups setups ignoring case and spacing, falls back to strategy, skips blanks", () => {
    const rows = bySetup([
      t(2, 50, { setup: "breakout retest", result: "win" }),
      t(1, 30, { setup: "Breakout  retest", result: "win" }),
      t(3, -20, { strategy: "Range fade", result: "loss" }),
      t(4, 99, { setup: "  " }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: "Breakout retest",
      count: 2,
      pnl: 80,
      wins: 2,
      winRate: 100,
    });
    expect(rows[1]).toMatchObject({ name: "Range fade", pnl: -20 });
  });
  it("groups emotions by the first one", () => {
    const rows = byEmotion([
      t(1, 10, { emotion: "Calm" }),
      t(2, -5, { emotions: ["Anxious", "Calm"] }),
      t(3, 5, { emotion: "calm" }),
    ]);
    expect(rows.map((r) => [r.name, r.count])).toEqual([
      ["Calm", 2],
      ["Anxious", 1],
    ]);
  });
  it("always returns buy and sell", () => {
    const rows = byDirection([t(1, 10, { trade_type: "long" })]);
    expect(rows.map((r) => r.name)).toEqual(["Buy", "Sell"]);
    expect(rows[1].count).toBe(0);
  });
  it("buckets sessions by UTC hour and skips date-only values", () => {
    const rows = bySession([
      t(1, 10, { opened_at: "2026-11-10T03:00:00Z" }),
      t(1, -5, { opened_at: "2026-11-10T08:30:00Z" }),
      t(1, 20, { opened_at: "2026-11-10T13:00:00Z" }),
      t(1, 7, { opened_at: "2026-11-10T22:00:00Z" }),
      t(1, 99, { opened_at: null, closed_at: "2026-11-10" }),
    ]);
    expect(rows.map((r) => r.count)).toEqual([1, 1, 1, 1]);
    expect(rows[2].pnl).toBe(20);
  });
});

describe("discipline", () => {
  const d = computeDiscipline([
    t(1, 50, {
      plan_adherence: "followed_completely",
      journal_status: "complete",
      execution_rating: 8,
    }),
    t(2, 20, {
      plan_adherence: "mostly_followed",
      journal_status: "complete",
      execution_rating: 6,
    }),
    t(3, -70, {
      plan_adherence: "deviated_significantly",
      journal_status: "incomplete",
    }),
    t(4, -10, { plan_adherence: "no_clear_plan" }),
    t(5, 5),
  ]);
  it("splits money by whether the plan was followed", () => {
    expect(d.planned).toBe(4);
    expect(d.followed).toEqual({ count: 2, pnl: 70 });
    expect(d.broken).toEqual({ count: 2, pnl: -80 });
  });
  it("journal rate and execution average", () => {
    expect(d.journalTotal).toBe(3);
    expect(d.journalRate).toBeCloseTo(66.67, 1);
    expect(d.avgExecution).toBe(7);
  });
  it("lists every plan answer in order", () => {
    expect(d.breakdown.map((b) => b.count)).toEqual([1, 1, 0, 1, 1]);
  });
  it("is null safe with nothing", () => {
    const e = computeDiscipline([]);
    expect(e.journalRate).toBeNull();
    expect(e.avgExecution).toBeNull();
  });
});

describe("formatting", () => {
  it("shows whole dollars from 100 up and cents below", () => {
    expect(formatUsd(3420, true)).toBe("+$3,420");
    expect(formatUsd(-420)).toBe("-$420");
    expect(formatUsd(12.5)).toBe("$12.50");
    expect(formatUsd(-0.001)).toBe("$0.00");
    expect(formatUsd(0, true)).toBe("$0.00");
  });
  it("ratios", () => {
    expect(formatRatio(null)).toBe("—");
    expect(formatRatio(Infinity)).toBe("∞");
    expect(formatRatio(1.234)).toBe("1.23");
  });
});
