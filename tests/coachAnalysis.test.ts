import { describe, it, expect } from "vitest";
import {
  analyse,
  buildPlan,
  captureRatio,
  clusterSetups,
  detectBehaviours,
  detectMistakes,
  pickWindow,
  sortFindings,
  spanText,
  usd,
  type CoachTrade,
} from "./src/lib/coachAnalysis";

const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const DAY = 86_400_000;
let n = 0;

const at = (daysAgo: number, hour: number, minute = 0) => new Date(NOW - daysAgo * DAY + (hour - 12) * 3_600_000 + minute * 60_000).toISOString();

const trade = (daysAgo: number, hour: number, minute: number, holdMin: number, pnl: number, o: Partial<CoachTrade> = {}): CoachTrade => ({
  id: `t${++n}`,
  pnl,
  roi: pnl / 10,
  result: pnl >= 0 ? "win" : "loss",
  opened_at: at(daysAgo, hour, minute),
  closed_at: at(daysAgo, hour, minute + holdMin),
  ...o,
});

const find = (ts: CoachTrade[], key: string, rules = {}) => detectBehaviours(ts, rules).find((f) => f.key === key)!;

const revengeSet = (afterLossWins: boolean): CoachTrade[] => {
  const out: CoachTrade[] = [];
  for (let d = 1; d <= 10; d++) {
    out.push(trade(d, 9, 0, 20, -40));
    out.push(trade(d, 9, 24, 15, afterLossWins ? 55 : -35, { emotion: afterLossWins ? "calm" : "frustrated" }));
  }
  for (let d = 11; d <= 18; d++) out.push(trade(d, 10, 0, 30, d % 2 ? 60 : -30));
  return out;
};

describe("window", () => {
  const spread = (count: number, spanDays: number) => Array.from({ length: count }, (_, i) => trade((i * spanDays) / count + 0.5, 10, 0, 10, 10));
  it("uses 30 days when there are enough trades", () => {
    const w = pickWindow(spread(14, 28), NOW);
    expect(w.label).toBe("Last 30 days");
    expect(w.trades).toHaveLength(14);
  });
  it("widens to 90 days, then a year, then all time", () => {
    expect(pickWindow([...spread(4, 25), ...spread(8, 80).map((t, i) => ({ ...t, closed_at: at(40 + i, 10) }))], NOW).label).toBe("Last 90 days");
    expect(pickWindow(spread(12, 300).map((t, i) => ({ ...t, closed_at: at(100 + i * 10, 10) })), NOW).label).toBe("Last year");
    expect(pickWindow(spread(12, 100).map((t, i) => ({ ...t, closed_at: at(400 + i * 10, 10) })), NOW).label).toBe("All time");
  });
  it("merges split positions into one trade and ignores undated rows", () => {
    const rows = [trade(1, 10, 0, 5, 10, { journal_group_id: "G" }), trade(1, 10, 6, 5, 5, { journal_group_id: "G" }), { id: "x", pnl: 3 } as CoachTrade];
    expect(pickWindow(rows, NOW).trades).toHaveLength(1);
  });
});

describe("revenge trading", () => {
  it("flags a trader whose trades after a loss lose far more often", () => {
    const f = find(revengeSet(false), "revenge");
    expect(f.severity).toBe("high");
    expect(f.text).toMatch(/After a loss, your next trade loses 100% of the time against \d+% otherwise/);
    expect(f.text).toMatch(/median 4 minutes/);
    expect(f.text).toMatch(/100% of them as frustrated, impatient, greedy or FOMO/);
    expect(f.facts.tradesAfterLoss).toBe(10);
  });
  it("is clear when trades after a loss do fine", () => {
    const f = find(revengeSet(true), "revenge");
    expect(f.severity).toBe("clear");
    expect(f.text).toMatch(/No sign of revenge trading/);
  });
  it("needs enough trades after a loss", () => {
    const f = find([trade(1, 9, 0, 10, -10), trade(1, 10, 0, 10, 10), trade(2, 9, 0, 10, 10), trade(3, 9, 0, 10, 10)], "revenge");
    expect(f.severity).toBe("nodata");
  });
  it("only compares trades from the same day", () => {
    const rows: CoachTrade[] = [];
    for (let d = 1; d <= 12; d++) rows.push(trade(d, 15, 0, 10, d % 2 ? -20 : 20));
    expect(find(rows, "revenge").severity).toBe("nodata");
  });
});

