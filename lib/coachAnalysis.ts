import { DAY_MS, collapseGroups, tradeDate, tradeOutcome, type ScoreTrade } from "./healthScore";

export interface CoachTrade extends ScoreTrade {
  asset?: string | null;
  trade_type?: string | null;
  entry?: number | string | null;
  exit?: number | string | null;
  stop_loss?: number | string | null;
  take_profit?: number | string | null;
  position_size?: number | string | null;
  setup?: string | null;
  strategy?: string | null;
  emotion?: string | null;
  emotions?: string[] | null;
  mistakes?: string[] | null;
  notes?: string | null;
  source?: string | null;
}

export interface CoachRules {
  maxTradesPerDay?: number | null;
  maxPositionSize?: number | null;
}

export type BehaviourKey = "revenge" | "overtrading" | "early_exits" | "impulsive" | "emotional" | "inconsistency";
export type Severity = "high" | "medium" | "low" | "clear" | "nodata";
export type FactValue = number | string | null;

export interface Finding {
  key: BehaviourKey;
  title: string;
  severity: Severity;
  text: string;
  facts: Record<string, FactValue>;
}

export interface MistakeRow {
  key: string;
  label: string;
  count: number;
  percent: number;
}

export interface PlanItem {
  theme: string;
  title: string;
  action: string;
  goal: string;
}

export interface AnalysisWindow {
  label: string;
  days: number | null;
  trades: CoachTrade[];
}

export interface Coverage {
  total: number;
  broker: number;
  manual: number;
  journaled: number;
}

export interface Analysis {
  window: AnalysisWindow;
  findings: Finding[];
  mistakes: MistakeRow[];
  plan: PlanItem[];
  coverage: Coverage;
  limit: number;
}

export const MIN_WINDOW_TRADES = 10;
export const DEFAULT_TRADE_LIMIT = 5;
export const EARLY_EXIT_CAPTURE = 0.6;
export const QUICK_REENTRY_MIN = 15;

export const BEHAVIOUR_ORDER: BehaviourKey[] = ["revenge", "overtrading", "early_exits", "impulsive", "emotional", "inconsistency"];

export const BEHAVIOUR_TITLES: Record<BehaviourKey, string> = {
  revenge: "Revenge trading",
  overtrading: "Overtrading",
  early_exits: "Early exits",
  impulsive: "Impulsive entries",
  emotional: "Emotional trading",
  inconsistency: "Switching strategies",
};

export const MISTAKE_OPTIONS = [
  { key: "entered_early", label: "Entered before confirmation" },
  { key: "moved_stop", label: "Moved my stop loss" },
  { key: "outside_plan", label: "Took a trade outside my plan" },
  { key: "closed_early", label: "Closed a winner too early" },
  { key: "held_loser", label: "Held a loser too long" },
  { key: "oversized", label: "Position was too big" },
  { key: "chased", label: "Chased the market" },
  { key: "no_stop", label: "Traded without a stop loss" },
] as const;

export const MISTAKE_LABELS: Record<string, string> = {
  entered_early: "Entering before confirmation",
  moved_stop: "Moving your stop loss",
  outside_plan: "Taking trades outside your plan",
  closed_early: "Closing winners too early",
  held_loser: "Holding losers too long",
  oversized: "Sizing positions too big",
  chased: "Chasing the market",
  no_stop: "Trading without a stop loss",
};

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

const pnlOf = (t: CoachTrade): number => num(t.pnl) ?? 0;

const stampMs = (v: string | null | undefined): number => (typeof v === "string" && v.includes("T") ? Date.parse(v) : NaN);

const openMs = (t: CoachTrade) => stampMs(t.opened_at);
const closeMs = (t: CoachTrade) => stampMs(t.closed_at);

const dayKey = (t: CoachTrade): string => {
  const d = tradeDate(t);
  return d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : "";
};

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const clean = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();

export const usd = (v: number): string => {
  const body = Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return v < 0 && body !== "0" ? `-$${body}` : `$${body}`;
};

