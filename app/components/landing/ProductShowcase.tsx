"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { BookOpen, Brain, CalendarDays, Plug, Shield } from "lucide-react";
import { AppWindow, SCREENS, type ScreenId } from "./AppScreens";

const DURATION = 7000;

const TABS: { id: ScreenId; label: string; icon: typeof Brain; title: string; desc: string }[] = [
  {
    id: "insights",
    label: "Insights",
    icon: Brain,
    title: "A coach that reads your trades and your journal",
    desc: "See the behaviours that cost you money, the mistakes you repeat and three clear things to fix first.",
  },
  {
    id: "risk",
    label: "Risk Manager",
    icon: Shield,
    title: "Stay inside your own rules",
    desc: "Daily loss, weekly drawdown, trade count and losing streaks tracked live, with a position size calculator and a pre-trade checklist.",
  },
  {
    id: "calendar",
    label: "Calendar",
    icon: CalendarDays,
    title: "Every trading day at a glance",
    desc: "Your P&L on a month grid. Tap any day to open the trades behind it.",
  },
  {
    id: "trades",
    label: "Trades",
    icon: BookOpen,
    title: "Your full trade log",
    desc: "Search, filter and sort every trade, then open one to see its journal, screenshot and review.",
  },
  {
    id: "journal",
    label: "Journal",
    icon: BookOpen,
    title: "Capture the why behind each trade",
    desc: "A four step flow for strategy, mindset, execution and reflection, with a chart screenshot if you want one.",
  },
  {
    id: "brokers",
    label: "Brokers",
    icon: Plug,
    title: "Sync MT4 and MT5 accounts",
    desc: "Connect your broker or prop firm account read-only and your trades import on their own.",
  },
];

export function ProductShowcase({ intro }: { intro?: ReactNode }) {
  const [active, setActive] = useState<ScreenId>("insights");
  const [auto, setAuto] = useState(true);
  const [hover, setHover] = useState(false);
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-15% 0px" });
  const running = auto && !hover && inView && !reduce;

  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => {
      const i = TABS.findIndex((x) => x.id === active);
      setActive(TABS[(i + 1) % TABS.length].id);
    }, DURATION);
    return () => clearTimeout(t);
  }, [running, active]);

  const pick = (id: ScreenId) => {
    setActive(id);
    setAuto(false);
  };

  const current = TABS.find((t) => t.id === active)!;
  const { Component, url, nav } = SCREENS[active];

  return (
    <div ref={ref} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} className="grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <div className="min-w-0">
      {intro}
      <div className="-mx-5 mt-8 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => pick(t.id)}
            className={`flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              active === t.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground"
            }`}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4 lg:hidden">
        <p className="text-base font-bold text-foreground">{current.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{current.desc}</p>
      </div>

      <div className="mt-8 hidden flex-col gap-2 lg:flex">
        {TABS.map((t) => {
          const on = active === t.id;
          return (
            <button
              key={t.id}
              onClick={() => pick(t.id)}
              aria-pressed={on}
              className={`relative overflow-hidden rounded-2xl border p-3.5 text-left transition-colors ${
                on ? "border-primary/40 bg-primary/5" : "border-border bg-card/60 hover:border-primary/30 hover:bg-card"
              }`}
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                  }`}
                >
                  <t.icon className="h-4 w-4" />
                </span>
                <p className={`text-sm font-bold ${on ? "text-foreground" : "text-muted-foreground"}`}>{t.label}</p>
              </div>
              <AnimatePresence initial={false}>
                {on && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="overflow-hidden"
                  >
                    <p className="pb-1 pl-12 pt-2 text-[13px] leading-relaxed text-muted-foreground">{t.desc}</p>
                  </motion.div>
                )}
              </AnimatePresence>
              {on && running && (
                <motion.span
                  key={`bar-${active}`}
                  className="absolute bottom-0 left-0 h-0.5 bg-primary"
                  initial={{ width: "0%" }}
                  animate={{ width: "100%" }}
                  transition={{ duration: DURATION / 1000, ease: "linear" }}
                />
              )}
            </button>
          );
        })}
      </div>
      </div>

      <div className="relative min-w-0">
        <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-primary/10 blur-2xl" />
        <AppWindow url={url} nav={nav}>
          <AnimatePresence mode="wait">
            <motion.div
              key={active}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <Component />
            </motion.div>
          </AnimatePresence>
        </AppWindow>
      </div>
    </div>
  );
}