describe("overtrading", () => {
  const busyDays = (perDay: number, days: number, pnl: number) => {
    const out: CoachTrade[] = [];
    for (let d = 1; d <= days; d++) for (let k = 0; k < perDay; k++) out.push(trade(d, 8 + k, 0, 20, pnl));
    return out;
  };
  it("counts days over the trader's own limit and compares the money", () => {
    const rows = [...busyDays(2, 8, 30), ...busyDays(6, 3, -20).map((t, i) => ({ ...t, closed_at: at(20 + Math.floor(i / 6), 8 + (i % 6)), opened_at: at(20 + Math.floor(i / 6), 8 + (i % 6)) }))];
    const f = find(rows, "overtrading", { maxTradesPerDay: 3 });
    expect(f.severity).toBe("high");
    expect(f.text).toBe("You went over your 3-trade limit on 3 of 11 trading days. Those days averaged -$120 against $60 on the rest.");
  });
  it("uses a default limit of 5 when the trader has not set one", () => {
    const f = find(busyDays(6, 6, 10), "overtrading");
    expect(f.facts.dailyLimit).toBe(5);
    expect(f.severity).toBe("high");
  });
  it("is clear inside the limit and has no data on very few days", () => {
    expect(find(busyDays(2, 8, 10), "overtrading").severity).toBe("clear");
    expect(find(busyDays(2, 3, 10), "overtrading").severity).toBe("nodata");
  });
});

describe("early exits", () => {
  const long = (daysAgo: number, exit: number, o: Partial<CoachTrade> = {}) =>
    trade(daysAgo, 10, 0, 30, exit > 100 ? 40 : -40, { entry: 100, exit, take_profit: 110, stop_loss: 95, trade_type: "long", ...o });
  it("measures how much of the target winners reach", () => {
    expect(captureRatio(long(1, 103))).toBeCloseTo(0.3);
    expect(captureRatio(long(1, 110))).toBe(1);
    expect(captureRatio({ ...long(1, 95), take_profit: null })).toBeNull();
    expect(captureRatio({ id: "s", entry: 100, exit: 92, take_profit: 90 })).toBeCloseTo(0.8);
  });
  it("flags winners closed far from target and ties it to nervous emotions", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((d) => long(d, 103, { emotion: "anxious" }));
    rows.push(long(7, 110), long(8, 110));
    const f = find(rows, "early_exits");
    expect(f.severity).toBe("high");
    expect(f.text).toBe("6 of your 8 winning trades with a take profit closed before reaching 60% of it. You journaled 100% of those as fearful, anxious or unsure.");
  });
  it("is clear when winners reach target", () => {
    const rows = [1, 2, 3, 4, 5].map((d) => long(d, 110));
    expect(find(rows, "early_exits").severity).toBe("clear");
  });
  it("falls back to hold time when there are no targets", () => {
    const rows: CoachTrade[] = [];
    for (let d = 1; d <= 5; d++) rows.push(trade(d, 9, 0, 10, 30), trade(d, 12, 0, 90, -30));
    const f = find(rows, "early_exits");
    expect(f.severity).toBe("medium");
    expect(f.text).toBe("You hold winners for 10 minutes but losers for 1.5 hours. Winners are being cut short.");
  });
  it("has no data without targets or timestamps", () => {
    expect(find([trade(1, 9, 0, 10, 10, { opened_at: null, closed_at: "2026-11-10" })], "early_exits").severity).toBe("nodata");
  });
});

