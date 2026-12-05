export interface ScoreTrade {
  id?: string;
  result?: string | null;
  roi?: number | string | null;
  pnl?: number | string | null;
  closed_at?: string | null;
  opened_at?: string | null;
  date?: string | null;
  created_at?: string | null;
  plan_adherence?: string | null;
  execution_rating?: number | null;
  journal_status?: string | null;
  journal_group_id?: string | null;
}

export type Driver = "results" | "rules" | "journal" | "control";
export type ScoreLabel = "Strong" | "Steady" | "Slipping" | "At risk";

export interface Part {
  points: number;
  max: number;
  ratio: number;
  known: boolean;
}

export interface HealthScore {
  score: number;
  label: ScoreLabel;
  tradeCount: number;
  change: number | null;
  parts: Record<Driver, Part>;
  lift: Driver | null;
  drag: Driver | null;
}

export interface DayStat {
  day: string;
  index: number;
  count: number;
  roi: number;
}

export const WINDOW_DAYS = 30;
export const MIN_WINDOW_TRADES = 10;
export const CHANGE_DAYS = 7;
export const DAY_MS = 86_400_000;
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const WEIGHTS: Record<Driver, number> = { results: 35, rules: 35, journal: 10, control: 20 };

const PLAN_VALUE: Record<string, number> = {
  followed_completely: 1,
  mostly_followed: 0.8,
  deviated_slightly: 0.4,
  deviated_significantly: 0,
  no_clear_plan: 0.15,
};

export const DRAG_TEXT: Record<Driver, string> = {
  results: "Recent trades are losing money",
  rules: "Not sticking to your plan",
  journal: "Journals left unfinished",
  control: "Losing streaks and heavy trading days",
};

export const LIFT_TEXT: Record<Driver, string> = {
  results: "Recent results are positive",
  rules: "Sticking to your plan",
  journal: "Journals kept up to date",
  control: "Staying in control after losses",
};

const num = (v: unknown) => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export const parseTradeDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = plain ? new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]), 12) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const tradeDate = (t: ScoreTrade) =>
  parseTradeDate(t.closed_at) ||
  parseTradeDate(t.opened_at) ||
  parseTradeDate(t.date) ||
  parseTradeDate(t.created_at);

export const tradeRoi = (t: ScoreTrade) => (t.roi !== null && t.roi !== undefined ? num(t.roi) : num(t.pnl));

export const tradeOutcome = (t: ScoreTrade): "win" | "loss" | "flat" => {
  const r = (t.result || "").toLowerCase();
  if (r === "win" || r === "loss") return r;
  const v = tradeRoi(t);
  return v > 0 ? "win" : v < 0 ? "loss" : "flat";
};

export const collapseGroups = (trades: ScoreTrade[]): ScoreTrade[] => {
  const out: ScoreTrade[] = [];
  const groups = new Map<string, ScoreTrade[]>();
  trades.forEach((t) => {
    if (!t.journal_group_id) return void out.push(t);
    const list = groups.get(t.journal_group_id) || [];
    list.push(t);
    groups.set(t.journal_group_id, list);
  });
  groups.forEach((rows) => {
    if (rows.length === 1) return void out.push(rows[0]);
    const roi = rows.reduce((a, r) => a + tradeRoi(r), 0);
    const latest = rows.reduce((a, r) => ((tradeDate(r)?.getTime() || 0) > (tradeDate(a)?.getTime() || 0) ? r : a), rows[0]);
    const withPlan = rows.find((r) => r.plan_adherence);
    const withExec = rows.find((r) => r.execution_rating);
    out.push({
      ...latest,
      roi,
      pnl: rows.reduce((a, r) => a + num(r.pnl), 0),
      result: roi > 0 ? "win" : roi < 0 ? "loss" : "flat",
      plan_adherence: withPlan?.plan_adherence ?? null,
      execution_rating: withExec?.execution_rating ?? null,
      journal_status: rows.every((r) => r.journal_status === "complete")
        ? "complete"
        : rows.some((r) => r.journal_status)
          ? "incomplete"
          : latest.journal_status,
    });
  });
  return out.sort((a, b) => (tradeDate(a)?.getTime() || 0) - (tradeDate(b)?.getTime() || 0));
};

const windowAt = (trades: ScoreTrade[], asOf: number) => {
  const dated = trades
    .map((t) => ({ t, at: tradeDate(t)?.getTime() ?? NaN }))
    .filter((x) => Number.isFinite(x.at) && x.at <= asOf)
    .sort((a, b) => b.at - a.at);
  const recent = dated.filter((x) => x.at >= asOf - WINDOW_DAYS * DAY_MS);
  const picked = recent.length >= MIN_WINDOW_TRADES ? recent : dated.slice(0, MIN_WINDOW_TRADES);
  return picked.sort((a, b) => a.at - b.at).map((x) => x.t);
};

const labelFor = (score: number): ScoreLabel =>
  score >= 75 ? "Strong" : score >= 55 ? "Steady" : score >= 35 ? "Slipping" : "At risk";

