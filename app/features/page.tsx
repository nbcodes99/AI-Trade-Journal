"use client";

import { useRef, type ReactNode } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import {
  ArrowRight,
  BarChart2,
  Bell,
  BookOpen,
  Brain,
  CalendarDays,
  CheckCircle2,
  FileText,
  Layers,
  MessageSquare,
  Plug,
  Shield,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "../components/landing/Reveal";
import {
  AppWindow,
  SCREENS,
  type ScreenId,
} from "../components/landing/AppScreens";

interface Feature {
  screen: ScreenId;
  icon: typeof Brain;
  tag: string;
  pro: boolean;
  title: string;
  description: string;
  bullets: string[];
  note?: string;
}

const FEATURES: Feature[] = [
  {
    screen: "insights",
    icon: Brain,
    tag: "AI Insights",
    pro: true,
    title: "A coach, not a report",
    description:
      "Glint reads your synced trades for what happened and your journal for why, then writes the coaching in plain words.",
    bullets: [
      "A trader health score, with what drags it down and what lifts it",
      "Six behaviours checked: revenge trading, overtrading, early exits, impulsive entries, emotional trading and switching strategies",
      "Your most repeated mistakes, counted from your journal reflections",
      "A three step improvement plan, each step with an action and a goal",
      "Download the whole thing as a PDF",
    ],
  },
  {
    screen: "journal",
    icon: BookOpen,
    tag: "Trade journal",
    pro: false,
    title: "Capture the why behind every trade",
    description:
      "Numbers show what happened. A short journal shows why, and that is where your habits hide.",
    bullets: [
      "A four step flow: strategy, mindset, execution and reflection",
      "Emotions, confidence, plan adherence and execution rating",
      "Tag the mistakes you made, like moving a stop or entering early",
      "Add notes and a chart screenshot to any trade",
      "Merge partial closes into one position",
    ],
  },
  {
    screen: "brokers",
    icon: Plug,
    tag: "Broker sync",
    pro: true,
    title: "Sync MT4 and MT5 accounts",
    description:
      "Connect an account once and your trades import on their own, ready to journal.",
    bullets: [
      "Works with Exness, IC Markets, Pepperstone, XM, HFM, FXPro, OANDA and more",
      "Prop firm accounts too, including FTMO, FundedNext, The5ers, E8 or any other MT4 or MT5 account",
      "Connect with the read-only investor password, so nothing can be traded",
      "Synced trades land in your Trades page with a reminder to journal them",
    ],
    note: "MT4 and MT5 only for now. cTrader, DXtrade, Match-Trader and TradeLocker accounts are not supported yet.",
  },
  {
    screen: "risk",
    icon: Shield,
    tag: "Risk Manager",
    pro: true,
    title: "Stay inside your own rules",
    description:
      "Set your limits once. Glint watches them for you and speaks up before a bad day gets worse.",
    bullets: [
      "Six rules: risk per trade, daily loss, weekly drawdown, trades per day, minimum R:R and position size",
      "Live status for each limit: safe, warning or breached",
      "A warning after three losses in a row",
      "Alerts on any page when you are close to a limit or past it",
      "A position size calculator and your own pre-trade checklist",
    ],
  },
  {
    screen: "calendar",
    icon: CalendarDays,
    tag: "Calendar",
    pro: false,
    title: "Every trading day at a glance",
    description:
      "See which days made money and which ones cost you, without opening a single report.",
    bullets: [
      "Daily P&L on a month grid, with colour that deepens as the result grows",
      "Net P&L, win rate, trading days and best day for 1M, 3M, 6M, YTD or 1Y",
      "Tap a day to see its trades, then open any trade",
    ],
  },
  {
    screen: "trades",
    icon: BookOpen,
    tag: "Trades",
    pro: false,
    title: "Your full trade log",
    description: "Every trade in one place, easy to search and easy to sort.",
    bullets: [
      "Search by asset, setup or emotion",
      "Filter by result and by long or short",
      "Sort by asset, type, result or ROI and page through your history",
      "Open any trade to see its journal and review",
    ],
  },
];

const MORE = [
  {
    icon: BarChart2,
    title: "Dashboard",
    desc: "Equity curve, win rate, net P&L, recent trades, journal progress and your recent form.",
    pro: false,
  },
  {
    icon: MessageSquare,
    title: "AI coach chat",
    desc: "Ask questions about your trading and get answers based on your own history.",
    pro: true,
  },
  {
    icon: FileText,
    title: "PDF coaching report",
    desc: "Download your insights as a clean PDF to keep or share with a mentor.",
    pro: true,
  },
  {
    icon: Bell,
    title: "Journal reminders",
    desc: "A bell tells you which trades still need a journal, so nothing slips by.",
    pro: false,
  },
  {
    icon: Layers,
    title: "Merge partial closes",
    desc: "Combine trades closed in parts into one position before you journal them.",
    pro: false,
  },
  {
    icon: Sparkles,
    title: "Light and dark theme",
    desc: "Switch the look of the app to whatever is easier on your eyes.",
    pro: false,
  },
];

function Shot({ id }: { id: ScreenId }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-80px" });
  const { Component, url, nav } = SCREENS[id];
  return (
    <div ref={ref} className="relative min-w-0">
      <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-primary/10 blur-2xl" />
      <AppWindow url={url} nav={nav}>
        {seen ? <Component /> : null}
      </AppWindow>
    </div>
  );
}

function Badge({ pro }: { pro: boolean }) {
  return (
    <span
      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
        pro
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-border bg-muted text-muted-foreground"
      }`}
    >
      {pro ? "Pro" : "Free"}
    </span>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <motion.ul
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-60px" }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.08 } } }}
      className="space-y-2 flex flex-col"
    >
      {items.map((b) => (
        <motion.li
          key={b}
          variants={{
            hidden: { opacity: 0, x: -12 },
            show: { opacity: 1, x: 0 },
          }}
          className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>{b}</span>
        </motion.li>
      ))}
    </motion.ul>
  );
}

function Block({ children }: { children: ReactNode }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      {children}
    </div>
  );
}

export default function Features() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-background">
      <section className="relative px-5 pb-16 pt-16 text-center md:px-10 md:pt-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,hsl(var(--primary)/0.14),transparent)]" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(hsl(var(--border)/0.3)_1px,transparent_1px),linear-gradient(90deg,hsl(var(--border)/0.3)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_30%,black,transparent)]" />
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-6">
          <motion.span
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-primary"
          >
            <Sparkles className="h-3.5 w-3.5" /> Platform features
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.6 }}
            className="text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl md:text-6xl"
          >
            Everything a serious{" "}
            <span className="text-primary">trader needs</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25, duration: 0.6 }}
            className="max-w-xl text-lg leading-relaxed text-muted-foreground"
          >
            Glint takes you from reactive to systematic. Here is what is inside
            the app today.
          </motion.p>
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            className="flex flex-wrap justify-center gap-3"
          >
            <Button
              asChild
              size="lg"
              className="h-12 gap-2 px-7 font-bold shadow-lg shadow-primary/25"
            >
              <Link href="/signup">
                Start for free <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 px-7 font-bold"
            >
              <Link href="/pricing">View pricing</Link>
            </Button>
          </motion.div>
        </div>
      </section>

      <section className="mx-auto flex max-w-6xl flex-col gap-24 px-5 py-2 md:gap-32 md:px-10 md:py-8">
        {FEATURES.map((f, i) => (
          <Block key={f.tag}>
            <Reveal className={i % 2 ? "lg:order-2" : ""}>
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary">
                    <f.icon className="h-3.5 w-3.5" /> {f.tag}
                  </span>
                  <Badge pro={f.pro} />
                </div>
                <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-foreground md:text-4xl">
                  {f.title}
                </h2>
                <p className="text-base leading-relaxed text-muted-foreground">
                  {f.description}
                </p>
                <Bullets items={f.bullets} />
                {f.note && (
                  <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                    {f.note}
                  </p>
                )}
              </div>
            </Reveal>
            <Reveal delay={0.1} className={i % 2 ? "lg:order-1" : ""}>
              <Shot id={f.screen} />
            </Reveal>
          </Block>
        ))}
      </section>

      <section className="border-y border-border/60 bg-muted/30 px-5 py-24 md:px-10">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mx-auto mb-12 max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
              And the details that add up
            </h2>
            <p className="mt-3 text-muted-foreground">
              Smaller things that make the daily routine smoother.
            </p>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MORE.map((m, i) => (
              <Reveal key={m.title} delay={(i % 3) * 0.08}>
                <motion.div
                  whileHover={{ y: -4 }}
                  transition={{ type: "spring", stiffness: 300, damping: 22 }}
                  className="group h-full rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/30"
                >
                  <div className="mb-4 flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 transition-colors group-hover:bg-primary/20">
                      <m.icon className="h-5 w-5 text-primary" />
                    </span>
                    <Badge pro={m.pro} />
                  </div>
                  <h3 className="font-bold text-foreground">{m.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {m.desc}
                  </p>
                </motion.div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-24 md:px-10">
        <Reveal className="mx-auto max-w-4xl">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-primary/90 to-primary/70 p-10 text-center shadow-2xl shadow-primary/20 md:p-14">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_50%_-20%,rgba(255,255,255,0.18),transparent)]" />
            <div className="relative space-y-6">
              <h2 className="text-3xl font-extrabold tracking-tight text-primary-foreground md:text-4xl">
                Ready to trade with an edge?
              </h2>
              <p className="mx-auto max-w-md text-primary-foreground/80">
                Start free and upgrade only when you want the coaching, the Risk
                Manager and broker sync.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  asChild
                  size="lg"
                  className="h-12 bg-background px-8 font-bold text-foreground hover:bg-background/90"
                >
                  <Link href="/signup">Get started free</Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 border-primary-foreground/40 bg-transparent px-8 font-bold text-primary-foreground hover:bg-primary-foreground/10"
                >
                  <Link href="/pricing">Compare plans</Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
