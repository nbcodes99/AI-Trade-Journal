export interface TradeRow {
  id: string;
  user_id?: string | null;
  asset?: string | null;
  trade_type?: string | null;
  entry?: number | string | null;
  exit?: number | string | null;
  stop_loss?: number | string | null;
  take_profit?: number | string | null;
  position_size?: number | string | null;
  commission?: number | string | null;
  pnl?: number | string | null;
  roi?: number | string | null;
  result?: string | null;
  date?: string | null;
  opened_at?: string | null;
  closed_at?: string | null;
  created_at?: string | null;
  account_balance?: number | string | null;
  source?: string | null;
  broker_connection_id?: string | null;
  journal_status?: string | null;
  journal_group_id?: string | null;
  journal_completed_at?: string | null;
  strategy?: string | null;
  setup?: string | null;
  emotion?: string | null;
  emotions?: string[] | null;
  confidence_level?: number | string | null;
  confidence?: number | string | null;
  execution_rating?: number | string | null;
  rating?: number | string | null;
  plan_adherence?: string | null;
  market_condition?: string | null;
  session?: string | null;
  timeframe?: string | null;
  confluence_tags?: string[] | string | null;
  notes?: string | null;
  screenshot_url?: string | null;
}

export const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

const positive = (v: unknown): number | null => {
  const n = toNum(v);
  return n !== null && n > 0 ? n : null;
};

export const directionOf = (t: Pick<TradeRow, "trade_type">): 1 | -1 | 0 => {
  const d = (t.trade_type || "").toLowerCase();
  if (d === "long" || d === "buy") return 1;
  if (d === "short" || d === "sell") return -1;
  return 0;
};

export const decimalsOf = (...values: (number | null)[]): number => {
  let max = 0;
  values.forEach((v) => {
    if (v === null) return;
    const s = String(v);
    const i = s.indexOf(".");
    if (i >= 0) max = Math.max(max, Math.min(5, s.length - i - 1));
  });
  return max;
};

export const formatPrice = (v: unknown): string => {
  const n = toNum(v);
  if (n === null) return "—";
  return n.toFixed(decimalsOf(n));
};

export const formatMoneySigned = (v: number | null, showPlus = true): string => {
  if (v === null) return "—";
  const abs = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v));
  if (v < 0) return `-${abs}`;
  return showPlus && v > 0 ? `+${abs}` : abs;
};

export const durationMs = (opened?: string | null, closed?: string | null): number | null => {
  if (!opened || !closed) return null;
  const a = Date.parse(opened);
  const b = Date.parse(closed);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return b - a;
};

export const formatDuration = (ms: number | null): string | null => {
  if (ms === null) return null;
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return "Under 1m";
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
};

export const priceMove = (t: TradeRow): number | null => {
  const entry = toNum(t.entry);
  const exit = toNum(t.exit);
  const dir = directionOf(t);
  if (entry === null || exit === null || dir === 0) return null;
  return (exit - entry) * dir;
};

export const riskDistance = (t: TradeRow): number | null => {
  const entry = toNum(t.entry);
  const sl = positive(t.stop_loss);
  if (entry === null || sl === null) return null;
  const d = Math.abs(entry - sl);
  return d > 0 ? d : null;
};

export const plannedRR = (t: TradeRow): number | null => {
  const entry = toNum(t.entry);
  const tp = positive(t.take_profit);
  const risk = riskDistance(t);
  if (entry === null || tp === null || risk === null) return null;
  return Math.abs(tp - entry) / risk;
};

export const realizedR = (t: TradeRow): number | null => {
  const move = priceMove(t);
  const risk = riskDistance(t);
  if (move === null || risk === null) return null;
  return move / risk;
};

export type ExitKind = "take_profit" | "stop_loss" | "manual" | null;

