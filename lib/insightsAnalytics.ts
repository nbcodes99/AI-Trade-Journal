import { DAY_MS, collapseGroups, tradeDate, tradeOutcome, type ScoreTrade } from "./healthScore";
import { durationMs } from "./tradeDetail";

export interface AnalyticsTrade extends ScoreTrade {
  asset?: string | null;
  trade_type?: string | null;
  setup?: string | null;
  strategy?: string | null;
  emotion?: string | null;
  emotions?: string[] | null;
}

export type RangeKey = "7d" | "30d" | "90d" | "all";

export interface RangeOption {
  key: RangeKey;
  label: string;
  title: string;
  days: number | null;
}

export const RANGES: RangeOption[] = [
  { key: "7d", label: "7D", title: "7 Days", days: 7 },
  { key: "30d", label: "30D", title: "30 Days", days: 30 },
  { key: "90d", label: "90D", title: "90 Days", days: 90 },
  { key: "all", label: "All", title: "All Time", days: null },
];

export const DEFAULT_RANGE: RangeKey = "30d";

export const rangeOption = (key: RangeKey): RangeOption => RANGES.find((r) => r.key === key) || RANGES[1];

const num = (v: unknown): number => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

export const tradePnl = (t: ScoreTrade): number => num(t.pnl);

const startOfDay = (ms: number): Date => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const dayKey = (d: Date): string => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export const filterRange = <T extends ScoreTrade>(trades: T[], range: RangeKey, now: number = Date.now()): T[] => {
  const opt = rangeOption(range);
  if (opt.days === null) return trades.filter((t) => tradeDate(t) !== null);
  const from = addDays(startOfDay(now), -(opt.days - 1)).getTime();
  const to = addDays(startOfDay(now), 1).getTime();
  return trades.filter((t) => {
    const d = tradeDate(t);
    if (!d) return false;
    const at = d.getTime();
    return at >= from && at < to;
  });
};

export const formatUsd = (v: number, plus = false): string => {
  const abs = Math.abs(v);
  const digits = abs >= 100 ? 0 : 2;
  const body = abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (v < 0 && Number(body.replace(/,/g, "")) !== 0) return `-$${body}`;
  return plus && v > 0 ? `+$${body}` : `$${body}`;
};

export interface Kpis {
  count: number;
  wins: number;
  losses: number;
  winRate: number | null;
  netPnl: number;
  grossWin: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  payoff: number | null;
  expectancy: number | null;
  bestTrade: number | null;
  worstTrade: number | null;
  longestWin: number;
  longestLoss: number;
  current: { type: "win" | "loss" | null; length: number };
  avgHoldMs: number | null;
  activeDays: number;
}

const chronological = <T extends ScoreTrade>(trades: T[]): T[] =>
  [...trades].sort((a, b) => (tradeDate(a)?.getTime() || 0) - (tradeDate(b)?.getTime() || 0));

export const computeKpis = (input: ScoreTrade[]): Kpis => {
  const trades = chronological(collapseGroups(input));
  const count = trades.length;
  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let net = 0;
  let best: number | null = null;
  let worst: number | null = null;
  let longestWin = 0;
  let longestLoss = 0;
  let runType: "win" | "loss" | null = null;
  let run = 0;
  const hold: number[] = [];
  const days = new Set<string>();

  trades.forEach((t) => {
    const pnl = tradePnl(t);
    const outcome = tradeOutcome(t);
    net += pnl;
    best = best === null ? pnl : Math.max(best, pnl);
    worst = worst === null ? pnl : Math.min(worst, pnl);
    if (outcome === "win") {
      wins += 1;
      grossWin += Math.max(pnl, 0);
    } else if (outcome === "loss") {
      losses += 1;
      grossLoss += Math.abs(Math.min(pnl, 0));
    }
    if (outcome === "win" || outcome === "loss") {
      run = runType === outcome ? run + 1 : 1;
      runType = outcome;
      if (outcome === "win") longestWin = Math.max(longestWin, run);
      else longestLoss = Math.max(longestLoss, run);
    } else {
      runType = null;
      run = 0;
    }
    const held = durationMs(t.opened_at, t.closed_at);
    if (held !== null) hold.push(held);
    const d = tradeDate(t);
    if (d) days.add(dayKey(d));
  });

  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
  const avgWin = wins ? grossWin / wins : null;
  const avgLoss = losses ? grossLoss / losses : null;

  return {
    count,
    wins,
    losses,
    winRate: count ? (wins / count) * 100 : null,
    netPnl: net,
    grossWin,
    grossLoss,
    profitFactor,
    avgWin,
    avgLoss,
    payoff: avgWin !== null && avgLoss !== null && avgLoss > 0 ? avgWin / avgLoss : null,
    expectancy: count ? net / count : null,
    bestTrade: best,
    worstTrade: worst,
    longestWin,
    longestLoss,
    current: { type: runType, length: run },
    avgHoldMs: hold.length ? hold.reduce((a, b) => a + b, 0) / hold.length : null,
    activeDays: days.size,
  };
};

