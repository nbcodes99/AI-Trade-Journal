"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { motion } from "framer-motion";
import { format, formatDistanceToNow } from "date-fns";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  DollarSign,
  Lock,
  PenLine,
  Scale,
  Target,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildEquityCurve,
  calcAllStats,
  dayKeyInTz,
  formatMoney,
  getOutcome,
  getTradeDate,
  getTradeDayKey,
  getTradePnl,
  localTz,
  sortTrades,
  weekStartKey,
  type Trade,
} from "@/lib/tradeCalculations";

const PERIODS = ["Today", "1W", "1M", "All"] as const;
type Period = (typeof PERIODS)[number];

const RECENT_COUNT = 6;
const FORM_COUNT = 10;

const useCountUp = (target: number, duration = 900) => {
  const [value, setValue] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const still =
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !Number.isFinite(target)) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = from.current;
    const began = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - began) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = start + (target - start) * eased;
      from.current = next;
      setValue(next);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
};

const toneText = (tone: "up" | "down" | "neutral") =>
  tone === "up"
    ? "text-primary"
    : tone === "down"
      ? "text-destructive"
      : "text-foreground";

const toneTile = (tone: "up" | "down" | "neutral") =>
  tone === "up"
    ? "bg-primary/15 text-primary"
    : tone === "down"
      ? "bg-destructive/15 text-destructive"
      : "bg-muted text-muted-foreground";

function Ring({
  percent,
  size = 44,
  stroke = 5,
  tone,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  tone: "up" | "down" | "neutral";
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const color =
    tone === "down" ? "hsl(var(--destructive))" : "hsl(var(--primary))";
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="shrink-0 -rotate-90"
      aria-hidden
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="hsl(var(--muted))"
        strokeWidth={stroke}
      />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c - (clamped / 100) * c }}
        transition={{ duration: 1, ease: "easeOut", delay: 0.2 }}
      />
    </svg>
  );
}

function StatCard({
  title,
  icon: Icon,
  tone,
  loading,
  locked,
  value,
  format: fmt,
  display,
  subtitle,
  ring,
  glow,
  index,
}: {
  title: string;
  icon: any;
  tone: "up" | "down" | "neutral";
  loading: boolean;
  locked?: boolean;
  value: number;
  format: (n: number) => string;
  display?: string;
  subtitle: string;
  ring?: number;
  glow?: boolean;
  index: number;
}) {
  const animated = useCountUp(loading ? 0 : value);
  const body = (
    <>
      {glow && !locked && (
        <div
          className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${tone === "down" ? "from-destructive/10" : "from-primary/10"} to-transparent`}
        />
      )}
      <div className="relative flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground truncate">
          {title}
        </p>
        {locked ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">
            <Lock className="h-2.5 w-2.5" /> PRO
          </span>
        ) : (
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ${toneTile(tone)}`}
          >
            <Icon className="h-3.5 w-3.5" />
          </div>
        )}
      </div>
      <div className="relative mt-3 flex items-end justify-between gap-2">
        <div className="min-w-0">
          {loading ? (
            <Skeleton className="h-7 w-20" />
          ) : locked ? (
            <p className="text-xl sm:text-2xl font-extrabold tabular-nums text-muted-foreground/40 select-none blur-[3px]">
              $0,000
            </p>
          ) : (
            <p
              className={`text-xl sm:text-2xl font-extrabold tabular-nums truncate ${toneText(tone)}`}
            >
              {display ?? fmt(animated)}
            </p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground truncate">
            {locked ? "Upgrade to unlock" : subtitle}
          </p>
        </div>
        {ring !== undefined && !locked && !loading && (
          <Ring percent={ring} tone={tone} />
        )}
      </div>
    </>
  );

  const shell =
    "group relative block h-full overflow-hidden rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/30";

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.4, ease: "easeOut" }}
      whileHover={{ y: -2 }}
      className="h-full"
    >
      {locked ? (
        <Link
          href="/checkout"
          className={shell}
          aria-label={`${title} is a Pro feature`}
        >
          {body}
        </Link>
      ) : (
        <div className={shell}>{body}</div>
      )}
    </motion.div>
  );
}

