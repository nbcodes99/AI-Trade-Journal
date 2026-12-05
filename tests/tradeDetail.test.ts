import { describe, it, expect } from "vitest";
import {
  confidenceOf,
  decimalsOf,
  directionOf,
  durationMs,
  emotionList,
  executionOf,
  exitKind,
  formatDuration,
  formatMoneySigned,
  formatPrice,
  formatR,
  ladderMarkers,
  parseTags,
  plannedRR,
  priceMove,
  realizedR,
  riskDistance,
  spreadPositions,
  strategyText,
  summarizeGroup,
  toNum,
  type TradeRow,
} from "./src/lib/tradeDetail";
import { stepPatch, type JournalAnswers } from "./src/lib/journal";

const long: TradeRow = { id: "a", trade_type: "long", entry: 1.1, exit: 1.12, stop_loss: 1.09, take_profit: 1.13 };
const short: TradeRow = { id: "b", trade_type: "short", entry: 100, exit: 98, stop_loss: 101, take_profit: 96 };

describe("numbers and formatting", () => {
  it("parses loosely typed numbers", () => {
    expect(toNum("12.5")).toBe(12.5);
    expect(toNum(null)).toBeNull();
    expect(toNum("")).toBeNull();
    expect(toNum("abc")).toBeNull();
    expect(toNum(0)).toBe(0);
  });
  it("detects direction from trade_type", () => {
    expect(directionOf({ trade_type: "Long" })).toBe(1);
    expect(directionOf({ trade_type: "sell" })).toBe(-1);
    expect(directionOf({ trade_type: null })).toBe(0);
  });
  it("keeps price decimals without padding", () => {
    expect(decimalsOf(1.10234, 1.1)).toBe(5);
    expect(formatPrice(2650.5)).toBe("2650.5");
    expect(formatPrice(100)).toBe("100");
    expect(formatPrice(null)).toBe("—");
  });
  it("formats signed money like the dashboard", () => {
    expect(formatMoneySigned(1234.5)).toBe("+$1,234.50");
    expect(formatMoneySigned(-12)).toBe("-$12.00");
    expect(formatMoneySigned(0)).toBe("$0.00");
    expect(formatMoneySigned(5, false)).toBe("$5.00");
    expect(formatMoneySigned(null)).toBe("—");
  });
  it("formats durations", () => {
    expect(formatDuration(durationMs("2026-01-01T10:00:00Z", "2026-01-01T10:00:20Z"))).toBe("Under 1m");
    expect(formatDuration(durationMs("2026-01-01T10:00:00Z", "2026-01-01T10:45:00Z"))).toBe("45m");
    expect(formatDuration(durationMs("2026-01-01T10:00:00Z", "2026-01-01T12:00:00Z"))).toBe("2h");
    expect(formatDuration(durationMs("2026-01-01T10:00:00Z", "2026-01-01T12:05:00Z"))).toBe("2h 5m");
    expect(formatDuration(durationMs("2026-01-01T10:00:00Z", "2026-01-03T14:00:00Z"))).toBe("2d 4h");
    expect(durationMs("2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z")).toBeNull();
    expect(durationMs(null, "2026-01-01T00:00:00Z")).toBeNull();
    expect(formatDuration(null)).toBeNull();
  });
});

describe("trade maths", () => {
  it("measures the price move in the trade direction", () => {
    expect(priceMove(long)).toBeCloseTo(0.02, 10);
    expect(priceMove(short)).toBe(2);
    expect(priceMove({ ...short, exit: 103 })).toBe(-3);
    expect(priceMove({ id: "x", entry: 1, exit: 2 })).toBeNull();
  });
  it("computes planned and realized R", () => {
    expect(riskDistance(long)).toBeCloseTo(0.01, 10);
    expect(plannedRR(long)).toBeCloseTo(3, 6);
    expect(realizedR(long)).toBeCloseTo(2, 6);
    expect(plannedRR(short)).toBe(4);
    expect(realizedR(short)).toBe(2);
    expect(realizedR({ ...short, exit: 101 })).toBe(-1);
  });
  it("returns null when the stop loss is missing or zero", () => {
    expect(realizedR({ ...long, stop_loss: null })).toBeNull();
    expect(realizedR({ ...long, stop_loss: 0 })).toBeNull();
    expect(plannedRR({ ...long, take_profit: null })).toBeNull();
    expect(plannedRR({ ...long, take_profit: "0" })).toBeNull();
    expect(plannedRR({ ...long, stop_loss: 1.1 })).toBeNull();
  });
  it("classifies how the trade closed", () => {
    expect(exitKind({ ...long, exit: 1.13 })).toBe("take_profit");
    expect(exitKind({ ...long, exit: 1.135 })).toBe("take_profit");
    expect(exitKind({ ...long, exit: 1.09 })).toBe("stop_loss");
    expect(exitKind({ ...long, exit: 1.08 })).toBe("stop_loss");
    expect(exitKind(long)).toBe("manual");
    expect(exitKind({ ...short, exit: 96 })).toBe("take_profit");
    expect(exitKind({ ...short, exit: 101 })).toBe("stop_loss");
    expect(exitKind(short)).toBe("manual");
    expect(exitKind({ ...long, stop_loss: null, take_profit: null })).toBeNull();
    expect(exitKind({ ...long, stop_loss: null, exit: 1.12 })).toBe("manual");
  });
  it("formats R", () => {
    expect(formatR(2)).toBe("+2.00R");
    expect(formatR(-0.5)).toBe("-0.50R");
    expect(formatR(null)).toBeNull();
  });
});

