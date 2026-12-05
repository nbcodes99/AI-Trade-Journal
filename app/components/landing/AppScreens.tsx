"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Bell,
  Brain,
  Calculator,
  CalendarDays,
  Check,
  CheckCircle2,
  Link2,
  Plug,
  RefreshCw,
  Search,
  Shield,
  Target,
  TrendingUp,
  Zap,
  BookOpen,
  ListChecks,
} from "lucide-react";

const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } } };
const rise = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } };

const NAV = ["Dashboard", "Trades", "Insights", "Journal"];

export function LogoMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <span className={`flex items-center justify-center rounded-lg bg-primary text-primary-foreground ${className}`}>
      <TrendingUp className="h-[55%] w-[55%]" strokeWidth={2.6} />
    </span>
  );
}

export function AppWindow({ url, nav, children }: { url: string; nav?: string; children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-primary/10">
      <div className="flex items-center gap-3 border-b border-border bg-muted/60 px-4 py-2.5">
        <div className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-destructive/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-primary/70" />
        </div>
        <div className="mx-auto flex h-6 w-full max-w-[220px] items-center justify-center rounded-md bg-background/80 text-[10px] font-medium text-muted-foreground">
          {url}
        </div>
        <div className="hidden w-10 sm:block" />
      </div>
      <div className="flex items-center justify-between border-b border-border bg-card px-4 py-2">
        <div className="flex items-center gap-2">
          <LogoMark className="h-5 w-5" />
          <span className="text-xs font-extrabold tracking-tight text-foreground">Glint</span>
        </div>
        <nav className="hidden gap-1 sm:flex">
          {NAV.map((n) => (
            <span
              key={n}
              className={`rounded-md px-2.5 py-1 text-[10px] font-semibold ${
                n === nav ? "bg-primary/10 text-primary" : "text-muted-foreground"
              }`}
            >
              {n}
            </span>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Bell className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">
            G
          </span>
        </div>
      </div>
      <div className="relative h-[440px] overflow-hidden bg-background p-3 sm:h-[500px] sm:p-4">
        {children}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background via-background/80 to-transparent" />
        <span className="absolute bottom-3 right-3 rounded-full border border-border bg-card/90 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground backdrop-blur">
          Sample data
        </span>
      </div>
    </div>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3">
      {children}
    </motion.div>
  );
}

function Title({ icon: Icon, title, sub, right }: { icon: typeof Brain; title: string; sub: string; right?: ReactNode }) {
  return (
    <motion.div variants={rise} className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10">
          <Icon className="h-4 w-4 text-primary" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold leading-tight text-foreground">{title}</p>
          <p className="truncate text-[11px] text-muted-foreground">{sub}</p>
        </div>
      </div>
      {right}
    </motion.div>
  );
}

const B = ({ children }: { children: ReactNode }) => <b className="font-extrabold text-foreground">{children}</b>;

type Tone = "high" | "warn" | "good";
const TONE: Record<Tone, { box: string; tag: string; icon: string; label: string }> = {
  high: { box: "border-destructive/30 bg-destructive/10", tag: "border-destructive/30 bg-destructive/10 text-destructive", icon: "text-destructive", label: "High impact" },
  warn: { box: "border-amber-500/30 bg-amber-500/10", tag: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400", icon: "text-amber-600 dark:text-amber-400", label: "Warning" },
  good: { box: "border-primary/25 bg-primary/5", tag: "border-primary/30 bg-primary/10 text-primary", icon: "text-primary", label: "All good" },
};

function Note({ tone, icon: Icon, title, children }: { tone: Tone; icon: typeof Brain; title: string; children: ReactNode }) {
  const t = TONE[tone];
  return (
    <motion.div variants={rise} className={`rounded-xl border p-3 ${t.box}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className={`h-3.5 w-3.5 shrink-0 ${t.icon}`} />
          <p className="truncate text-xs font-bold text-foreground">{title}</p>
        </div>
        <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${t.tag}`}>{t.label}</span>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{children}</p>
    </motion.div>
  );
}

function Ring({ value }: { value: number }) {
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0 -rotate-90">
      <circle cx="32" cy="32" r="26" fill="none" strokeWidth="6" className="stroke-muted" />
      <motion.circle
        cx="32"
        cy="32"
        r="26"
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        className="stroke-primary"
        initial={{ pathLength: 0 } as any}
        animate={{ pathLength: value / 100 } as any}
        transition={{ duration: 1.2, ease: "easeOut", delay: 0.2 }}
      />
    </svg>
  );
}

export function InsightsScreen() {
  const mistakes = [
    { label: "Entering before confirmation", n: 9 },
    { label: "Moving my stop loss", n: 6 },
    { label: "Taking a trade outside my plan", n: 4 },
  ];
  const plan = [
    { t: "Stop entering prematurely", g: "Goal: 3 or fewer a month" },
    { t: "Pause after a loss", g: "Goal: wait 30 minutes" },
    { t: "Respect your daily limit", g: "Goal: never above 3 trades" },
  ];
  return (
    <Screen>
      <Title icon={Brain} title="AI Insights" sub="Last 30 days · 42 trades" />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-3">
          <motion.div variants={rise} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
            <div className="relative">
              <Ring value={72} />
              <span className="absolute inset-0 flex items-center justify-center text-lg font-extrabold text-foreground">72</span>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Trader health</p>
              <p className="text-sm font-extrabold text-foreground">Getting steadier</p>
              <p className="text-[11px] font-semibold text-primary">+4 vs last period</p>
            </div>
          </motion.div>
          <motion.div variants={rise} className="rounded-xl border border-border bg-card p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Your most repeated mistakes</p>
            <div className="space-y-2.5">
              {mistakes.map((m) => (
                <div key={m.label}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="truncate text-[11px] font-semibold text-foreground">{m.label}</p>
                    <span className="shrink-0 rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] font-bold text-destructive">{m.n}x</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <motion.div
                      className="h-full rounded-full bg-destructive/70"
                      initial={{ width: 0 }}
                      animate={{ width: `${(m.n / 9) * 100}%` }}
                      transition={{ duration: 0.8, delay: 0.3 }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
          <motion.div variants={rise} className="rounded-xl border border-border bg-card p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Improvement plan</p>
            <div className="space-y-2">
              {plan.map((p, i) => (
                <div key={p.t} className="flex items-start gap-2.5">
                  <span className="text-[11px] font-extrabold text-primary">0{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold leading-tight text-foreground">{p.t}</p>
                    <p className="text-[10px] text-muted-foreground">{p.g}</p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
        <div className="space-y-3">
          <Note tone="high" icon={Zap} title="Revenge trading">
            After a loss, your next trade loses <B>67%</B> of the time against <B>33%</B> otherwise. You re-enter a median <B>1.3 hours</B> later.
          </Note>
          <Note tone="warn" icon={Target} title="Overtrading">
            You went over your <B>3-trade</B> limit on <B>3 of 23</B> trading days. Those days averaged <B>$115</B> less.
          </Note>
          <Note tone="warn" icon={Activity} title="Early exits">
            <B>12</B> of your <B>33</B> winning trades closed before reaching <B>60%</B> of the take profit.
          </Note>
          <Note tone="good" icon={CheckCircle2} title="Looking good">
            No emotion is costing you money right now. <B>Confident</B> is your strongest state.
          </Note>
        </div>
      </div>
    </Screen>
  );
}

type Status = "safe" | "warning" | "breach";
const BAR: Record<Status, string> = { safe: "bg-primary", warning: "bg-amber-500", breach: "bg-destructive" };

export function RiskScreen() {
  const meters: { label: string; used: string; pct: number; status: Status }[] = [
    { label: "Daily loss", used: "1.8% of 3%", pct: 60, status: "safe" },
    { label: "Weekly drawdown", used: "3.1% of 6%", pct: 52, status: "safe" },
    { label: "Trades today", used: "4 of 5", pct: 80, status: "warning" },
    { label: "Losses in a row", used: "2 of 3", pct: 66, status: "safe" },
  ];
  const rules = [
    { l: "Max risk per trade", v: "1%" },
    { l: "Max daily loss", v: "3%" },
    { l: "Max weekly drawdown", v: "6%" },
    { l: "Max trades a day", v: "5" },
    { l: "Minimum R:R", v: "1.5:1" },
    { l: "Max position size", v: "10%" },
  ];
  return (
    <Screen>
      <Title
        icon={Shield}
        title="Risk Manager"
        sub="Your limits, tracked live"
        right={<span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">PRO</span>}
      />
      <motion.div variants={rise} className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 p-3 sm:grid-cols-4">
          {meters.map((m) => (
            <div key={m.label}>
              <div className="mb-1 flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${BAR[m.status]}`} />
                <p className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{m.label}</p>
              </div>
              <p className="mb-1.5 text-xs font-extrabold text-foreground">{m.used}</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <motion.div
                  className={`h-full rounded-full ${BAR[m.status]}`}
                  initial={{ width: 0 }}
                  animate={{ width: `${m.pct}%` }}
                  transition={{ duration: 0.9, delay: 0.25 }}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2.5 border-t border-amber-500/30 bg-amber-500/10 px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-[11px] font-semibold text-foreground">You're approaching one or more risk limits. Reduce size or stop trading soon.</p>
        </div>
      </motion.div>
      <motion.div variants={rise} className="flex w-full gap-1 rounded-xl border border-border bg-muted/50 p-1 sm:w-fit">
        {[
          { l: "Rules", i: Shield, on: true },
          { l: "Calculator", i: Calculator, on: false },
          { l: "Checklist", i: ListChecks, on: false },
        ].map((t) => (
          <span
            key={t.l}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold sm:flex-none ${
              t.on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            <t.i className="hidden h-3.5 w-3.5 sm:block" />
            {t.l}
          </span>
        ))}
      </motion.div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {rules.map((r) => (
          <motion.div key={r.l} variants={rise} className="rounded-xl border border-border bg-card p-3">
            <p className="text-lg font-extrabold leading-none text-primary">{r.v}</p>
            <p className="mt-1.5 text-[11px] font-semibold leading-tight text-foreground">{r.l}</p>
          </motion.div>
        ))}
      </div>
    </Screen>
  );
}

const CAL: { d: number; pnl?: number; n?: number }[][] = [
  [{ d: 2 }, { d: 3 }, { d: 4, pnl: -11, n: 1 }, { d: 5 }, { d: 6, pnl: 84, n: 2 }],
  [{ d: 9, pnl: 210, n: 3 }, { d: 10, pnl: -45, n: 1 }, { d: 11, pnl: 132, n: 2 }, { d: 12, pnl: -78, n: 2 }, { d: 13, pnl: 96, n: 1 }],
  [{ d: 16, pnl: 305, n: 3 }, { d: 17, pnl: 58, n: 1 }, { d: 18, pnl: -120, n: 4 }, { d: 19, pnl: 214, n: 2 }, { d: 20 }],
  [{ d: 23, pnl: 71, n: 1 }, { d: 24, pnl: 188, n: 2 }, { d: 25, pnl: -36, n: 1 }, { d: 26, pnl: 142, n: 2 }, { d: 27 }],
];

const compact = (n: number) => `${n >= 0 ? "+" : "-"}$${Math.abs(n)}`;

export function CalendarScreen() {
  const stats = [
    { l: "Net P&L", v: "+$1,240", c: "text-primary" },
    { l: "Win rate", v: "58%", c: "text-primary" },
    { l: "Trading days", v: "17", c: "text-foreground" },
    { l: "Best day", v: "+$305", c: "text-primary" },
  ];
  return (
    <Screen>
      <Title icon={CalendarDays} title="Calendar" sub="Daily P&L overview" />
      <div className="grid grid-cols-4 gap-2">
        {stats.map((s) => (
          <motion.div key={s.l} variants={rise} className="min-w-0 rounded-xl border border-border bg-card p-2.5">
            <p className="truncate text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{s.l}</p>
            <p className={`mt-1 truncate text-xs font-extrabold sm:text-sm ${s.c}`}>{s.v}</p>
          </motion.div>
        ))}
      </div>
      <motion.div variants={rise} className="rounded-xl border border-border bg-card p-2.5 sm:p-3">
        <div className="mb-2.5 flex items-center justify-between">
          <p className="text-xs font-extrabold text-foreground">November</p>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">+$1,240 this month</span>
        </div>
        <div className="mb-1 grid grid-cols-5 gap-1.5">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
            <p key={d} className="text-center text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{d}</p>
          ))}
        </div>
        <div className="space-y-1.5">
          {CAL.map((w, wi) => (
            <div key={wi} className="grid grid-cols-5 gap-1.5">
              {w.map((c, ci) => {
                if (c.pnl === undefined) {
                  return (
                    <div key={ci} className="relative h-11 rounded-lg bg-muted/50 sm:h-14">
                      <span className="absolute left-1.5 top-1 text-[8px] font-semibold text-muted-foreground/70">{c.d}</span>
                    </div>
                  );
                }
                const up = c.pnl >= 0;
                const rgb = up ? "16,185,129" : "239,68,68";
                const a = 0.08 + Math.min(Math.abs(c.pnl) / 305, 1) * 0.2;
                return (
                  <motion.div
                    key={ci}
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.15 + (wi * 5 + ci) * 0.025 }}
                    className="relative flex h-11 flex-col items-center justify-center rounded-lg border sm:h-14"
                    style={{ backgroundColor: `rgba(${rgb},${a})`, borderColor: `rgba(${rgb},${a + 0.12})` }}
                  >
                    <span className="absolute left-1.5 top-1 text-[8px] font-semibold text-foreground/50">{c.d}</span>
                    <span className={`mt-1.5 text-[10px] font-extrabold tabular-nums sm:text-xs ${up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                      {compact(c.pnl)}
                    </span>
                    <span className="hidden text-[8px] text-muted-foreground sm:block">{c.n} trade{c.n === 1 ? "" : "s"}</span>
                  </motion.div>
                );
              })}
            </div>
          ))}
        </div>
      </motion.div>
    </Screen>
  );
}

const TRADES = [
  { a: "XAUUSD", t: "Long", s: "H4 order block", e: "Confident", en: "2318.40", ex: "2336.10", w: true, r: "+2.41%" },
  { a: "EURUSD", t: "Short", s: "London sweep", e: "Calm", en: "1.0842", ex: "1.0811", w: true, r: "+1.12%" },
  { a: "GBPJPY", t: "Long", s: "Breakout retest", e: "Impatient", en: "191.20", ex: "190.85", w: false, r: "-0.74%" },
  { a: "NAS100", t: "Long", s: "NY open reversal", e: "FOMO", en: "20110", ex: "20064", w: false, r: "-1.05%" },
  { a: "XAUUSD", t: "Short", s: "H4 order block", e: "Calm", en: "2341.00", ex: "2322.60", w: true, r: "+1.86%" },
  { a: "GBPUSD", t: "Long", s: "Breakout retest", e: "Confident", en: "1.2710", ex: "1.2742", w: true, r: "+0.96%" },
];

export function TradesScreen() {
  const cols = "grid-cols-[1.1fr_0.7fr_0.8fr_0.9fr] sm:grid-cols-[1fr_0.7fr_1.3fr_0.9fr_0.9fr_0.9fr_0.7fr_0.7fr]";
  return (
    <Screen>
      <Title
        icon={BookOpen}
        title="Trade Journal"
        sub="42 trades"
        right={<span className="rounded-lg bg-primary px-2.5 py-1 text-[10px] font-bold text-primary-foreground">+ Log trade</span>}
      />
      <motion.div variants={rise} className="flex flex-wrap items-center gap-2">
        <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate text-[11px] text-muted-foreground">Search by asset, setup, emotion...</span>
        </div>
        <span className="hidden h-8 items-center rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground sm:flex">All results</span>
        <span className="hidden h-8 items-center rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground sm:flex">All types</span>
      </motion.div>
      <motion.div variants={rise} className="overflow-hidden rounded-xl border border-border bg-card">
        <div className={`grid ${cols} gap-2 border-b border-border bg-muted/50 px-3 py-2`}>
          {["Asset", "Type", "Setup", "Emotion", "Entry", "Exit", "Result", "ROI"].map((h, i) => (
            <p
              key={h}
              className={`truncate text-[9px] font-bold uppercase tracking-wider text-muted-foreground ${
                [2, 4, 5].includes(i) ? "hidden sm:block" : i === 3 ? "hidden sm:block" : i === 6 ? "hidden sm:block" : ""
              } ${i === 7 ? "text-right sm:text-left" : ""}`}
            >
              {h}
            </p>
          ))}
        </div>
        {TRADES.map((r, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.18 + i * 0.05 }}
            className={`grid ${cols} items-center gap-2 border-b border-border/60 px-3 py-2.5 last:border-b-0`}
          >
            <p className="truncate text-[11px] font-extrabold text-foreground">{r.a}</p>
            <p className={`text-[10px] font-bold ${r.t === "Long" ? "text-primary" : "text-destructive"}`}>{r.t}</p>
            <p className="hidden truncate text-[11px] text-muted-foreground sm:block">{r.s}</p>
            <p className="truncate text-[11px] text-muted-foreground">{r.e}</p>
            <p className="hidden text-[11px] tabular-nums text-muted-foreground sm:block">{r.en}</p>
            <p className="hidden text-[11px] tabular-nums text-muted-foreground sm:block">{r.ex}</p>
            <span
              className={`hidden w-fit rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase sm:block ${
                r.w ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"
              }`}
            >
              {r.w ? "Win" : "Loss"}
            </span>
            <p className={`text-right text-[11px] font-extrabold tabular-nums sm:text-left ${r.w ? "text-primary" : "text-destructive"}`}>{r.r}</p>
          </motion.div>
        ))}
      </motion.div>
    </Screen>
  );
}

const EMOTIONS = ["Confident", "Calm", "Excited", "Fearful", "Anxious", "Greedy", "Impatient", "Frustrated", "Unsure", "FOMO"];

export function JournalScreen() {
  const picked = ["Confident", "Impatient"];
  return (
    <Screen>
      <Title icon={BookOpen} title="Journal this trade" sub="XAUUSD · Long · +$184.20" />
      <motion.div variants={rise} className="flex gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <motion.div
              className="h-full rounded-full bg-primary"
              initial={{ width: 0 }}
              animate={{ width: i < 2 ? "100%" : "0%" }}
              transition={{ duration: 0.6, delay: 0.2 + i * 0.1 }}
            />
          </div>
        ))}
      </motion.div>
      <motion.div variants={rise} className="rounded-xl border border-border bg-card p-3.5 sm:p-4">
        <p className="text-[10px] font-bold uppercase tracking-widest text-primary">Step 2 of 4</p>
        <h4 className="mt-1 text-base font-extrabold tracking-tight text-foreground">What was your mindset?</h4>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Help Glint understand how you felt before and during this trade.</p>
        <p className="mb-2 mt-4 text-[11px] font-semibold text-foreground">How did you feel?</p>
        <div className="flex flex-wrap gap-1.5">
          {EMOTIONS.map((e, i) => {
            const on = picked.includes(e);
            return (
              <motion.span
                key={e}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.2 + i * 0.03 }}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"
                }`}
              >
                {on && <Check className="mr-1 inline h-3 w-3" />}
                {e}
              </motion.span>
            );
          })}
        </div>
        <p className="mb-2 mt-4 text-[11px] font-semibold text-foreground">Confidence before the trade</p>
        <div className="flex gap-1">
          {Array.from({ length: 10 }, (_, i) => (
            <motion.span
              key={i}
              initial={{ scaleY: 0.4, opacity: 0 }}
              animate={{ scaleY: 1, opacity: 1 }}
              transition={{ delay: 0.4 + i * 0.03 }}
              className={`h-4 flex-1 origin-bottom rounded-sm ${i < 7 ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <span className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-semibold text-muted-foreground">Back</span>
          <span className="rounded-lg bg-primary px-3.5 py-1.5 text-[11px] font-bold text-primary-foreground">Continue</span>
        </div>
      </motion.div>
    </Screen>
  );
}

const CONNECTED = [
  { a: "EX", n: "Exness", m: "MT5 · Synced 14 minutes ago", b: "$12,480.20" },
  { a: "FT", n: "FTMO", m: "MT5 · Synced 14 minutes ago", b: "$98,310.55" },
];
const AVAILABLE = [
  { a: "IC", n: "IC Markets" },
  { a: "PE", n: "Pepperstone" },
  { a: "XM", n: "XM" },
  { a: "HF", n: "HFM" },
];

export function BrokersScreen() {
  return (
    <Screen>
      <Title
        icon={Plug}
        title="Brokers"
        sub="Sync MT4 and MT5 accounts"
        right={<span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">PRO</span>}
      />
      <div className="space-y-2.5">
        {CONNECTED.map((c, i) => (
          <motion.div key={c.n} variants={rise} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-[11px] font-extrabold text-primary">{c.a}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-xs font-extrabold text-foreground">{c.n}</p>
                <span className="flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-primary">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
                  </span>
                  Connected
                </span>
              </div>
              <p className="truncate text-[10px] text-muted-foreground">{c.m}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-extrabold tabular-nums text-foreground">{c.b}</p>
              <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                <motion.span animate={{ rotate: 360 }} transition={{ duration: 2.4, repeat: Infinity, ease: "linear", delay: i * 0.4 }} className="inline-flex">
                  <RefreshCw className="h-3 w-3" />
                </motion.span>
                Sync
              </span>
            </div>
          </motion.div>
        ))}
      </div>
      <motion.p variants={rise} className="pt-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Add an account</motion.p>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {AVAILABLE.map((b) => (
          <motion.div key={b.n} variants={rise} className="flex items-center gap-2.5 rounded-xl border border-border bg-card p-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-[10px] font-extrabold text-muted-foreground">{b.a}</span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold text-foreground">{b.n}</p>
              <p className="text-[9px] text-muted-foreground">MT4 · MT5</p>
            </div>
          </motion.div>
        ))}
        <motion.div variants={rise} className="col-span-2 flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/5 p-2.5 sm:col-span-1">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Link2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-bold text-foreground">Prop Firm / Other</p>
            <p className="text-[9px] font-bold text-primary">ANY MT4/MT5</p>
          </div>
        </motion.div>
      </div>
    </Screen>
  );
}

export type ScreenId = "insights" | "risk" | "calendar" | "trades" | "journal" | "brokers";

export const SCREENS: Record<ScreenId, { url: string; nav?: string; Component: () => ReactNode }> = {
  insights: { url: "glint.app", nav: "Insights", Component: InsightsScreen },
  risk: { url: "glint.app", Component: RiskScreen },
  calendar: { url: "glint.app", Component: CalendarScreen },
  trades: { url: "glint.app", nav: "Trades", Component: TradesScreen },
  journal: { url: "glint.app", nav: "Journal", Component: JournalScreen },
  brokers: { url: "glint.app", Component: BrokersScreen },
};