export const spanText = (minutes: number): string => {
  if (minutes < 1) return "under a minute";
  if (minutes < 60) {
    const m = Math.round(minutes);
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  const h = minutes / 60;
  return h < 24 ? `${h.toFixed(1)} hours` : `${(h / 24).toFixed(1)} days`;
};

const primaryEmotion = (t: CoachTrade): string => clean(t.emotion || t.emotions?.[0]).toLowerCase();

const isLoss = (t: CoachTrade) => tradeOutcome(t) === "loss";
const isWin = (t: CoachTrade) => tradeOutcome(t) === "win";

const DEVIATED = new Set(["deviated_slightly", "deviated_significantly", "no_clear_plan"]);
const KNOWN_PLAN = new Set(["followed_completely", "mostly_followed", ...DEVIATED]);
const HEATED = new Set(["frustrated", "impatient", "fomo", "greedy"]);
const NERVOUS = new Set(["fearful", "anxious", "unsure"]);

export const pickWindow = (input: CoachTrade[], now: number = Date.now()): AnalysisWindow => {
  const all = collapseGroups(input).filter((t) => tradeDate(t) !== null) as CoachTrade[];
  const steps: [number, string][] = [
    [30, "Last 30 days"],
    [90, "Last 90 days"],
    [365, "Last year"],
  ];
  for (const [days, label] of steps) {
    const from = now - days * DAY_MS;
    const subset = all.filter((t) => tradeDate(t)!.getTime() >= from);
    if (subset.length >= MIN_WINDOW_TRADES) return { label, days, trades: subset };
  }
  return { label: "All time", days: null, trades: all };
};

const nodata = (key: BehaviourKey, text: string): Finding => ({ key, title: BEHAVIOUR_TITLES[key], severity: "nodata", text, facts: {} });

const rank = (key: BehaviourKey, severity: Severity, text: string, facts: Record<string, FactValue>): Finding => ({
  key,
  title: BEHAVIOUR_TITLES[key],
  severity,
  text,
  facts,
});

const lossRate = (ts: CoachTrade[]) => pct(ts.filter(isLoss).length, ts.length);

const detectRevenge = (ts: CoachTrade[]): Finding => {
  const after: CoachTrade[] = [];
  const base: CoachTrade[] = [];
  const gaps: number[] = [];
  ts.forEach((t, i) => {
    const prev = ts[i - 1];
    if (prev && dayKey(prev) === dayKey(t) && isLoss(prev)) {
      after.push(t);
      const gap = (openMs(t) - closeMs(prev)) / 60000;
      if (Number.isFinite(gap) && gap >= 0) gaps.push(gap);
    } else {
      base.push(t);
    }
  });
  if (after.length < 4 || base.length < 4) return nodata("revenge", "Not enough trades taken after a loss yet to check this.");

  const a = lossRate(after);
  const b = lossRate(base);
  const diff = a - b;
  const medianGap = gaps.length >= 3 ? median(gaps) : null;
  const quick = gaps.filter((g) => g <= QUICK_REENTRY_MIN).length;
  const knownEmotion = after.filter((t) => primaryEmotion(t));
  const heated = knownEmotion.filter((t) => HEATED.has(primaryEmotion(t))).length;
  const heatedShare = knownEmotion.length >= 3 ? pct(heated, knownEmotion.length) : null;

  const severity: Severity =
    diff >= 20 ? "high" : diff >= 10 || (after.length >= 5 && a > b && gaps.length >= 3 && quick / gaps.length >= 0.5) ? "medium" : "clear";

  const facts = {
    lossRateAfterLoss: a,
    lossRateOtherwise: b,
    tradesAfterLoss: after.length,
    medianGapMinutes: medianGap === null ? null : Math.round(medianGap),
    heatedEmotionShare: heatedShare,
  };

  if (severity === "clear") {
    return rank("revenge", "clear", `Your trades after a loss hold up (${a}% lose against ${b}% otherwise). No sign of revenge trading.`, facts);
  }
  let text = `After a loss, your next trade loses ${a}% of the time against ${b}% otherwise.`;
  if (medianGap !== null) text += ` You re-enter a median ${spanText(medianGap)} later.`;
  if (heatedShare !== null && heatedShare >= 30) text += ` You journaled ${heatedShare}% of them as frustrated, impatient, greedy or FOMO.`;
  return rank("revenge", severity, text, facts);
};

const detectOvertrading = (ts: CoachTrade[], limit: number): Finding => {
  const byDay = new Map<string, CoachTrade[]>();
  ts.forEach((t) => {
    const k = dayKey(t);
    if (k) byDay.set(k, [...(byDay.get(k) || []), t]);
  });
  const days = [...byDay.values()];
  if (days.length < 5) return nodata("overtrading", "Not enough trading days yet to check this.");

  const heavy = days.filter((d) => d.length > limit);
  const normal = days.filter((d) => d.length <= limit);
  const avg = (ds: CoachTrade[][]) => (ds.length ? ds.reduce((a, d) => a + d.reduce((x, t) => x + pnlOf(t), 0), 0) / ds.length : null);
  const avgHeavy = avg(heavy);
  const avgNormal = avg(normal);
  const share = heavy.length / days.length;
  const severity: Severity = heavy.length === 0 ? "clear" : share >= 0.2 ? "high" : share >= 0.08 || heavy.length >= 2 ? "medium" : "low";

  const facts = {
    dailyLimit: limit,
    heavyDays: heavy.length,
    tradingDays: days.length,
    avgPnlHeavyDays: avgHeavy === null ? null : Math.round(avgHeavy),
    avgPnlOtherDays: avgNormal === null ? null : Math.round(avgNormal),
  };

  if (severity === "clear") {
    return rank("overtrading", "clear", `You stayed within your ${limit}-trade limit on all ${days.length} trading days.`, facts);
  }
  let text = `You went over your ${limit}-trade limit on ${heavy.length} of ${days.length} trading days.`;
  if (avgHeavy !== null && avgNormal !== null) text += ` Those days averaged ${usd(avgHeavy)} against ${usd(avgNormal)} on the rest.`;
  return rank("overtrading", severity, text, facts);
};

export const captureRatio = (t: CoachTrade): number | null => {
  const e = num(t.entry);
  const x = num(t.exit);
  const tp = num(t.take_profit);
  if (e === null || x === null || tp === null || tp <= 0) return null;
  const target = tp - e;
  if (target === 0) return null;
  const dir = target > 0 ? 1 : -1;
  return ((x - e) * dir) / Math.abs(target);
};

const isEarlyWinner = (t: CoachTrade) => {
  if (!isWin(t)) return false;
  const c = captureRatio(t);
  return c !== null && c < EARLY_EXIT_CAPTURE;
};

const holdMinutes = (t: CoachTrade): number | null => {
  const o = openMs(t);
  const c = closeMs(t);
  return Number.isFinite(o) && Number.isFinite(c) && c >= o ? (c - o) / 60000 : null;
};

const detectEarlyExits = (ts: CoachTrade[]): Finding => {
  const winnersWithTarget = ts.filter((t) => isWin(t) && captureRatio(t) !== null);
  if (winnersWithTarget.length >= 4) {
    const early = winnersWithTarget.filter(isEarlyWinner);
    const share = pct(early.length, winnersWithTarget.length);
    const known = early.filter((t) => primaryEmotion(t));
    const nervous = known.filter((t) => NERVOUS.has(primaryEmotion(t))).length;
    const nervousShare = known.length >= 3 ? pct(nervous, known.length) : null;
    const severity: Severity = share >= 50 ? "high" : share >= 30 ? "medium" : share >= 15 ? "low" : "clear";
    const facts = { earlyWinners: early.length, winnersWithTarget: winnersWithTarget.length, earlySharePercent: share, nervousEmotionShare: nervousShare };
    if (severity === "clear") {
      return rank("early_exits", "clear", `Your winners usually reach their target. Only ${early.length} of ${winnersWithTarget.length} closed early.`, facts);
    }
    let text = `${early.length} of your ${winnersWithTarget.length} winning trades with a take profit closed before reaching ${Math.round(EARLY_EXIT_CAPTURE * 100)}% of it.`;
    if (nervousShare !== null && nervousShare >= 30) text += ` You journaled ${nervousShare}% of those as fearful, anxious or unsure.`;
    return rank("early_exits", severity, text, facts);
  }

  const w = ts.filter(isWin).map(holdMinutes).filter((v): v is number => v !== null);
  const l = ts.filter(isLoss).map(holdMinutes).filter((v): v is number => v !== null);
  if (w.length >= 4 && l.length >= 4) {
    const avgW = w.reduce((a, b) => a + b, 0) / w.length;
    const avgL = l.reduce((a, b) => a + b, 0) / l.length;
    const facts = { avgWinnerHoldMinutes: Math.round(avgW), avgLoserHoldMinutes: Math.round(avgL) };
    if (avgL > 0 && avgW / avgL < 0.5) {
      return rank("early_exits", "medium", `You hold winners for ${spanText(avgW)} but losers for ${spanText(avgL)}. Winners are being cut short.`, facts);
    }
    return rank("early_exits", "clear", "You hold winners about as long as losers, so you are not cutting them short.", facts);
  }
  return nodata("early_exits", "Not enough winning trades with a take profit yet to check this.");
};

const detectImpulsive = (ts: CoachTrade[]): Finding => {
  const rated = ts.filter((t) => t.plan_adherence && KNOWN_PLAN.has(t.plan_adherence));
  if (rated.length < 5) return nodata("impulsive", "Not enough journaled trades yet to check this.");
  const broke = rated.filter((t) => DEVIATED.has(t.plan_adherence as string));
  const kept = rated.filter((t) => !DEVIATED.has(t.plan_adherence as string));
  const share = pct(broke.length, rated.length);
  const net = (xs: CoachTrade[]) => xs.reduce((a, t) => a + pnlOf(t), 0);
  const severity: Severity = share >= 35 ? "high" : share >= 20 ? "medium" : share >= 10 ? "low" : "clear";
  const facts = { journaledTrades: rated.length, brokePlan: broke.length, brokePlanPercent: share, netWhenBroke: Math.round(net(broke)), netWhenKept: Math.round(net(kept)) };
  if (severity === "clear") {
    return rank("impulsive", "clear", `You kept to your plan on ${rated.length - broke.length} of ${rated.length} journaled trades.`, facts);
  }
  const text =
    kept.length > 0
      ? `${broke.length} of your ${rated.length} journaled trades broke your plan. They made ${usd(net(broke))} in total against ${usd(net(kept))} for the trades that followed it.`
      : `${broke.length} of your ${rated.length} journaled trades broke your plan and made ${usd(net(broke))} in total.`;
  return rank("impulsive", severity, text, facts);
};

const detectEmotional = (ts: CoachTrade[]): Finding => {
  const groups = new Map<string, CoachTrade[]>();
  ts.forEach((t) => {
    const e = primaryEmotion(t);
    if (e) groups.set(e, [...(groups.get(e) || []), t]);
  });
  const rows = [...groups.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([name, list]) => ({ name, count: list.length, pnl: list.reduce((a, t) => a + pnlOf(t), 0), loss: lossRate(list) }))
    .sort((a, b) => a.pnl - b.pnl);
  if (rows.length < 2) return nodata("emotional", "Not enough journaled emotions yet to check this.");

  const worst = rows[0];
  const best = rows[rows.length - 1];
  const cap = (s: string) => (s === "fomo" ? "FOMO" : s.charAt(0).toUpperCase() + s.slice(1));
  const severity: Severity = worst.pnl < 0 && worst.loss >= 60 ? "high" : worst.pnl < 0 ? "medium" : "clear";
  const facts = {
    worstEmotion: cap(worst.name),
    worstEmotionNet: Math.round(worst.pnl),
    worstEmotionTrades: worst.count,
    worstEmotionLossPercent: worst.loss,
    bestEmotion: cap(best.name),
    bestEmotionNet: Math.round(best.pnl),
  };
  if (severity === "clear") {
    return rank("emotional", "clear", `No emotion is costing you money right now. ${cap(best.name)} is your strongest state at ${usd(best.pnl)}.`, facts);
  }
  return rank(
    "emotional",
    severity,
    `Trades taken while ${worst.name === "fomo" ? "FOMO" : worst.name} lose ${worst.loss}% of the time and made ${usd(worst.pnl)} across ${worst.count} trades. ${cap(best.name)} trades are your best at ${usd(best.pnl)}.`,
    facts,
  );
};

const STOP_WORDS = new Set(["the", "and", "for", "with", "this", "that", "from", "was", "are", "but", "not", "you", "have", "had", "into", "then", "when", "after", "before", "trade", "trading", "entry", "entered", "enter", "using", "used", "based"]);

const tokens = (s: string): Set<string> => new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP_WORDS.has(w)));

