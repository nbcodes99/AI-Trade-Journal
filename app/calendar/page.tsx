"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  Award,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { addMonths, format, startOfYear, subMonths, subYears } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatMoney,
  getOutcome,
  getTradeDayKey,
  getTradePnl,
  localTz,
  sortTrades,
  type Trade,
} from "@/lib/tradeCalculations";

const PERIODS = ["1M", "3M", "6M", "YTD", "1Y"] as const;
type Period = (typeof PERIODS)[number];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

interface DayData {
  pnl: number;
  count: number;
  trades: Trade[];
}

const TONES = {
  up: {
    text: "text-emerald-600 dark:text-emerald-400",
    tile: "bg-emerald-500/10",
    rgb: "16,185,129",
  },
  down: {
    text: "text-red-600 dark:text-red-400",
    tile: "bg-red-500/10",
    rgb: "239,68,68",
  },
  flat: { text: "text-foreground", tile: "bg-muted", rgb: "" },
};

const toneOf = (n: number, flatAtZero = false) =>
  flatAtZero && n === 0 ? TONES.flat : n >= 0 ? TONES.up : TONES.down;

const buildWeeks = (year: number, month: number): (Date | null)[][] => {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const dow = first.getDay();
  const monday = new Date(first);
  if (dow === 0) monday.setDate(monday.getDate() + 1);
  else if (dow === 6) monday.setDate(monday.getDate() + 2);
  else monday.setDate(monday.getDate() - (dow - 1));

  const weeks: (Date | null)[][] = [];
  const cursor = new Date(monday);
  while (cursor <= last) {
    const week: (Date | null)[] = [];
    for (let i = 0; i < 5; i++) {
      const day = new Date(cursor);
      day.setDate(day.getDate() + i);
      week.push(day.getMonth() === month ? day : null);
    }
    if (week.some((d) => d !== null)) weeks.push(week);
    cursor.setDate(cursor.getDate() + 7);
  }
  return weeks;
};

const compact = (n: number) => {
  const abs = Math.abs(n);
  const body =
    abs >= 1000 ? `$${(abs / 1000).toFixed(1)}k` : `$${abs.toFixed(0)}`;
  return n >= 0 ? `+${body}` : `-${body}`;
};