const EquityTooltip = ({ active, payload }: any) => {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as {
    label: string;
    value: number;
    n: number;
  };
  return (
    <div className="rounded-xl border border-border bg-background/95 px-3 py-2 shadow-lg backdrop-blur-sm text-xs">
      <p className="text-muted-foreground">
        {point.label} · trade {point.n}
      </p>
      <p
        className={`mt-0.5 text-sm font-extrabold tabular-nums ${point.value >= 0 ? "text-primary" : "text-destructive"}`}
      >
        {formatMoney(point.value, true)}
      </p>
    </div>
  );
};

function EquityCard({
  data,
  loading,
  netPnl,
  best,
  worst,
  totalTrades,
  periodLabel,
}: {
  data: { label: string; value: number }[];
  loading: boolean;
  netPnl: number;
  best: number;
  worst: number;
  totalTrades: number;
  periodLabel: string;
}) {
  const up = netPnl >= 0;
  const color = up ? "hsl(var(--primary))" : "hsl(var(--destructive))";
  const points = useMemo(
    () => data.map((d, i) => ({ ...d, n: i + 1 })),
    [data],
  );
  const peak = points.length ? Math.max(0, ...points.map((p) => p.value)) : 0;
  const domain = useMemo<[number, number]>(() => {
    if (!points.length) return [0, 1];
    const values = points.map((p) => p.value);
    const lo = Math.min(0, ...values);
    const hi = Math.max(0, ...values);
    const pad = (hi - lo) * 0.14 || 1;
    return [lo - pad, hi + pad];
  }, [points]);
  const ticks = useMemo(() => {
    const count = points.length;
    if (count < 2) return [];
    const wanted = Math.min(5, count);
    const picks = new Set<number>();
    for (let i = 0; i < wanted; i++)
      picks.add(Math.round(1 + (i * (count - 1)) / (wanted - 1)));
    const seen = new Set<string>();
    return [...picks].filter((n) => {
      const label = points[n - 1]?.label ?? "";
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [points]);
  const animatedNet = useCountUp(loading ? 0 : netPnl);
  const ready = !loading && points.length >= 2;
  const gradientId = up ? "equityFillUp" : "equityFillDown";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25, duration: 0.45 }}
      className="overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">Equity curve</p>
          <p className="mt-0.5 text-xs text-muted-foreground truncate">
            {periodLabel} · {totalTrades}{" "}
            {totalTrades === 1 ? "trade" : "trades"}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p
            className={`text-xl sm:text-2xl font-extrabold tabular-nums ${up ? "text-primary" : "text-destructive"}`}
          >
            {loading ? "—" : formatMoney(animatedNet, true)}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Net P&L
          </p>
        </div>
      </div>

      <div
        className="mt-3 h-[210px] w-full sm:h-[280px]"
        role="img"
        aria-label="Equity curve chart"
      >
        {loading ? (
          <Skeleton className="mx-4 h-[180px] sm:mx-6 sm:h-[250px]" />
        ) : !ready ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted">
              <TrendingUp className="h-5 w-5 text-muted-foreground/60" />
            </div>
            <p className="text-sm font-medium text-foreground">
              Your curve starts here
            </p>
            <p className="text-xs text-muted-foreground">
              Close two or more trades in this period to see it.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={points}
              margin={{ top: 10, right: 12, left: 12, bottom: 0 }}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    style={{ stopColor: color, stopOpacity: 0.32 }}
                  />
                  <stop
                    offset="100%"
                    style={{ stopColor: color, stopOpacity: 0 }}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="hsl(var(--border))"
                strokeOpacity={0.5}
                strokeDasharray="3 6"
              />
              <XAxis
                dataKey="n"
                type="number"
                domain={["dataMin", "dataMax"]}
                ticks={ticks}
                tickFormatter={(n: number) => points[n - 1]?.label ?? ""}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                padding={{ left: 14, right: 14 }}
              />
              <YAxis hide domain={domain} />
              <ReferenceLine
                y={0}
                stroke="hsl(var(--muted-foreground))"
                strokeOpacity={0.4}
                strokeDasharray="4 4"
              />
              <Tooltip
                content={<EquityTooltip />}
                cursor={{
                  stroke: color,
                  strokeOpacity: 0.5,
                  strokeWidth: 1,
                  strokeDasharray: "4 4",
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={color}
                strokeWidth={2.5}
                fill={`url(#${gradientId})`}
                dot={false}
                activeDot={{
                  r: 5,
                  fill: color,
                  stroke: "hsl(var(--card))",
                  strokeWidth: 2,
                }}
                animationDuration={1100}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="grid grid-cols-3 divide-x divide-border/60 border-t border-border/60">
        {[
          {
            label: "Best trade",
            value: formatMoney(best, true),
            tone: best > 0 ? "text-primary" : "text-muted-foreground",
          },
          {
            label: "Worst trade",
            value: formatMoney(worst, true),
            tone: worst < 0 ? "text-destructive" : "text-muted-foreground",
          },
          {
            label: "Peak equity",
            value: formatMoney(peak, true),
            tone: peak > 0 ? "text-foreground" : "text-muted-foreground",
          },
        ].map((s) => (
          <div
            key={s.label}
            className="flex flex-col items-center justify-center gap-1 px-2 py-3.5"
          >
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              {s.label}
            </p>
            <p className={`text-sm font-extrabold tabular-nums ${s.tone}`}>
              {loading ? "—" : s.value}
            </p>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

function RecentTrades({
  trades,
  loading,
}: {
  trades: Trade[];
  loading: boolean;
}) {
  const maxAbs = useMemo(
    () => Math.max(1, ...trades.map((t) => Math.abs(getTradePnl(t)))),
    [trades],
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.32, duration: 0.45 }}
      className="overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div>
          <p className="text-sm font-bold text-foreground">Recent trades</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Your latest closed trades
          </p>
        </div>
        <Link href="/trades">
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
            View all <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>

      <div className="divide-y divide-border/50 border-t border-border/50">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 px-4 py-3.5 sm:px-6"
            >
              <Skeleton className="h-10 w-10 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-4 w-16" />
            </div>
          ))
        ) : trades.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <BookOpen className="h-6 w-6 text-muted-foreground/40" />
            </div>
            <p className="text-sm font-medium text-foreground">No trades yet</p>
            <Link href="/journal">
              <Button size="sm" className="h-8 gap-2 text-xs">
                <BookOpen className="h-3.5 w-3.5" /> Log your first trade
              </Button>
            </Link>
          </div>
        ) : (
          trades.map((trade, i) => {
            const pnl = getTradePnl(trade);
            const outcome = getOutcome(trade);
            const long = trade.trade_type === "long";
            const setup = (trade as any).setup || (trade as any).strategy;
            const barTone =
              pnl > 0
                ? "bg-primary"
                : pnl < 0
                  ? "bg-destructive"
                  : "bg-muted-foreground";
            return (
              <motion.div
                key={trade.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.4 + i * 0.05, duration: 0.3 }}
              >
                <Link
                  href={`/trades/${trade.id}`}
                  className="group relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30 sm:px-6"
                >
                  <span
                    className={`absolute inset-y-2.5 left-0 w-0.5 rounded-full opacity-0 transition-opacity group-hover:opacity-100 ${barTone}`}
                  />
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      trade.trade_type
                        ? long
                          ? "bg-primary/10 text-primary"
                          : "bg-destructive/10 text-destructive"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {trade.trade_type ? (
                      long ? (
                        <TrendingUp className="h-4 w-4" />
                      ) : (
                        <TrendingDown className="h-4 w-4" />
                      )
                    ) : (
                      <Activity className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-extrabold text-foreground">
                        {trade.asset || "Trade"}
                      </p>
                      {trade.trade_type && (
                        <span className="hidden rounded-md bg-muted px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-muted-foreground sm:inline">
                          {trade.trade_type}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {format(getTradeDate(trade), "MMM d, yyyy")}
                      {setup ? ` · ${setup}` : ""}
                    </p>
                  </div>

                  <div className="hidden w-28 md:block" aria-hidden>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <motion.div
                        className={`h-full rounded-full ${barTone}`}
                        initial={{ width: 0 }}
                        animate={{
                          width: `${Math.max(6, (Math.abs(pnl) / maxAbs) * 100)}%`,
                        }}
                        transition={{
                          delay: 0.5 + i * 0.05,
                          duration: 0.7,
                          ease: "easeOut",
                        }}
                      />
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`text-sm font-extrabold tabular-nums ${
                        pnl > 0
                          ? "text-primary"
                          : pnl < 0
                            ? "text-destructive"
                            : "text-muted-foreground"
                      }`}
                    >
                      {formatMoney(pnl, true)}
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      {outcome}
                    </p>
                  </div>
                  <ChevronRight className="hidden h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground sm:block" />
                </Link>
              </motion.div>
            );
          })
        )}
      </div>
    </motion.div>
  );
}

function JournalProgress({
  trades,
  loading,
}: {
  trades: Trade[];
  loading: boolean;
}) {
  const { total, pending, next } = useMemo(() => {
    const groups = new Map<string, { pending: boolean; trade: Trade }>();
    sortTrades(trades)
      .reverse()
      .forEach((t) => {
        const key = ((t as any).journal_group_id as string | null) || t.id;
        const incomplete = (t as any).journal_status === "incomplete";
        const known = groups.get(key);
        if (!known) groups.set(key, { pending: incomplete, trade: t });
        else if (incomplete && !known.pending)
          groups.set(key, { pending: true, trade: t });
      });
    const list = [...groups.values()];
    const waiting = list.filter((g) => g.pending);
    return {
      total: list.length,
      pending: waiting.length,
      next: waiting[0]?.trade ?? null,
    };
  }, [trades]);

  const done = total - pending;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const allDone = total > 0 && pending === 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.38, duration: 0.45 }}
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-foreground">Journal progress</p>
        {allDone && <CheckCircle2 className="h-4 w-4 text-primary" />}
      </div>

      {loading ? (
        <Skeleton className="mt-4 h-[72px] w-full" />
      ) : total === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Trades you log or sync will show up here so you can see how much of
          your journal is done.
        </p>
      ) : (
        <div className="mt-4 flex items-center gap-4">
          <div className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
            <Ring percent={percent} size={72} stroke={7} tone="up" />
            <span className="absolute text-sm font-extrabold tabular-nums text-foreground">
              {percent}%
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {allDone
                ? "All journals complete"
                : `${pending} ${pending === 1 ? "trade needs" : "trades need"} a journal`}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {done} of {total} journaled
            </p>
            {next && (
              <Link
                href={`/trades/${next.id}`}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
              >
                <PenLine className="h-3 w-3" /> Journal the latest{" "}
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}

function RecentForm({
  trades,
  loading,
}: {
  trades: Trade[];
  loading: boolean;
}) {
  const last = useMemo(() => sortTrades(trades).slice(-FORM_COUNT), [trades]);
  const outcomes = last.map((t) => getOutcome(t));
  const net = last.reduce((a, t) => a + getTradePnl(t), 0);
  const streak = useMemo(() => {
    if (!outcomes.length) return { kind: "none" as const, count: 0 };
    const tail = outcomes[outcomes.length - 1];
    if (tail === "breakeven") return { kind: "none" as const, count: 0 };
    let n = 0;
    for (let i = outcomes.length - 1; i >= 0 && outcomes[i] === tail; i--) n++;
    return { kind: tail as "win" | "loss", count: n };
  }, [outcomes]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.44, duration: 0.45 }}
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-foreground">Recent form</p>
        {!loading && last.length > 0 && (
          <p
            className={`text-xs font-extrabold tabular-nums ${net >= 0 ? "text-primary" : "text-destructive"}`}
          >
            {formatMoney(net, true)}
          </p>
        )}
      </div>

      {loading ? (
        <Skeleton className="mt-4 h-10 w-full" />
      ) : last.length === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Your last 10 results will line up here.
        </p>
      ) : (
        <>
          <div
            className="mt-4 flex flex-wrap gap-1.5"
            aria-label="Last results"
          >
            {outcomes.map((o, i) => (
              <motion.span
                key={i}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  delay: 0.5 + i * 0.04,
                  type: "spring",
                  stiffness: 400,
                  damping: 20,
                }}
                className={`flex h-7 w-7 items-center justify-center rounded-lg text-[10px] font-extrabold ${
                  o === "win"
                    ? "bg-primary/20 text-primary"
                    : o === "loss"
                      ? "bg-destructive/20 text-destructive"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {o === "win" ? "W" : o === "loss" ? "L" : "B"}
              </motion.span>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {streak.kind === "none"
              ? `Last ${last.length} trades`
              : `${streak.count} ${streak.kind === "win" ? (streak.count === 1 ? "win" : "wins") : streak.count === 1 ? "loss" : "losses"} in a row`}
          </p>
        </>
      )}
    </motion.div>
  );
}

export default function Dashboard() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const tz = useMemo(() => localTz(), []);

  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPro, setIsPro] = useState(false);
  const [userName, setUserName] = useState<string | null>(null);
  const [balance, setBalance] = useState(0);
  const [period, setPeriod] = useState<Period>("All");
  const [sync, setSync] = useState<{
    at: string | null;
    busy: boolean;
    linked: boolean;
  }>({ at: null, busy: false, linked: false });

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }

    const fetchAll = async () => {
      const [tradesRes, profileRes, connRes] = await Promise.all([
        supabase.from("trades").select("*").eq("user_id", userId),
        supabase
          .from("profiles")
          .select("plan, full_name")
          .eq("id", userId)
          .single(),
        supabase
          .from("broker_connections")
          .select("account_balance, last_synced_at, sync_status")
          .eq("user_id", userId)
          .eq("is_active", true),
      ]);
      setTrades((tradesRes.data || []) as Trade[]);
      setIsPro(profileRes.data?.plan === "pro");
      setUserName(
        profileRes.data?.full_name ||
          session?.user?.user_metadata?.full_name ||
          null,
      );
      const conns = (connRes.data || []) as any[];
      setBalance(
        conns.reduce((a, c) => a + (Number(c.account_balance) || 0), 0),
      );
      const stamps = conns
        .map((c) => c.last_synced_at)
        .filter(Boolean) as string[];
      setSync({
        at: stamps.length ? stamps.sort().reverse()[0] : null,
        busy: conns.some(
          (c) => c.sync_status === "deploying" || c.sync_status === "syncing",
        ),
        linked: conns.length > 0,
      });
      setLoading(false);
    };

    fetchAll();
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchAll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId]);

  const today = useMemo(() => dayKeyInTz(new Date(), tz), [tz]);

  const filteredTrades = useMemo(() => {
    if (period === "All") return trades;
    const weekStart = weekStartKey(today);
    return trades.filter((t) => {
      const k = getTradeDayKey(t, tz);
      if (period === "Today") return k === today;
      if (period === "1W") return k >= weekStart && k <= today;
      return k.slice(0, 7) === today.slice(0, 7);
    });
  }, [trades, period, tz, today]);

  const stats = useMemo(
    () => calcAllStats(filteredTrades, balance),
    [filteredTrades, balance],
  );
  const equityData = useMemo(
    () => buildEquityCurve(filteredTrades),
    [filteredTrades],
  );
  const recentTrades = useMemo(
    () => sortTrades(trades).reverse().slice(0, RECENT_COUNT),
    [trades],
  );

  const week = useMemo(() => {
    const start = weekStartKey(today);
    const list = trades.filter((t) => {
      const k = getTradeDayKey(t, tz);
      return k >= start && k <= today;
    });
    return {
      count: list.length,
      pnl: list.reduce((a, t) => a + getTradePnl(t), 0),
    };
  }, [trades, tz, today]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const headline = loading
    ? ""
    : week.count === 0
      ? "No trades yet this week."
      : `You're ${week.pnl >= 0 ? "up" : "down"} ${formatMoney(Math.abs(week.pnl))} this week across ${week.count} ${week.count === 1 ? "trade" : "trades"}.`;

  const pnlTone =
    stats.netPnl > 0 ? "up" : stats.netPnl < 0 ? "down" : "neutral";
  const infinite = (n: number) => !Number.isFinite(n);

  return (
    <section className="relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.07),transparent_65%)]" />

      <div className="sticky top-0 z-10 border-b border-border bg-background/80 px-4 py-3 backdrop-blur-sm sm:px-6 sm:py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-center md:text-left text-2xl font-bold text-foreground sm:text-2xl">
              {greeting}
              {userName ? `, ${userName.split(" ")[0]}` : ""} 👋
            </h1>
            <p className="mt-2 md:mt-0.5 truncate text-xs text-muted-foreground text-center md:text-left">
              {headline || format(new Date(), "EEEE, MMMM d")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {sync.linked && (
              <div className="hidden items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-xs text-muted-foreground md:flex">
                <span className="relative flex h-2 w-2">
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${sync.busy ? "bg-amber-500" : "bg-primary"}`}
                  />
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${sync.busy ? "bg-amber-500" : "bg-primary"}`}
                  />
                </span>
                {sync.busy
                  ? "Syncing your broker"
                  : sync.at
                    ? `Synced ${formatDistanceToNow(new Date(sync.at), { addSuffix: true })}`
                    : "Waiting for first sync"}
              </div>
            )}
            <Link href="/journal" className="hidden sm:block">
              <Button size="sm" className="gap-2 font-semibold">
                <BookOpen className="h-4 w-4" /> Log Trade
              </Button>
            </Link>
          </div>
        </div>
      </div>

      <div className="relative mx-auto max-w-7xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-6">
        <div
          className="flex w-full gap-1 rounded-xl border border-border bg-muted/40 p-1 sm:inline-flex sm:w-auto"
          role="tablist"
          aria-label="Period"
        >
          {PERIODS.map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={period === p}
              onClick={() => setPeriod(p)}
              className={`relative flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors sm:flex-none sm:px-4 sm:text-xs ${
                period === p
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {period === p && (
                <motion.span
                  layoutId="period-pill"
                  className="absolute inset-0 rounded-lg bg-background shadow-sm"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative">{p}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-5">
          <StatCard
            index={0}
            title="Total trades"
            icon={Activity}
            tone="neutral"
            loading={loading}
            value={stats.totalTrades}
            format={(n) => String(Math.round(n))}
            subtitle={`${stats.wins}W · ${stats.losses}L${stats.breakeven ? ` · ${stats.breakeven}BE` : ""}`}
          />
          <StatCard
            index={1}
            title="Win rate"
            icon={Target}
            tone={
              stats.totalTrades === 0
                ? "neutral"
                : stats.winRate >= 50
                  ? "up"
                  : "down"
            }
            loading={loading}
            value={stats.winRate}
            format={(n) => `${n.toFixed(1)}%`}
            subtitle="Of all trades"
            ring={stats.winRate}
          />
          <StatCard
            index={2}
            title="Net P&L"
            icon={DollarSign}
            tone={pnlTone}
            loading={loading}
            value={stats.netPnl}
            format={(n) => formatMoney(n, true)}
            subtitle="All accounts"
            glow
          />
          <StatCard
            index={3}
            title="Expectancy"
            icon={TrendingUp}
            tone={
              stats.expectancy > 0
                ? "up"
                : stats.expectancy < 0
                  ? "down"
                  : "neutral"
            }
            loading={loading}
            locked={!isPro}
            value={stats.expectancy}
            format={(n) => formatMoney(n, true)}
            subtitle="Average P&L per trade"
          />
          <StatCard
            index={4}
            title="Profit factor"
            icon={Scale}
            tone={
              stats.totalTrades === 0
                ? "neutral"
                : infinite(stats.profitFactor) || stats.profitFactor >= 1
                  ? "up"
                  : "down"
            }
            loading={loading}
            locked={!isPro}
            value={stats.profitFactor}
            format={(n) => n.toFixed(2)}
            display={infinite(stats.profitFactor) ? "∞" : undefined}
            subtitle="Gross win ÷ gross loss"
          />
          {/* <StatCard
            index={5}
            title="Max drawdown"
            icon={AlertTriangle}
            tone={stats.maxDrawdown.amount > 0 ? "down" : "neutral"}
            loading={loading}
            locked={!isPro}
            value={stats.maxDrawdown.amount}
            format={(n) => (n > 0.005 ? `-${formatMoney(n)}` : "$0.00")}
            subtitle={
              stats.maxDrawdown.pct !== null
                ? `${stats.maxDrawdown.pct.toFixed(2)}% of account peak`
                : "Peak to trough"
            }
          /> */}
        </div>

        {!isPro && !loading && (
          <Link
            href="/checkout"
            className="flex items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 transition-colors hover:bg-primary/10"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15">
                <Zap className="h-4 w-4 text-primary" />
              </div>
              <p className="truncate text-xs text-muted-foreground sm:text-sm">
                <span className="font-semibold text-foreground">
                  Unlock Pro.
                </span>{" "}
                Expectancy, profit factor and drawdown.
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
              Upgrade <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        )}

        <EquityCard
          data={equityData}
          loading={loading}
          netPnl={stats.netPnl}
          best={stats.bestTrade}
          worst={stats.worstTrade}
          totalTrades={stats.totalTrades}
          periodLabel={period}
        />

        <div className="grid gap-5 sm:gap-6 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <RecentTrades trades={recentTrades} loading={loading} />
          </div>
          <div className="grid min-w-0 content-start gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-1">
            <JournalProgress trades={trades} loading={loading} />
            <RecentForm trades={trades} loading={loading} />
          </div>
        </div>
      </div>
    </section>
  );
}