const similar = (a: Set<string>, b: Set<string>): boolean => {
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  a.forEach((w) => b.has(w) && (shared += 1));
  if (shared === 0) return false;
  const union = a.size + b.size - shared;
  return shared / union >= 0.4 || shared === Math.min(a.size, b.size);
};

export interface SetupCluster {
  name: string;
  words: Set<string>;
  count: number;
  pnl: number;
}

export const clusterSetups = (ts: CoachTrade[]): SetupCluster[] => {
  const clusters: SetupCluster[] = [];
  ts.forEach((t) => {
    const label = clean(t.setup) || clean(t.strategy);
    if (!label) return;
    const words = tokens(label);
    if (words.size === 0) return;
    const hit = clusters.find((c) => similar(c.words, words));
    if (hit) {
      hit.count += 1;
      hit.pnl += pnlOf(t);
      hit.name = label;
      words.forEach((w) => hit.words.add(w));
    } else {
      clusters.push({ name: label, words, count: 1, pnl: pnlOf(t) });
    }
  });
  return clusters;
};

const detectInconsistency = (ts: CoachTrade[]): Finding => {
  const labelled = ts.filter((t) => clean(t.setup) || clean(t.strategy)).slice(-20);
  if (labelled.length < 8) return nodata("inconsistency", "Not enough journaled strategies yet to check this.");
  const clusters = clusterSetups(labelled);
  const distinct = clusters.length;
  const singles = clusters.filter((c) => c.count === 1).length;
  const severity: Severity =
    distinct >= 5 && distinct / labelled.length >= 0.6 ? "high" : distinct >= 4 && singles >= 3 ? "medium" : distinct >= 5 ? "low" : "clear";
  const facts = { tradesChecked: labelled.length, distinctSetups: distinct, usedOnce: singles };
  if (severity === "clear") {
    return rank("inconsistency", "clear", `You stick to a small set of setups (${distinct} across your last ${labelled.length} trades), which gives you real data to learn from.`, facts);
  }
  return rank("inconsistency", severity, `You used ${distinct} different setups across your last ${labelled.length} journaled trades and ${singles} of them only once.`, facts);
};