describe("journal fields", () => {
  it("parses confluence tags from arrays, json and csv", () => {
    expect(parseTags(["a", "", "b"])).toEqual(["a", "b"]);
    expect(parseTags('["x","y"]')).toEqual(["x", "y"]);
    expect(parseTags("x, y")).toEqual(["x", "y"]);
    expect(parseTags(null)).toEqual([]);
    expect(parseTags("")).toEqual([]);
  });
  it("lists emotions with a fallback to the single emotion", () => {
    expect(emotionList({ id: "1", emotions: ["Calm", "Focused"], emotion: "calm" })).toEqual(["Calm", "Focused"]);
    expect(emotionList({ id: "1", emotions: [], emotion: "fear" })).toEqual(["fear"]);
    expect(emotionList({ id: "1" })).toEqual([]);
  });
  it("reads the journal columns the carousel writes, with legacy fallbacks", () => {
    expect(confidenceOf({ id: "1", confidence_level: 7 })).toBe(7);
    expect(confidenceOf({ id: "1", confidence: "4" })).toBe(4);
    expect(confidenceOf({ id: "1" })).toBeNull();
    expect(executionOf({ id: "1", execution_rating: 8 })).toEqual({ value: 8, max: 10 });
    expect(executionOf({ id: "1", rating: 4 })).toEqual({ value: 4, max: 5 });
    expect(executionOf({ id: "1" })).toBeNull();
  });
  it("shows the strategy from either column", () => {
    expect(strategyText({ id: "1", strategy: " OB retest ", setup: null })).toBe("OB retest");
    expect(strategyText({ id: "1", strategy: null, setup: "Breakout" })).toBe("Breakout");
    expect(strategyText({ id: "1", strategy: "  ", setup: "" })).toBeNull();
  });
});

describe("price ladder", () => {
  it("spreads crowded labels apart and keeps order", () => {
    const out = spreadPositions([50, 51, 52], 11);
    expect(out[1] - out[0]).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(out[2] - out[1]).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(out.every((v) => v >= 4 && v <= 96)).toBe(true);
  });
  it("pulls a stack back inside the top edge", () => {
    const out = spreadPositions([95, 95, 95, 95], 11);
    expect(Math.max(...out)).toBeLessThanOrEqual(96 + 1e-9);
    const sorted = [...out].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(11 - 1e-9);
  });
  it("places markers by price with take profit above entry for a long", () => {
    const m = ladderMarkers(long);
    const by = Object.fromEntries(m.map((x) => [x.key, x]));
    expect(m).toHaveLength(4);
    expect(by.tp.pct).toBeGreaterThan(by.exit.pct);
    expect(by.exit.pct).toBeGreaterThan(by.entry.pct);
    expect(by.entry.pct).toBeGreaterThan(by.sl.pct);
    m.forEach((x) => {
      expect(x.pct).toBeGreaterThanOrEqual(8);
      expect(x.pct).toBeLessThanOrEqual(92);
    });
  });
  it("flips for a short", () => {
    const by = Object.fromEntries(ladderMarkers(short).map((x) => [x.key, x]));
    expect(by.sl.pct).toBeGreaterThan(by.entry.pct);
    expect(by.entry.pct).toBeGreaterThan(by.exit.pct);
    expect(by.exit.pct).toBeGreaterThan(by.tp.pct);
  });
  it("skips unset levels and refuses degenerate ladders", () => {
    expect(ladderMarkers({ ...long, stop_loss: null, take_profit: null }).map((m) => m.key).sort()).toEqual(["entry", "exit"]);
    expect(ladderMarkers({ id: "1", entry: 5 })).toEqual([]);
    expect(ladderMarkers({ id: "1", entry: 5, exit: 5 })).toEqual([]);
  });
  it("keeps label gaps even when levels nearly coincide", () => {
    const m = ladderMarkers({ id: "1", trade_type: "long", entry: 1.1, exit: 1.1001, stop_loss: 1.09, take_profit: 1.2 });
    const ys = m.map((x) => x.labelPct).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(11 - 1e-9);
  });
});

describe("grouped trades", () => {
  it("sums volume, pnl and commission across positions", () => {
    const s = summarizeGroup([
      { id: "1", position_size: "0.10", pnl: "10.5", commission: 1 },
      { id: "2", position_size: 0.2, pnl: -3, commission: "2" },
      { id: "3", position_size: null, pnl: null, commission: null },
    ]);
    expect(s.positions).toBe(3);
    expect(s.volume).toBeCloseTo(0.3, 10);
    expect(s.pnl).toBeCloseTo(7.5, 10);
    expect(s.commission).toBe(3);
  });
});

describe("journal step 0 writes setup too", () => {
  const answers = (strategy: string) =>
    ({ strategy, emotions: [], confidence: 0, planAdherence: "", executionRating: 0, notes: "", screenshotUrl: null }) as unknown as JournalAnswers;
  it("copies the carousel strategy into setup so the trades table shows it", () => {
    expect(stepPatch(0, answers("  H4 order block  "))).toEqual({ strategy: "H4 order block", setup: "H4 order block" });
  });
  it("stores null for both when empty", () => {
    expect(stepPatch(0, answers("   "))).toEqual({ strategy: null, setup: null });
  });
});