describe("impulsive entries", () => {
  const planned = (kept: number, broke: number): CoachTrade[] => [
    ...Array.from({ length: kept }, (_, i) => trade(i + 1, 9, 0, 10, 30, { plan_adherence: "followed_completely" })),
    ...Array.from({ length: broke }, (_, i) => trade(i + 20, 9, 0, 10, -20, { plan_adherence: i % 2 ? "deviated_significantly" : "no_clear_plan" })),
  ];
  it("compares money when the plan was broken and kept", () => {
    const f = find(planned(6, 4), "impulsive");
    expect(f.severity).toBe("high");
    expect(f.text).toBe("4 of your 10 journaled trades broke your plan. They made -$80 in total against $180 for the trades that followed it.");
  });
  it("is clear when the plan is kept and has no data when little is journaled", () => {
    expect(find(planned(19, 1), "impulsive").severity).toBe("clear");
    expect(find(planned(3, 1), "impulsive").severity).toBe("nodata");
  });
});

describe("emotional trading", () => {
  const felt = (emotion: string, count: number, pnl: number, from: number) => Array.from({ length: count }, (_, i) => trade(from + i, 9, 0, 10, pnl, { emotion }));
  it("names the emotion that costs the most and the one that pays", () => {
    const f = find([...felt("frustrated", 4, -30, 1), ...felt("calm", 5, 40, 10), ...felt("fomo", 1, -500, 20)], "emotional");
    expect(f.severity).toBe("high");
    expect(f.text).toBe("Trades taken while frustrated lose 100% of the time and made -$120 across 4 trades. Calm trades are your best at $200.");
    expect(f.facts.worstEmotion).toBe("Frustrated");
  });
  it("is clear when nothing loses money and has no data with one emotion", () => {
    expect(find([...felt("anxious", 3, 10, 1), ...felt("calm", 3, 20, 10)], "emotional").severity).toBe("clear");
    expect(find(felt("calm", 6, 10, 1), "emotional").severity).toBe("nodata");
  });
});

describe("switching strategies", () => {
  const labelled = (labels: string[]) => labels.map((s, i) => trade(i + 1, 9, 0, 10, 10, { strategy: s }));
  it("groups wording variations of the same setup", () => {
    const c = clusterSetups(labelled(["Breakout retest on the 15m", "breakout retest", "Retest of the breakout level", "Liquidity sweep reversal", "liquidity sweep"]));
    expect(c.map((x) => x.count).sort()).toEqual([2, 3]);
  });
  it("flags a trader who uses a new idea almost every trade", () => {
    const f = find(labelled(["liquidity sweep", "ema pullback", "news spike", "range fade", "order block", "supply zone", "trend line break", "fib retracement", "vwap bounce"]), "inconsistency");
    expect(f.severity).toBe("high");
    expect(f.text).toBe("You used 9 different setups across your last 9 journaled trades and 9 of them only once.");
  });
  it("is clear for a trader with two repeated setups", () => {
    const f = find(labelled(Array.from({ length: 10 }, (_, i) => (i % 2 ? "Breakout retest" : "Liquidity sweep"))), "inconsistency");
    expect(f.severity).toBe("clear");
  });
});

describe("mistakes", () => {
  it("counts journal tags and derived mistakes once per trade", () => {
    const rows: CoachTrade[] = [
      trade(1, 9, 0, 10, 10, { mistakes: ["entered_early", "outside_plan"], plan_adherence: "deviated_slightly", entry: 100, stop_loss: 99 }),
      trade(2, 9, 0, 10, 10, { mistakes: ["entered_early", "bogus_key"], entry: 100, stop_loss: 99 }),
      trade(3, 9, 0, 10, -10, { mistakes: ["moved_stop"], entry: 100, stop_loss: 99 }),
      trade(4, 9, 0, 10, 10, { entry: 100, exit: 103, take_profit: 110, stop_loss: 99 }),
      trade(5, 9, 0, 10, 10, { entry: 100, mistakes: ["no_stop"] }),
    ];
    const m = detectMistakes(rows);
    expect(m.map((x) => [x.key, x.count])).toEqual([
      ["entered_early", 2],
      ["closed_early", 1],
      ["moved_stop", 1],
      ["outside_plan", 1],
      ["no_stop", 1],
    ]);
    expect(m[0].label).toBe("Entering before confirmation");
    expect(m[0].percent).toBe(40);
  });
  it("never guesses a missing stop loss from synced data", () => {
    expect(detectMistakes([trade(1, 9, 0, 10, 10, { entry: 100, stop_loss: null }), trade(2, 9, 0, 10, 10, { entry: 100 })])).toEqual([]);
  });
  it("flags oversized positions against the trader's own max", () => {
    const m = detectMistakes([trade(1, 9, 0, 10, 10, { position_size: 2, entry: 1, stop_loss: 1 }), trade(2, 9, 0, 10, 10, { position_size: 0.5, entry: 1, stop_loss: 1 })], { maxPositionSize: 1 });
    expect(m).toEqual([{ key: "oversized", label: "Sizing positions too big", count: 1, percent: 50 }]);
  });
  it("is empty when there is nothing to count", () => {
    expect(detectMistakes([trade(1, 9, 0, 10, 10, { entry: 1, stop_loss: 1 })])).toEqual([]);
  });
});