export const detectBehaviours = (ts: CoachTrade[], rules: CoachRules = {}): Finding[] => {
  const limit = rules.maxTradesPerDay && rules.maxTradesPerDay > 0 ? Math.round(rules.maxTradesPerDay) : DEFAULT_TRADE_LIMIT;
  return [detectRevenge(ts), detectOvertrading(ts, limit), detectEarlyExits(ts), detectImpulsive(ts), detectEmotional(ts), detectInconsistency(ts)];
};

export const detectMistakes = (ts: CoachTrade[], rules: CoachRules = {}): MistakeRow[] => {
  const counts = new Map<string, number>();
  ts.forEach((t) => {
    const found = new Set<string>();
    (Array.isArray(t.mistakes) ? t.mistakes : []).forEach((k) => {
      if (k in MISTAKE_LABELS) found.add(k);
    });
    if (t.plan_adherence && DEVIATED.has(t.plan_adherence)) found.add("outside_plan");
    if (isEarlyWinner(t)) found.add("closed_early");
    const size = num(t.position_size);
    if (rules.maxPositionSize && rules.maxPositionSize > 0 && size !== null && size > rules.maxPositionSize) found.add("oversized");
    found.forEach((k) => counts.set(k, (counts.get(k) || 0) + 1));
  });
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: MISTAKE_LABELS[key], count, percent: pct(count, ts.length) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const SEVERITY_SCORE: Record<Severity, number> = { high: 100, medium: 70, low: 40, clear: 0, nodata: 0 };

interface Candidate {
  score: number;
  item: PlanItem;
}

const planFor = (finding: Finding, limit: number): PlanItem | null => {
  switch (finding.key) {
    case "revenge":
      return {
        theme: "revenge",
        title: "Stop revenge trading",
        action: "After a loss, step away for at least 15 minutes before you look for the next setup.",
        goal: "Keep the trades you take after a loss at or below your normal loss rate over your next 10 trades.",
      };
    case "overtrading":
      return {
        theme: "overtrading",
        title: "Respect your daily limit",
        action: `Stop for the day once you have taken ${limit} trades, win or lose.`,
        goal: "No day over your limit across your next 10 trading days.",
      };
    case "early_exits":
      return {
        theme: "early_exits",
        title: "Let your winners run",
        action: "Set a take profit before you enter and leave the trade alone until it is hit or your stop is.",
        goal: "Close most of your next 10 winners at or near target.",
      };
    case "impulsive":
      return {
        theme: "impulsive",
        title: "Only take planned trades",
        action: "Write your entry conditions down first and enter only when every one of them is met.",
        goal: "Follow your plan on at least 8 of your next 10 trades.",
      };
    case "emotional": {
      const emotion = String(finding.facts.worstEmotion || "that feeling").toLowerCase();
      return {
        theme: "emotional",
        title: "Slow down when it gets emotional",
        action: `When you notice ${emotion === "fomo" ? "FOMO" : emotion}, skip the trade or cut your size in half.`,
        goal: "Take no full-size trades while feeling it over your next 10 trades.",
      };
    }
    case "inconsistency":
      return {
        theme: "inconsistency",
        title: "Stick to one setup",
        action: "Trade only your best-performing setup for the next two weeks and ignore the rest.",
        goal: "Collect at least 10 trades on one setup before you judge it.",
      };
    default:
      return null;
  }
};

const MISTAKE_PLANS: Record<string, PlanItem> = {
  entered_early: {
    theme: "entered_early",
    title: "Wait for confirmation",
    action: "Enter only after every confirmation on your list has printed. If one is missing, skip the trade.",
    goal: "Improve plan adherence over your next 10 trades.",
  },
  moved_stop: {
    theme: "moved_stop",
    title: "Leave your stop alone",
    action: "Set your stop before you enter and only ever move it to reduce risk.",
    goal: "No stop loss moved on your next 10 trades.",
  },
  outside_plan: {
    theme: "impulsive",
    title: "Only take planned trades",
    action: "Write your entry conditions down first and enter only when every one of them is met.",
    goal: "Follow your plan on at least 8 of your next 10 trades.",
  },
  closed_early: {
    theme: "early_exits",
    title: "Let your winners run",
    action: "Set a take profit before you enter and leave the trade alone until it is hit or your stop is.",
    goal: "Close most of your next 10 winners at or near target.",
  },
  held_loser: {
    theme: "held_loser",
    title: "Cut losers at your stop",
    action: "When price reaches your stop, close the trade. Do not give it more room.",
    goal: "Every loser closed at or before your stop over your next 10 trades.",
  },
  oversized: {
    theme: "oversized",
    title: "Keep your size within your limit",
    action: "Work out your position size before you enter and never go above your maximum.",
    goal: "No oversized position on your next 10 trades.",
  },
  chased: {
    theme: "chased",
    title: "Stop chasing price",
    action: "If you missed the entry, wait for the next setup instead of jumping in late.",
    goal: "No chased entries across your next 10 trades.",
  },
  no_stop: {
    theme: "no_stop",
    title: "Always use a stop loss",
    action: "Place your stop loss in the same minute you enter. No stop, no trade.",
    goal: "A stop loss on every one of your next 10 trades.",
  },
};

export const buildPlan = (findings: Finding[], mistakes: MistakeRow[], ts: CoachTrade[], limit: number): PlanItem[] => {
  const best = new Map<string, Candidate>();
  const offer = (score: number, item: PlanItem | null) => {
    if (!item) return;
    const current = best.get(item.theme);
    if (!current || current.score < score) best.set(item.theme, { score, item });
  };

  findings.forEach((f) => offer(SEVERITY_SCORE[f.severity], SEVERITY_SCORE[f.severity] > 0 ? planFor(f, limit) : null));
  mistakes.slice(0, 5).forEach((m) => offer(Math.min(95, 30 + m.count * 8), MISTAKE_PLANS[m.key] || null));

  const picked = [...best.values()].sort((a, b) => b.score - a.score).map((c) => c.item);
  const plan = picked.slice(0, 3);

  const fill = (item: PlanItem) => {
    if (plan.length < 3 && !plan.some((p) => p.theme === item.theme)) plan.push(item);
  };

  const journaled = ts.filter((t) => t.journal_status);
  const done = journaled.filter((t) => t.journal_status === "complete").length;
  if (journaled.length > 0 && done / journaled.length < 0.8) {
    fill({
      theme: "journal",
      title: "Finish your journals",
      action: "Complete each journal the same day while the trade is still fresh. Your insights get sharper with every one.",
      goal: "Every trade journaled within 24 hours over the next 10 trades.",
    });
  }
  const top = clusterSetups(ts).filter((c) => c.count >= 3 && c.pnl > 0).sort((a, b) => b.pnl - a.pnl)[0];
  if (top) {
    fill({
      theme: "best_setup",
      title: "Focus on your strongest setup",
      action: `Collect more data on "${top.name.length > 50 ? `${top.name.slice(0, 47)}...` : top.name}", your most consistently profitable setup.`,
      goal: "Take at least 10 more trades on it before you change anything.",
    });
  }
  fill({
    theme: "keep_going",
    title: "Keep your routine",
    action: "Keep journaling every trade. Patterns only show up once there is enough data behind them.",
    goal: "Reach 30 journaled trades.",
  });
  fill({
    theme: "review",
    title: "Review your week",
    action: "Spend ten minutes every weekend reading your journals and picking one thing to improve.",
    goal: "A weekly review for the next four weeks.",
  });
  return plan.slice(0, 3);
};

export const analyse = (input: CoachTrade[], rules: CoachRules = {}, now: number = Date.now()): Analysis => {
  const window = pickWindow(input, now);
  const limit = rules.maxTradesPerDay && rules.maxTradesPerDay > 0 ? Math.round(rules.maxTradesPerDay) : DEFAULT_TRADE_LIMIT;
  const findings = detectBehaviours(window.trades, rules);
  const mistakes = detectMistakes(window.trades, rules);
  const total = window.trades.length;
  const coverage: Coverage = {
    total,
    broker: window.trades.filter((t) => t.source === "broker_sync").length,
    manual: window.trades.filter((t) => t.source !== "broker_sync").length,
    journaled: window.trades.filter((t) => t.journal_status === "complete").length,
  };
  return { window, findings, mistakes, plan: buildPlan(findings, mistakes, window.trades, limit), coverage, limit };
};

export const severityTag = (s: Severity): string =>
  s === "high" ? "High impact" : s === "medium" ? "Warning" : s === "low" ? "Watch" : s === "clear" ? "All good" : "Not enough data";

export const sortFindings = (findings: Finding[]): Finding[] =>
  [...findings].sort((a, b) => SEVERITY_SCORE[b.severity] - SEVERITY_SCORE[a.severity] || BEHAVIOUR_ORDER.indexOf(a.key) - BEHAVIOUR_ORDER.indexOf(b.key));