export const exitKind = (t: TradeRow, tolerance = 0.0002): ExitKind => {
  const exit = toNum(t.exit);
  const sl = positive(t.stop_loss);
  const tp = positive(t.take_profit);
  const dir = directionOf(t);
  if (exit === null || dir === 0 || (sl === null && tp === null)) return null;
  const tol = Math.abs(exit) * tolerance;
  if (tp !== null && (dir === 1 ? exit >= tp - tol : exit <= tp + tol)) return "take_profit";
  if (sl !== null && (dir === 1 ? exit <= sl + tol : exit >= sl - tol)) return "stop_loss";
  return "manual";
};

export const EXIT_LABEL: Record<Exclude<ExitKind, null>, string> = {
  take_profit: "Hit take profit",
  stop_loss: "Hit stop loss",
  manual: "Closed manually",
};

export const formatR = (r: number | null): string | null =>
  r === null ? null : `${r > 0 ? "+" : ""}${r.toFixed(2)}R`;

export const parseTags = (raw: TradeRow["confluence_tags"]): string[] => {
  try {
    if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
    if (typeof raw === "string" && raw.trim()) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
    }
  } catch {
    return raw && typeof raw === "string" ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
  }
  return [];
};

export const emotionList = (t: TradeRow): string[] => {
  if (Array.isArray(t.emotions) && t.emotions.length) return t.emotions.filter(Boolean);
  return t.emotion ? [t.emotion] : [];
};

export const confidenceOf = (t: TradeRow): number | null => toNum(t.confidence_level) ?? toNum(t.confidence);

export const executionOf = (t: TradeRow): { value: number; max: number } | null => {
  const e = toNum(t.execution_rating);
  if (e !== null) return { value: e, max: 10 };
  const r = toNum(t.rating);
  return r !== null ? { value: r, max: 5 } : null;
};

export const strategyText = (t: TradeRow): string | null => {
  const s = (t.strategy || t.setup || "").trim();
  return s || null;
};

export const sourceLabel = (t: TradeRow): string => (t.source === "broker_sync" ? "Broker sync" : "Manual entry");

export interface LadderMarker {
  key: "sl" | "entry" | "exit" | "tp";
  label: string;
  price: number;
  pct: number;
  labelPct: number;
}

export const spreadPositions = (pcts: number[], minGap: number, low = 4, high = 96): number[] => {
  const order = pcts.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const out = new Array<number>(pcts.length).fill(0);
  let prev = low - minGap;
  order.forEach(({ p, i }) => {
    const at = Math.max(p, prev + minGap, low);
    out[i] = at;
    prev = at;
  });
  const over = prev - high;
  if (over > 0) {
    let next = high + minGap;
    for (let k = order.length - 1; k >= 0; k--) {
      const idx = order[k].i;
      const at = Math.min(out[idx], next - minGap);
      out[idx] = at;
      next = at;
    }
  }
  return out;
};

export const ladderMarkers = (t: TradeRow, minGap = 11): LadderMarker[] => {
  const raw: { key: LadderMarker["key"]; label: string; price: number | null }[] = [
    { key: "tp", label: "Take profit", price: positive(t.take_profit) },
    { key: "exit", label: "Exit", price: toNum(t.exit) },
    { key: "entry", label: "Entry", price: toNum(t.entry) },
    { key: "sl", label: "Stop loss", price: positive(t.stop_loss) },
  ];
  const present = raw.filter((m): m is { key: LadderMarker["key"]; label: string; price: number } => m.price !== null);
  if (present.length < 2) return [];
  const prices = present.map((m) => m.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const span = hi - lo;
  if (span <= 0) return [];
  const pcts = present.map((m) => 8 + ((m.price - lo) / span) * 84);
  const spread = spreadPositions(pcts, minGap);
  return present.map((m, i) => ({ ...m, pct: pcts[i], labelPct: spread[i] }));
};

export interface GroupSummary {
  positions: number;
  volume: number;
  pnl: number;
  commission: number;
}

export const summarizeGroup = (rows: TradeRow[]): GroupSummary => ({
  positions: rows.length,
  volume: rows.reduce((a, r) => a + (toNum(r.position_size) ?? 0), 0),
  pnl: rows.reduce((a, r) => a + (toNum(r.pnl) ?? 0), 0),
  commission: rows.reduce((a, r) => a + (toNum(r.commission) ?? 0), 0),
});
