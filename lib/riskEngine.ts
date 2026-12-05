import {
  dayKeyInTz,
  formatMoney,
  getOutcome,
  getTradeDayKey,
  getTradePnl,
  parseNum,
  sortTrades,
  weekStartKey,
  type Trade,
} from "./tradeCalculations";

export interface RiskRules {
  account_balance: number;
  max_risk_per_trade_pct: number;
  max_daily_loss_pct: number;
  max_weekly_drawdown_pct: number;
  max_trades_per_day: number;
  min_rr_ratio: number;
  max_position_size: number;
}

export const DEFAULT_RULES: RiskRules = {
  account_balance: 10000,
  max_risk_per_trade_pct: 1,
  max_daily_loss_pct: 3,
  max_weekly_drawdown_pct: 6,
  max_trades_per_day: 5,
  min_rr_ratio: 1.5,
  max_position_size: 10,
};

export interface RiskAlert {
  key: string;
  level: "warning" | "breach";
  title: string;
  description: string;
  periodKey: string;
}

export const evaluateRisk = (
  trades: Trade[],
  rules: RiskRules,
  balance: number,
  tz: string,
  now: Date = new Date(),
) => {
  const today = dayKeyInTz(now, tz);
  const weekStart = weekStartKey(today);
  const base = balance > 0 ? balance : rules.account_balance;

  const todayTrades = trades.filter((t) => getTradeDayKey(t, tz) === today);
  const weekTrades = trades.filter((t) => {
    const k = getTradeDayKey(t, tz);
    return k >= weekStart && k <= today;
  });

  const todayNet = todayTrades.reduce((a, t) => a + getTradePnl(t), 0);
  const weeklyNet = weekTrades.reduce((a, t) => a + getTradePnl(t), 0);
  const dailyLoss = Math.max(0, -todayNet);
  const weeklyLoss = Math.max(0, -weeklyNet);

  let consecutiveLosses = 0;
  for (const t of sortTrades(trades, tz).reverse()) {
    if (getOutcome(t) === "loss") consecutiveLosses++;
    else break;
  }

  return {
    today,
    weekStart,
    base,
    tradesToday: todayTrades.length,
    todayNet,
    dailyLoss,
    dailyLimit: (rules.max_daily_loss_pct / 100) * base,
    weeklyNet,
    weeklyLoss,
    weeklyLossPct: base > 0 ? (weeklyLoss / base) * 100 : 0,
    consecutiveLosses,
  };
};