const scoreWindow = (rows: ScoreTrade[]) => {
  const n = rows.length;
  if (!n) return null;

  const wins = rows.filter((t) => tradeOutcome(t) === "win").length;
  const rois = rows.map(tradeRoi);
  const gross = rois.reduce((a, r) => a + Math.abs(r), 0);
  const net = rois.reduce((a, r) => a + r, 0);
  const expectancy = gross > 0 ? net / gross : 0;
  const results = 0.5 * (wins / n) + 0.5 * ((expectancy + 1) / 2);

  const planned = rows.filter((t) => t.plan_adherence && t.plan_adherence in PLAN_VALUE);
  const rated = rows.filter((t) => t.execution_rating && t.execution_rating > 0);
  const planAvg = planned.length
    ? planned.reduce((a, t) => a + PLAN_VALUE[t.plan_adherence as string], 0) / planned.length
    : null;
  const execAvg = rated.length
    ? rated.reduce((a, t) => a + (clamp(num(t.execution_rating), 1, 10) - 1) / 9, 0) / rated.length
    : null;
  const rulesKnown = planAvg !== null || execAvg !== null;
  const rules =
    planAvg !== null && execAvg !== null
      ? 0.75 * planAvg + 0.25 * execAvg
      : planAvg !== null
        ? planAvg
        : execAvg !== null
          ? execAvg
          : 0.5;

  const tracked = rows.filter((t) => t.journal_status);
  const journalKnown = tracked.length > 0;
  const journal = journalKnown ? tracked.filter((t) => t.journal_status === "complete").length / tracked.length : 0.5;

  let maxLoss = 0;
  let run = 0;
  rows.forEach((t) => {
    run = tradeOutcome(t) === "loss" ? run + 1 : 0;
    maxLoss = Math.max(maxLoss, run);
  });
  const perDay = new Map<string, number>();
  rows.forEach((t) => {
    const d = tradeDate(t);
    if (!d) return;
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    perDay.set(key, (perDay.get(key) || 0) + 1);
  });
  const busiest = Math.max(0, ...perDay.values());
  const spike = perDay.size ? busiest / (n / perDay.size) : 1;
  const calm = n >= 8 && spike > 2 ? clamp(1 - (spike - 2) / 3) : 1;
  const control = 0.7 * (1 - Math.min(maxLoss, 6) / 6) + 0.3 * calm;

  const ratios: Record<Driver, number> = { results, rules, journal, control };
  const known: Record<Driver, boolean> = { results: true, rules: rulesKnown, journal: journalKnown, control: true };
  const parts = {} as Record<Driver, Part>;
  (Object.keys(WEIGHTS) as Driver[]).forEach((k) => {
    parts[k] = { points: ratios[k] * WEIGHTS[k], max: WEIGHTS[k], ratio: ratios[k], known: known[k] };
  });
  const score = Math.round(clamp((Object.values(parts) as Part[]).reduce((a, p) => a + p.points, 0) / 100, 0, 1) * 100);
  return { score, parts, count: n };
};

export const computeHealthScore = (input: ScoreTrade[], now: number = Date.now()): HealthScore | null => {
  const trades = collapseGroups(input);
  const current = scoreWindow(windowAt(trades, now));
  if (!current) return null;

  const before = windowAt(trades, now - CHANGE_DAYS * DAY_MS);
  const past = before.length >= 3 ? scoreWindow(before) : null;

  const candidates = (Object.keys(current.parts) as Driver[]).filter((k) => current.parts[k].known);
  const sorted = [...candidates].sort((a, b) => current.parts[a].ratio - current.parts[b].ratio);
  const weakest = sorted[0];
  const strongest = sorted[sorted.length - 1];

  return {
    score: current.score,
    label: labelFor(current.score),
    tradeCount: current.count,
    change: past ? current.score - past.score : null,
    parts: current.parts,
    drag: weakest && current.parts[weakest].ratio < 0.6 ? weakest : null,
    lift: strongest && current.parts[strongest].ratio >= 0.6 ? strongest : null,
  };
};

export const dayStats = (input: ScoreTrade[]): DayStat[] => {
  const trades = collapseGroups(input);
  const map = DAYS.map((day, index) => ({ day, index, count: 0, roi: 0 }));
  trades.forEach((t) => {
    const d = tradeDate(t);
    if (!d) return;
    const row = map[d.getDay()];
    row.count += 1;
    row.roi += tradeRoi(t);
  });
  return map.map((r) => ({ ...r, roi: Math.round(r.roi * 100) / 100 }));
};

export const bestAndWorstDay = (stats: DayStat[], minTrades = 2) => {
  const eligible = stats.filter((s) => s.count >= minTrades);
  if (!eligible.length) return { best: null, worst: null };
  const sorted = [...eligible].sort((a, b) => b.roi - a.roi);
  const best = sorted[0];
  const worst = sorted.length > 1 ? sorted[sorted.length - 1] : null;
  return { best, worst: worst && worst.index !== best.index ? worst : null };
};