describe("improvement plan", () => {
  it("always returns exactly three priorities, highest impact first", () => {
    const a = analyse(revengeSet(false), {}, NOW);
    expect(a.plan).toHaveLength(3);
    expect(a.plan[0].theme).toBe("revenge");
    expect(new Set(a.plan.map((p) => p.theme)).size).toBe(3);
  });
  it("merges a finding and a matching mistake into one priority", () => {
    const rows: CoachTrade[] = [];
    for (let i = 0; i < 12; i++) rows.push(trade(i + 1, 9, 0, 10, i % 2 ? 20 : -20, { plan_adherence: "no_clear_plan", entry: 1, stop_loss: 1 }));
    const a = analyse(rows, {}, NOW);
    expect(a.plan.filter((p) => p.theme === "impulsive")).toHaveLength(1);
  });
  it("still gives three useful items when nothing is wrong", () => {
    const rows = Array.from({ length: 12 }, (_, i) => trade(i + 1, 9 + (i % 3), 0, 30, 40, { entry: 1, stop_loss: 1, journal_status: i < 6 ? "complete" : "incomplete", strategy: "Liquidity sweep reversal" }));
    const plan = analyse(rows, {}, NOW).plan;
    expect(plan).toHaveLength(3);
    expect(plan.map((p) => p.theme)).toContain("journal");
    expect(plan.map((p) => p.theme)).toContain("best_setup");
  });
  it("uses the trader's own limit in the overtrading action", () => {
    const plan = buildPlan(
      [{ key: "overtrading", title: "Overtrading", severity: "high", text: "", facts: {} }],
      [],
      [],
      3,
    );
    expect(plan[0].action).toBe("Stop for the day once you have taken 3 trades, win or lose.");
  });
});

describe("analysis", () => {
  it("reports where the data came from and how much is journaled", () => {
    const rows = [...revengeSet(true).map((t, i) => ({ ...t, source: i % 2 ? "broker_sync" : "manual", journal_status: i % 3 ? "complete" : "incomplete" }))];
    const a = analyse(rows, {}, NOW);
    expect(a.coverage.total).toBe(a.window.trades.length);
    expect(a.coverage.broker + a.coverage.manual).toBe(a.coverage.total);
    expect(a.coverage.journaled).toBeGreaterThan(0);
    expect(a.findings).toHaveLength(6);
  });
  it("sorts the loudest finding first", () => {
    const sorted = sortFindings(detectBehaviours(revengeSet(false)));
    expect(sorted[0].severity).toBe("high");
    expect(sorted[sorted.length - 1].severity === "nodata" || sorted[sorted.length - 1].severity === "clear").toBe(true);
  });
});

describe("text helpers", () => {
  it("formats money and spans", () => {
    expect(usd(1234.5)).toBe("$1,235");
    expect(usd(-12.5)).toBe("-$13");
    expect(usd(-0.001)).toBe("$0");
    expect(spanText(0.4)).toBe("under a minute");
    expect(spanText(1)).toBe("1 minute");
    expect(spanText(90)).toBe("1.5 hours");
    expect(spanText(60 * 48)).toBe("2.0 days");
  });
});