export const buildAlerts = (
  e: ReturnType<typeof evaluateRisk>,
  rules: RiskRules,
): RiskAlert[] => {
  const alerts: RiskAlert[] = [];

  const dailyRatio = e.dailyLimit > 0 ? e.dailyLoss / e.dailyLimit : 0;
  if (dailyRatio >= 1) {
    alerts.push({
      key: "daily_loss_breach",
      level: "breach",
      periodKey: e.today,
      title: "Daily loss limit breached",
      description: `You are down ${formatMoney(e.dailyLoss)} today. Your limit is ${formatMoney(e.dailyLimit)}. Stop trading for the day.`,
    });
  } else if (dailyRatio >= 0.7) {
    alerts.push({
      key: "daily_loss_warning",
      level: "warning",
      periodKey: e.today,
      title: "Close to your daily loss limit",
      description: `You have used ${(dailyRatio * 100).toFixed(0)}% of your daily limit. Slow down.`,
    });
  }

  const weeklyRatio =
    rules.max_weekly_drawdown_pct > 0
      ? e.weeklyLossPct / rules.max_weekly_drawdown_pct
      : 0;
  if (weeklyRatio >= 1) {
    alerts.push({
      key: "weekly_drawdown_breach",
      level: "breach",
      periodKey: e.weekStart,
      title: "Weekly drawdown limit hit",
      description: `You are down ${e.weeklyLossPct.toFixed(2)}% this week. Your limit is ${rules.max_weekly_drawdown_pct}%.`,
    });
  } else if (weeklyRatio >= 0.7) {
    alerts.push({
      key: "weekly_drawdown_warning",
      level: "warning",
      periodKey: e.weekStart,
      title: "Close to your weekly drawdown limit",
      description: `${e.weeklyLossPct.toFixed(2)}% of your ${rules.max_weekly_drawdown_pct}% weekly limit is used.`,
    });
  }

  if (e.tradesToday >= rules.max_trades_per_day) {
    alerts.push({
      key: "max_trades_breach",
      level: "breach",
      periodKey: e.today,
      title: "Max trades reached for today",
      description: `You have taken ${e.tradesToday} of ${rules.max_trades_per_day} allowed trades. No more trades today.`,
    });
  } else if (
    rules.max_trades_per_day > 1 &&
    e.tradesToday === rules.max_trades_per_day - 1
  ) {
    alerts.push({
      key: "max_trades_warning",
      level: "warning",
      periodKey: e.today,
      title: "One trade left for today",
      description: `You have taken ${e.tradesToday} of ${rules.max_trades_per_day} allowed trades.`,
    });
  }

  if (e.consecutiveLosses >= 3) {
    alerts.push({
      key: "consecutive_losses",
      level: "warning",
      periodKey: e.today,
      title: `${e.consecutiveLosses} losses in a row`,
      description:
        "Step away before the next trade. Revenge trading usually follows a losing streak.",
    });
  }

  return alerts;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

const analyze = (
  trades: Trade[],
  rules: RiskRules,
  base: number,
  tz: string,
) => {
  const n = trades.length;
  if (!n) return null;

  const sorted = sortTrades(trades, tz);
  const days: Record<string, Trade[]> = {};
  const weeks: Record<string, Trade[]> = {};
  sorted.forEach((t) => {
    const k = getTradeDayKey(t, tz);
    (days[k] = days[k] || []).push(t);
    const w = weekStartKey(k);
    (weeks[w] = weeks[w] || []).push(t);
  });

  const dayEntries = Object.entries(days);
  const weekEntries = Object.entries(weeks);
  const tradingDays = dayEntries.length;
  const overLimitDays = dayEntries.filter(
    ([, ts]) => ts.length > rules.max_trades_per_day,
  );
  const busiest = dayEntries.reduce(
    (m, e) => (e[1].length > m[1].length ? e : m),
    dayEntries[0],
  );

  let rrMeasured = 0;
  let rrBelow = 0;
  let rrTotal = 0;
  let noStop = 0;
  let noTarget = 0;
  trades.forEach((t) => {
    const entry = parseNum(t.entry);
    const sl = parseNum(t.stop_loss);
    const tp = parseNum(t.take_profit);
    if (!sl) noStop++;
    if (!tp) noTarget++;
    if (entry && sl && tp) {
      const risk = Math.abs(entry - sl);
      if (risk > 0) {
        const rr = Math.abs(tp - entry) / risk;
        rrMeasured++;
        rrTotal += rr;
        if (rr < rules.min_rr_ratio) rrBelow++;
      }
    }
  });

  const losers = trades.filter((t) => getOutcome(t) === "loss");
  const lossPct = (t: Trade) => {
    const b = parseNum(t.account_balance) || base;
    return b > 0 ? (Math.abs(getTradePnl(t)) / b) * 100 : 0;
  };
  const oversized = losers.filter(
    (t) => lossPct(t) > rules.max_risk_per_trade_pct * 1.1,
  );
  const biggestLoss = losers.reduce((m, t) => Math.max(m, lossPct(t)), 0);

  const periodBreached = (ts: Trade[], limitPct: number) => {
    const net = ts.reduce((a, t) => a + getTradePnl(t), 0);
    const b = parseNum(ts[0].account_balance) || base;
    return net < 0 && b > 0 && (Math.abs(net) / b) * 100 > limitPct;
  };
  const dailyBreaches = dayEntries.filter(([, ts]) =>
    periodBreached(ts, rules.max_daily_loss_pct),
  );
  const weeklyBreaches = weekEntries.filter(([, ts]) =>
    periodBreached(ts, rules.max_weekly_drawdown_pct),
  );

  const overLimitRate = overLimitDays.length / tradingDays;
  const rrRate = rrMeasured ? rrBelow / rrMeasured : 0;
  const oversizedRate = losers.length ? oversized.length / losers.length : 0;
  const noStopRate = noStop / n;
  const dailyBreachRate = dailyBreaches.length / tradingDays;

  const disciplineScore = Math.max(
    0,
    Math.round(
      100 -
        (overLimitRate * 30 +
          rrRate * 25 +
          oversizedRate * 20 +
          noStopRate * 15 +
          dailyBreachRate * 10),
    ),
  );

  return {
    tradesAnalyzed: n,
    tradingDays,
    disciplineScore,
    tradesPerDay: {
      rule: rules.max_trades_per_day,
      average: r1(n / tradingDays),
      daysOverLimit: overLimitDays.length,
      percentOfDaysOverLimit: r1(overLimitRate * 100),
      busiestDay: { date: busiest[0], trades: busiest[1].length },
    },
    minimumRR: {
      rule: `${rules.min_rr_ratio}:1`,
      tradesWithStopAndTarget: rrMeasured,
      tradesBelowMinimum: rrBelow,
      percentBelowMinimum: r1(rrRate * 100),
      averagePlannedRR: rrMeasured ? r1(rrTotal / rrMeasured) : null,
    },
    riskPerTrade: {
      rule: `${rules.max_risk_per_trade_pct}%`,
      losingTradesAboveRule: oversized.length,
      totalLosingTrades: losers.length,
      biggestLossPercentOfAccount: r1(biggestLoss),
    },
    dailyLossRule: {
      rule: `${rules.max_daily_loss_pct}%`,
      daysBreached: dailyBreaches.length,
      totalTradingDays: tradingDays,
    },
    weeklyLossRule: {
      rule: `${rules.max_weekly_drawdown_pct}%`,
      weeksBreached: weeklyBreaches.length,
      totalWeeks: weekEntries.length,
    },
    stopLossDiscipline: {
      tradesWithoutStopLoss: noStop,
      percentWithoutStopLoss: r1(noStopRate * 100),
      tradesWithoutTakeProfit: noTarget,
    },
  };
};

export const buildComplianceReport = (
  trades: Trade[],
  rules: RiskRules,
  balance: number,
  tz: string,
) => {
  const base = balance > 0 ? balance : rules.account_balance;
  const cutoff = dayKeyInTz(new Date(Date.now() - 30 * 86400000), tz);
  const recent = trades.filter((t) => getTradeDayKey(t, tz) >= cutoff);
  return {
    rulesSetByTrader: `${rules.max_risk_per_trade_pct}% risk per trade, ${rules.max_daily_loss_pct}% daily stop, ${rules.max_weekly_drawdown_pct}% weekly limit, ${rules.max_trades_per_day} trades per day, ${rules.min_rr_ratio}:1 minimum R:R`,
    allTime: analyze(trades, rules, base, tz),
    last30Days: analyze(recent, rules, base, tz),
  };
};

export const journalCoverage = (trades: Trade[]) => {
  const n = trades.length;
  const withEmotion = trades.filter((t) => t.emotion).length;
  const withSetup = trades.filter((t) => t.setup).length;
  const withNotes = trades.filter(
    (t) => t.notes && String(t.notes).trim(),
  ).length;
  const full = trades.filter((t) => t.emotion && t.setup).length;
  return {
    totalTrades: n,
    brokerSyncedTrades: trades.filter((t) => t.source === "broker_sync").length,
    withEmotion,
    withSetup,
    withNotes,
    percentFullyJournaled: n ? r1((full / n) * 100) : 0,
  };
};