export default function CalendarPage() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const tz = useMemo(() => localTz(), []);

  const [allTrades, setAllTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(new Date());
  const [period, setPeriod] = useState<Period>("1M");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    const load = async () => {
      setLoading(true);
      const { data } = await supabase
        .from("trades")
        .select("*")
        .eq("user_id", userId);
      setAllTrades((data || []) as Trade[]);
      setLoading(false);
    };
    load();
  }, [userId]);

  const monthKey = format(month, "yyyy-MM");
  const todayKey = format(new Date(), "yyyy-MM-dd");

  const dayMap = useMemo(() => {
    const map: Record<string, DayData> = {};
    sortTrades(allTrades, tz).forEach((t) => {
      const k = getTradeDayKey(t, tz);
      if (!k.startsWith(monthKey)) return;
      if (!map[k]) map[k] = { pnl: 0, count: 0, trades: [] };
      map[k].pnl += getTradePnl(t);
      map[k].count++;
      map[k].trades.push(t);
    });
    return map;
  }, [allTrades, monthKey, tz]);

  const monthTrades = useMemo(
    () => Object.values(dayMap).flatMap((d) => d.trades),
    [dayMap],
  );
  const monthNet = useMemo(
    () => monthTrades.reduce((a, t) => a + getTradePnl(t), 0),
    [monthTrades],
  );

  const stats = useMemo(() => {
    const now = new Date();
    const start =
      period === "1M"
        ? subMonths(now, 1)
        : period === "3M"
          ? subMonths(now, 3)
          : period === "6M"
            ? subMonths(now, 6)
            : period === "YTD"
              ? startOfYear(now)
              : subYears(now, 1);
    const startKey = format(start, "yyyy-MM-dd");
    const inRange = allTrades.filter((t) => getTradeDayKey(t, tz) >= startKey);
    const days: Record<string, number> = {};
    inRange.forEach((t) => {
      const k = getTradeDayKey(t, tz);
      days[k] = (days[k] || 0) + getTradePnl(t);
    });
    const values = Object.values(days);
    const wins = inRange.filter((t) => getOutcome(t) === "win").length;
    return {
      net: inRange.reduce((a, t) => a + getTradePnl(t), 0),
      winRate: inRange.length ? (wins / inRange.length) * 100 : 0,
      days: values.length,
      bestDay: values.length ? Math.max(...values) : 0,
    };
  }, [allTrades, period, tz]);

  const weeks = useMemo(
    () => buildWeeks(month.getFullYear(), month.getMonth()),
    [month],
  );

  const maxAbs = useMemo(() => {
    const v = Object.values(dayMap).map((d) => Math.abs(d.pnl));
    return v.length ? Math.max(...v, 1) : 1;
  }, [dayMap]);

  const cellColors = (d: DayData) => {
    const intensity = Math.min(Math.abs(d.pnl) / maxAbs, 1);
    const rgb = d.pnl >= 0 ? TONES.up.rgb : TONES.down.rgb;
    return {
      backgroundColor: `rgba(${rgb},${0.07 + intensity * 0.2})`,
      borderColor: `rgba(${rgb},${0.18 + intensity * 0.3})`,
    };
  };

  const goPrev = () => {
    setSelected(null);
    setMonth((m) => subMonths(m, 1));
  };
  const goNext = () => {
    setSelected(null);
    setMonth((m) => addMonths(m, 1));
  };
  const nextDisabled = addMonths(month, 1) > new Date();
  const selectedData = selected ? dayMap[selected] : undefined;
  const wins = monthTrades.filter((t) => getOutcome(t) === "win").length;
  const losses = monthTrades.filter((t) => getOutcome(t) === "loss").length;

  const summary = [
    {
      label: "Net P&L",
      value: formatMoney(stats.net, true),
      icon: TrendingUp,
      tone: toneOf(stats.net, true),
    },
    {
      label: "Win rate",
      value: `${stats.winRate.toFixed(0)}%`,
      icon: Target,
      tone: stats.winRate >= 50 ? TONES.up : TONES.down,
    },
    {
      label: "Trading days",
      value: String(stats.days),
      icon: Activity,
      tone: TONES.flat,
    },
    {
      label: "Best day",
      value: formatMoney(stats.bestDay, true),
      icon: Award,
      tone: toneOf(stats.bestDay, true),
    },
  ];

  return (
    <section className="min-h-screen bg-background">
      <div className="sticky top-0 z-10 border-b border-border bg-background/85 px-4 py-4 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-center gap-3 sm:justify-start">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10">
            <CalendarDays className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold leading-tight text-foreground">
              Calendar
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              Daily P&L overview
            </p>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-5 px-3 py-5 sm:space-y-6 sm:px-6 sm:py-6">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <p className="text-center text-xs font-bold uppercase tracking-widest text-muted-foreground sm:text-left">
              Performance summary
            </p>
            <div className="flex w-full gap-1 rounded-xl border border-border bg-muted/60 p-1 sm:w-auto">
              {PERIODS.map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className="relative flex-1 rounded-lg px-3 py-1.5 text-xs font-bold sm:flex-none sm:py-1"
                >
                  {period === p && (
                    <motion.span
                      layoutId="calendar-period"
                      className="absolute inset-0 rounded-lg border border-border bg-card shadow-sm"
                      transition={{
                        type: "spring",
                        stiffness: 420,
                        damping: 34,
                      }}
                    />
                  )}
                  <span
                    className={`relative transition-colors ${
                      period === p
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {p}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            {summary.map((s, i) => (
              <motion.div
                key={s.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm sm:p-4"
              >
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${s.tone.tile}`}
                  >
                    <s.icon className={`h-3.5 w-3.5 ${s.tone.text}`} />
                  </div>
                  <p className="truncate text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    {s.label}
                  </p>
                </div>
                {loading ? (
                  <Skeleton className="mt-3 h-7 w-20" />
                ) : (
                  <p
                    className={`mt-2.5 truncate text-lg font-extrabold tabular-nums sm:text-2xl ${s.tone.text}`}
                  >
                    {s.value}
                  </p>
                )}
              </motion.div>
            ))}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm"
        >
          <div className="flex items-center justify-between px-3 py-4 sm:px-6">
            <button
              onClick={goPrev}
              aria-label="Previous month"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="text-center">
              <h2 className="text-base font-extrabold tracking-tight text-foreground sm:text-lg">
                {format(month, "MMMM yyyy")}
              </h2>
              {!loading && monthTrades.length > 0 && (
                <span
                  className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${toneOf(monthNet).tile} ${toneOf(monthNet).text}`}
                >
                  {formatMoney(monthNet, true)} this month
                </span>
              )}
            </div>
            <button
              onClick={goNext}
              disabled={nextDisabled}
              aria-label="Next month"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-background"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5 px-2 pb-1 sm:gap-2 sm:px-4">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="py-1 text-center text-[10px] font-bold uppercase tracking-widest text-muted-foreground sm:text-[11px]"
              >
                {d}
              </div>
            ))}
          </div>

          {loading ? (
            <div className="space-y-1.5 p-2 sm:space-y-2 sm:p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {Array.from({ length: 5 }).map((__, j) => (
                    <Skeleton key={j} className="h-14 rounded-xl sm:h-20" />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="p-2 pt-1 sm:p-4 sm:pt-2">
              <AnimatePresence mode="wait">
                <motion.div
                  key={monthKey}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-1.5 sm:space-y-2"
                >
                  {weeks.map((week, wi) => (
                    <div key={wi} className="grid grid-cols-5 gap-1.5 sm:gap-2">
                      {week.map((day, di) => {
                        if (!day)
                          return <div key={di} className="h-14 sm:h-20" />;
                        const key = format(day, "yyyy-MM-dd");
                        const data = dayMap[key];
                        const isSel = selected === key;
                        const isToday = key === todayKey;
                        const tone = data ? toneOf(data.pnl) : TONES.flat;
                        const base =
                          "relative flex h-14 flex-col items-center justify-center overflow-hidden rounded-xl border sm:h-20";
                        const number = (
                          <span
                            className={`absolute left-1.5 top-1 text-[9px] font-semibold sm:left-2.5 sm:top-2 sm:text-[10px] ${
                              isToday
                                ? "text-primary"
                                : data
                                  ? "text-foreground/50"
                                  : "text-muted-foreground/60"
                            }`}
                          >
                            {format(day, "d")}
                          </span>
                        );
                        const todayDot = isToday && (
                          <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary sm:right-2.5 sm:top-2.5" />
                        );

                        if (!data) {
                          return (
                            <div
                              key={di}
                              className={`${base} bg-muted/40 ${isToday ? "border-primary/50" : "border-transparent"}`}
                            >
                              {number}
                              {todayDot}
                            </div>
                          );
                        }

                        return (
                          <motion.button
                            key={di}
                            whileTap={{ scale: 0.95 }}
                            whileHover={{ y: -2 }}
                            onClick={() => setSelected(isSel ? null : key)}
                            className={`${base} cursor-pointer transition-shadow hover:shadow-md ${
                              isSel
                                ? "ring-2 ring-primary ring-offset-1 ring-offset-card"
                                : ""
                            }`}
                            style={cellColors(data)}
                          >
                            {number}
                            {todayDot}
                            <span
                              className={`mt-2 text-[11px] font-extrabold leading-none tabular-nums sm:text-base ${tone.text}`}
                            >
                              {compact(data.pnl)}
                            </span>
                            <span className="mt-0.5 text-[8px] font-medium text-muted-foreground sm:text-[9px]">
                              {data.count} trade{data.count !== 1 ? "s" : ""}
                            </span>
                          </motion.button>
                        );
                      })}
                    </div>
                  ))}
                </motion.div>
              </AnimatePresence>
            </div>
          )}

          {!loading && monthTrades.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 pb-10 pt-4">
              <CalendarDays className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">
                No trades in {format(month, "MMMM yyyy")}
              </p>
            </div>
          )}

          {!loading && monthTrades.length > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-4 text-xs sm:px-6">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span className="text-muted-foreground">
                    {wins} win{wins !== 1 ? "s" : ""}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  <span className="text-muted-foreground">
                    {losses} loss{losses !== 1 ? "es" : ""}
                  </span>
                </div>
              </div>
              <p className="hidden text-muted-foreground sm:block">
                Tap a day for its trades
              </p>
            </div>
          )}
        </motion.div>

        <AnimatePresence>
          {selected && selectedData && (
            <motion.div
              key={selected}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm"
            >
              <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-4 sm:px-6">
                <div>
                  <p className="text-sm font-bold text-foreground">
                    {format(new Date(`${selected}T12:00:00`), "EEEE, MMM d")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {selectedData.count} trade
                    {selectedData.count !== 1 ? "s" : ""}
                  </p>
                </div>
                <p
                  className={`text-lg font-extrabold tabular-nums ${toneOf(selectedData.pnl).text}`}
                >
                  {formatMoney(selectedData.pnl, true)}
                </p>
              </div>
              <div className="divide-y divide-border">
                {selectedData.trades.map((t) => {
                  const pnl = getTradePnl(t);
                  const short = t.trade_type === "short";
                  return (
                    <Link
                      key={t.id}
                      href={`/trades/${t.id}`}
                      className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50 sm:px-6"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                          {short ? (
                            <TrendingDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <TrendingUp className="h-4 w-4 text-muted-foreground" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-extrabold text-foreground">
                            {t.asset || "—"}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {t.closed_at
                              ? format(new Date(t.closed_at), "HH:mm")
                              : "—"}
                            {t.setup ? ` · ${t.setup}` : ""}
                          </p>
                        </div>
                      </div>
                      <p
                        className={`shrink-0 text-sm font-extrabold tabular-nums ${toneOf(pnl).text}`}
                      >
                        {formatMoney(pnl, true)}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
