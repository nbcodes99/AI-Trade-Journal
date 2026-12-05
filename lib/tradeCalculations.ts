export interface Trade {
  id: string;
  result: string | null;
  roi: number | string | null;
  pnl: number | string | null;
  entry: number | string | null;
  exit: number | string | null;
  position_size: number | string | null;
  commission: number | string | null;
  account_balance: number | string | null;
  trade_type: string | null;
  stop_loss: number | string | null;
  take_profit: number | string | null;
  created_at: string;
  date: string | null;
  closed_at?: string | null;
  [key: string]: any;
}

export const parseNum = (val: any): number => {
  if (val === null || val === undefined || val === "") return 0;
  const n = typeof val === "string" ? parseFloat(val) : Number(val);
  return Number.isFinite(n) ? n : 0;
};

export const localTz = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const dayKeyInTz = (value: Date | string, tz: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

export const getTradeDayKey = (t: Trade, tz: string = localTz()): string => {
  if (t.closed_at) return dayKeyInTz(t.closed_at, tz);
  if (t.date) return String(t.date).slice(0, 10);
  return dayKeyInTz(t.created_at, tz);
};

export const weekStartKey = (dayKey: string): string => {
  const d = new Date(`${dayKey}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
};

export const getTradeDate = (t: Trade): Date => {
  if (t.closed_at) return new Date(t.closed_at);
  if (t.date) return new Date(`${String(t.date).slice(0, 10)}T12:00:00`);
  return new Date(t.created_at);
};

export const sortTrades = (trades: Trade[], tz: string = localTz()): Trade[] =>
  [...trades].sort((a, b) => {
    const ka = getTradeDayKey(a, tz);
    const kb = getTradeDayKey(b, tz);
    if (ka !== kb) return ka < kb ? -1 : 1;
    const ta = Date.parse(a.closed_at || a.created_at) || 0;
    const tb = Date.parse(b.closed_at || b.created_at) || 0;
    return ta - tb;
  });

export const getTradePnl = (t: Trade): number => {
  if (t.pnl !== null && t.pnl !== undefined && t.pnl !== "")
    return parseNum(t.pnl);
  const entry = parseNum(t.entry);
  const exit = parseNum(t.exit);
  const size = parseNum(t.position_size);
  if (!entry || !exit || !size) return 0;
  const dir = t.trade_type === "short" ? -1 : 1;
  return (exit - entry) * dir * size - parseNum(t.commission);
};

export const getTradeRoi = (t: Trade): number => {
  const stored = parseNum(t.roi);
  if (stored !== 0) return stored;
  const bal = parseNum(t.account_balance);
  return bal > 0 ? (getTradePnl(t) / bal) * 100 : 0;
};

export const getOutcome = (t: Trade): "win" | "loss" | "breakeven" => {
  const pnl = getTradePnl(t);
  if (pnl > 0) return "win";
  if (pnl < 0) return "loss";
  if (t.result === "win" || t.result === "loss") return t.result;
  return "breakeven";
};

export const formatMoney = (n: number, signed = false): string => {
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (n < 0) return `-$${abs}`;
  return signed ? `+$${abs}` : `$${abs}`;
};

export const calcMaxDrawdown = (trades: Trade[], startBalance = 0) => {
  let equity = 0;
  let peak = 0;
  let maxAmount = 0;
  let maxPct = 0;
  sortTrades(trades).forEach((t) => {
    equity += getTradePnl(t);
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxAmount) maxAmount = dd;
    if (startBalance > 0) {
      const base = startBalance + peak;
      const pct = base > 0 ? (dd / base) * 100 : 0;
      if (pct > maxPct) maxPct = pct;
    }
  });
  return {
    amount: maxAmount,
    pct: startBalance > 0 ? maxPct : (null as number | null),
  };
};

export const calcStreaks = (trades: Trade[]) => {
  const outcomes = sortTrades(trades).map(getOutcome);
  let best = 0;
  let worst = 0;
  let w = 0;
  let l = 0;
  outcomes.forEach((o) => {
    if (o === "win") {
      w++;
      l = 0;
      best = Math.max(best, w);
    } else if (o === "loss") {
      l++;
      w = 0;
      worst = Math.max(worst, l);
    } else {
      w = 0;
      l = 0;
    }
  });
  const last = outcomes[outcomes.length - 1];
  const current = last === "win" ? w : last === "loss" ? -l : 0;
  return { bestStreak: best, worstStreak: worst, currentStreak: current };
};

export const buildEquityCurve = (trades: Trade[]) => {
  let cumulative = 0;
  return sortTrades(trades).map((t, i) => {
    cumulative += getTradePnl(t);
    return {
      trade: i + 1,
      label: getTradeDate(t).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      value: parseFloat(cumulative.toFixed(2)),
    };
  });
};

export const calcAllStats = (trades: Trade[], currentBalance = 0) => {
  const sorted = sortTrades(trades);
  const pnls = sorted.map(getTradePnl);
  const outcomes = sorted.map(getOutcome);
  const total = sorted.length;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  pnls.forEach((p, i) => {
    if (outcomes[i] === "win") {
      wins++;
      grossProfit += Math.max(p, 0);
    } else if (outcomes[i] === "loss") {
      losses++;
      grossLoss += Math.abs(Math.min(p, 0));
    } else {
      breakeven++;
    }
  });
  const netPnl = pnls.reduce((a, b) => a + b, 0);
  const avgWin = wins ? grossProfit / wins : 0;
  const avgLoss = losses ? grossLoss / losses : 0;

  let startBalance = 0;
  if (currentBalance > 0 && currentBalance - netPnl > 0)
    startBalance = currentBalance - netPnl;
  else if (total) startBalance = parseNum(sorted[0].account_balance);

  const maxDrawdown = calcMaxDrawdown(sorted, startBalance);

  return {
    totalTrades: total,
    wins,
    losses,
    breakeven,
    winRate: total ? (wins / total) * 100 : 0,
    netPnl,
    grossProfit,
    grossLoss,
    avgWin,
    avgLoss,
    expectancy: total ? netPnl / total : 0,
    profitFactor:
      grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    avgRR: avgLoss > 0 ? avgWin / avgLoss : (null as number | null),
    maxDrawdown,
    recoveryFactor:
      maxDrawdown.amount > 0
        ? netPnl / maxDrawdown.amount
        : netPnl > 0
          ? Infinity
          : 0,
    bestTrade: total ? Math.max(...pnls) : 0,
    worstTrade: total ? Math.min(...pnls) : 0,
    ...calcStreaks(sorted),
  };
};