export interface EquityPoint {
  at: number;
  value: number;
}

export interface EquitySeries {
  points: EquityPoint[];
  net: number;
  drawdown: { amount: number; index: number } | null;
  empty: boolean;
}

export const equitySeries = (input: ScoreTrade[], range: RangeKey, now: number = Date.now()): EquitySeries => {
  const trades = filterRange(collapseGroups(input), range, now);
  if (trades.length < 2) return { points: [], net: trades.length ? tradePnl(trades[0]) : 0, drawdown: null, empty: true };

  const opt = rangeOption(range);
  const today = startOfDay(now);
  const firstTrade = startOfDay(Math.min(...trades.map((t) => tradeDate(t)!.getTime())));
  const start = opt.days === null ? firstTrade : addDays(today, -(opt.days - 1));

  const perDay = new Map<string, number>();
  trades.forEach((t) => {
    const k = dayKey(tradeDate(t)!);
    perDay.set(k, (perDay.get(k) || 0) + tradePnl(t));
  });

  const totalDays = Math.max(1, Math.round((today.getTime() - start.getTime()) / DAY_MS) + 1);
  const points: EquityPoint[] = [];
  let cum = 0;
  let peak = 0;
  let worstDd = 0;
  let worstIdx = -1;
  for (let i = 0; i < totalDays; i++) {
    const d = addDays(start, i);
    cum += perDay.get(dayKey(d)) || 0;
    points.push({ at: d.getTime(), value: Math.round(cum * 100) / 100 });
    peak = Math.max(peak, cum);
    const dd = cum - peak;
    if (dd < worstDd) {
      worstDd = dd;
      worstIdx = i;
    }
  }

  return {
    points,
    net: Math.round(cum * 100) / 100,
    drawdown: worstIdx >= 0 ? { amount: Math.round(worstDd * 100) / 100, index: worstIdx } : null,
    empty: false,
  };
};

export interface XY {
  x: number;
  y: number;
}

export const monotonePath = (pts: XY[]): string => {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0].x},${pts[0].y}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1].x - pts[i].x);
    slope.push(dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i]);
  }
  const tangent: number[] = new Array(n).fill(0);
  tangent[0] = slope[0];
  tangent[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    tangent[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i] / slope[i];
    const b = tangent[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      tangent[i] = k * a * slope[i];
      tangent[i + 1] = k * b * slope[i];
    }
  }
  let d = `M${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${(pts[i].x + h).toFixed(2)},${(pts[i].y + tangent[i] * h).toFixed(2)} ${(pts[i + 1].x - h).toFixed(2)},${(pts[i + 1].y - tangent[i + 1] * h).toFixed(2)} ${pts[i + 1].x.toFixed(2)},${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
};

export interface GroupRow {
  key: string;
  name: string;
  count: number;
  wins: number;
  pnl: number;
  winRate: number;
}

export const groupStats = (
  input: AnalyticsTrade[],
  keyOf: (t: AnalyticsTrade) => { key: string; name: string } | null,
): GroupRow[] => {
  const map = new Map<string, GroupRow>();
  collapseGroups(input).forEach((raw) => {
    const t = raw as AnalyticsTrade;
    const k = keyOf(t);
    if (!k || !k.key) return;
    const row = map.get(k.key) || { key: k.key, name: k.name, count: 0, wins: 0, pnl: 0, winRate: 0 };
    row.count += 1;
    row.name = k.name;
    if (tradeOutcome(t) === "win") row.wins += 1;
    row.pnl += tradePnl(t);
    map.set(k.key, row);
  });
  return [...map.values()]
    .map((r) => ({ ...r, pnl: Math.round(r.pnl * 100) / 100, winRate: r.count ? (r.wins / r.count) * 100 : 0 }))
    .sort((a, b) => b.pnl - a.pnl || b.count - a.count);
};

const clean = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export const bySetup = (trades: AnalyticsTrade[]): GroupRow[] =>
  groupStats(trades, (t) => {
    const text = clean(t.setup) || clean(t.strategy);
    return text ? { key: text.toLowerCase(), name: text } : null;
  });

export const byEmotion = (trades: AnalyticsTrade[]): GroupRow[] =>
  groupStats(trades, (t) => {
    const first = clean(t.emotion) || clean(t.emotions?.[0]);
    return first ? { key: first.toLowerCase(), name: capitalize(first.toLowerCase()) } : null;
  });

export const byAsset = (trades: AnalyticsTrade[]): GroupRow[] =>
  groupStats(trades, (t) => {
    const a = clean(t.asset).toUpperCase();
    return a ? { key: a, name: a } : null;
  });

export const byDirection = (trades: AnalyticsTrade[]): GroupRow[] => {
  const rows = groupStats(trades, (t) => {
    const d = clean(t.trade_type).toLowerCase();
    return d === "long" ? { key: "long", name: "Buy" } : d === "short" ? { key: "short", name: "Sell" } : null;
  });
  return ["long", "short"].map((k) => rows.find((r) => r.key === k) || { key: k, name: k === "long" ? "Buy" : "Sell", count: 0, wins: 0, pnl: 0, winRate: 0 });
};

export const SESSIONS = [
  { key: "asia", name: "Asia", hours: "00:00 – 07:00", from: 0, to: 7 },
  { key: "london", name: "London", hours: "07:00 – 12:00", from: 7, to: 12 },
  { key: "newyork", name: "New York", hours: "12:00 – 21:00", from: 12, to: 21 },
  { key: "late", name: "Late night", hours: "21:00 – 00:00", from: 21, to: 24 },
] as const;

export interface SessionRow extends GroupRow {
  hours: string;
}

export const bySession = (input: AnalyticsTrade[]): SessionRow[] => {
  const rows: SessionRow[] = SESSIONS.map((s) => ({ key: s.key, name: s.name, hours: s.hours, count: 0, wins: 0, pnl: 0, winRate: 0 }));
  collapseGroups(input).forEach((raw) => {
    const t = raw as AnalyticsTrade;
    const stamp = [t.opened_at, t.closed_at].find((v) => typeof v === "string" && v.includes("T"));
    if (!stamp) return;
    const at = new Date(stamp);
    if (Number.isNaN(at.getTime())) return;
    const hour = at.getUTCHours();
    const idx = SESSIONS.findIndex((s) => hour >= s.from && hour < s.to);
    if (idx < 0) return;
    rows[idx].count += 1;
    if (tradeOutcome(t) === "win") rows[idx].wins += 1;
    rows[idx].pnl += tradePnl(t);
  });
  return rows.map((r) => ({ ...r, pnl: Math.round(r.pnl * 100) / 100, winRate: r.count ? (r.wins / r.count) * 100 : 0 }));
};

export const PLAN_LABELS: Record<string, string> = {
  followed_completely: "Followed completely",
  mostly_followed: "Mostly followed",
  deviated_slightly: "Deviated slightly",
  deviated_significantly: "Deviated a lot",
  no_clear_plan: "No clear plan",
};

const FOLLOWED = new Set(["followed_completely", "mostly_followed"]);

export interface Discipline {
  planned: number;
  followed: { count: number; pnl: number };
  broken: { count: number; pnl: number };
  breakdown: { key: string; label: string; count: number }[];
  journalDone: number;
  journalTotal: number;
  journalRate: number | null;
  avgExecution: number | null;
}

export const computeDiscipline = (input: ScoreTrade[]): Discipline => {
  const trades = collapseGroups(input);
  const followed = { count: 0, pnl: 0 };
  const broken = { count: 0, pnl: 0 };
  const counts = new Map<string, number>();
  let planned = 0;
  let journalDone = 0;
  let journalTotal = 0;
  const exec: number[] = [];

  trades.forEach((t) => {
    const plan = t.plan_adherence;
    if (plan && plan in PLAN_LABELS) {
      planned += 1;
      counts.set(plan, (counts.get(plan) || 0) + 1);
      const bucket = FOLLOWED.has(plan) ? followed : broken;
      bucket.count += 1;
      bucket.pnl += tradePnl(t);
    }
    if (t.journal_status) {
      journalTotal += 1;
      if (t.journal_status === "complete") journalDone += 1;
    }
    if (t.execution_rating && t.execution_rating > 0) exec.push(num(t.execution_rating));
  });

  return {
    planned,
    followed: { count: followed.count, pnl: Math.round(followed.pnl * 100) / 100 },
    broken: { count: broken.count, pnl: Math.round(broken.pnl * 100) / 100 },
    breakdown: Object.keys(PLAN_LABELS).map((key) => ({ key, label: PLAN_LABELS[key], count: counts.get(key) || 0 })),
    journalDone,
    journalTotal,
    journalRate: journalTotal ? (journalDone / journalTotal) * 100 : null,
    avgExecution: exec.length ? exec.reduce((a, b) => a + b, 0) / exec.length : null,
  };
};

export const formatRatio = (v: number | null, digits = 2): string => {
  if (v === null) return "—";
  if (!Number.isFinite(v)) return "∞";
  return v.toFixed(digits);
};
