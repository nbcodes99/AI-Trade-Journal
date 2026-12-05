"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Minus,
  RotateCcw,
  Shield,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "../components/landing/Reveal";

import {
  FREE_FEATURES,
  PRICES,
  PRO_FEATURES,
} from "../components/landing/plans";

type Cell = string | boolean;

const COMPARISON: { feature: string; free: Cell; pro: Cell }[] = [
  { feature: "Trades per month", free: "100", pro: "Unlimited" },
  { feature: "Manual logging", free: true, pro: true },
  { feature: "Trades page with search and filters", free: true, pro: true },
  { feature: "Calendar", free: true, pro: true },
  { feature: "Total trades, win rate, net P&L", free: true, pro: true },
  {
    feature: "Expectancy, profit factor, max drawdown",
    free: false,
    pro: true,
  },
  { feature: "AI Insights and PDF report", free: false, pro: true },
  { feature: "AI coach chat", free: false, pro: true },
  { feature: "Risk Manager", free: false, pro: true },
  { feature: "Broker Connection", free: false, pro: true },
  { feature: "Support", free: "Community", pro: "Priority" },
];

const FAQS = [
  {
    q: "Can I switch plans later?",
    a: "Yes. Upgrade or downgrade at any time. Changes apply at the start of your next billing cycle, and there are no hidden fees.",
  },
  {
    q: "Does the Free plan have a time limit?",
    a: "No. The Free plan is free forever. Upgrade only when you want unlimited trades and the Pro tools.",
  },
  {
    q: "What do I get from AI Insights?",
    a: "Glint reads your synced trades and your journal, then shows your behaviours, your most repeated mistakes and a three step improvement plan. It refreshes as you add trades, and you can download it as a PDF.",
  },
  {
    q: "Which brokers can I connect?",
    a: "MT4 and MT5 accounts, including Exness, IC Markets, Pepperstone, XM, HFM, FXPro, OANDA and prop firms like FTMO. cTrader, DXtrade, Match-Trader and TradeLocker accounts are not supported yet.",
  },
  {
    q: "Is it safe to connect my account?",
    a: "We ask for the read-only investor password, so Glint can see your trades but cannot place or change any. Your login details are encrypted before they are stored.",
  },
  {
    q: "Do you offer refunds?",
    a: "Yes. If you are not satisfied within the first 14 days of a Pro subscription, we will refund you in full.",
  },
];

const TRUST = [
  {
    icon: Shield,
    title: "Read-only access",
    desc: "Connect with your investor password. Glint reads trades and never places them.",
  },
  {
    icon: Wallet,
    title: "No card on Free",
    desc: "Sign up in under a minute. No credit card needed for the Free plan.",
  },
  {
    icon: RotateCcw,
    title: "14 day refund",
    desc: "Not happy with Pro? Ask within 14 days and get your money back.",
  },
];

function Mark({ value }: { value: Cell }) {
  if (value === true) {
    return (
      <span className="mx-auto flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
    );
  }
  if (value === false)
    return <Minus className="mx-auto h-4 w-4 text-muted-foreground/40" />;
  return <span>{value}</span>;
}

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`rounded-2xl border bg-card transition-colors ${open ? "border-primary/30" : "border-border"}`}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6 sm:py-5"
      >
        <span className="text-sm font-semibold text-foreground sm:text-base">
          {q}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="shrink-0 text-muted-foreground"
        >
          <ChevronDown className="h-4 w-4" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <p className="px-5 pb-5 text-sm leading-relaxed text-muted-foreground sm:px-6">
              {a}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function PricingPage() {
  const [yearly, setYearly] = useState(true);
  const price = yearly ? PRICES.yearly : PRICES.monthly;

  return (
    <main className="min-h-screen overflow-x-hidden bg-background">
      <section className="relative px-5 pb-12 pt-16 text-center md:px-10 md:pt-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_70%_50%_at_50%_0%,hsl(var(--primary)/0.14),transparent)]" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(hsl(var(--border)/0.3)_1px,transparent_1px),linear-gradient(90deg,hsl(var(--border)/0.3)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_20%,black,transparent)]" />
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-5">
          <motion.span
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-primary"
          >
            <Sparkles className="h-3.5 w-3.5" /> Pricing
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.6 }}
            className="text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground sm:text-5xl md:text-6xl"
          >
            Simple pricing. <span className="text-primary">Real results.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25, duration: 0.6 }}
            className="max-w-lg text-lg text-muted-foreground"
          >
            Start free and upgrade when you are ready. Cancel anytime.
          </motion.p>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="mt-2 flex items-center gap-1 rounded-full border border-border bg-card p-1"
          >
            {[
              { id: false, label: "Monthly" },
              { id: true, label: "Yearly" },
            ].map((o) => (
              <button
                key={o.label}
                onClick={() => setYearly(o.id)}
                aria-pressed={yearly === o.id}
                className="relative flex items-center gap-2 rounded-full px-5 py-2 text-sm font-bold"
              >
                {yearly === o.id && (
                  <motion.span
                    layoutId="billing-pill"
                    className="absolute inset-0 rounded-full bg-primary"
                    transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  />
                )}
                <span
                  className={`relative transition-colors ${yearly === o.id ? "text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {o.label}
                </span>
                {o.id && (
                  <span
                    className={`relative rounded-full px-2 py-0.5 text-[10px] font-extrabold transition-colors ${yearly ? "bg-primary-foreground/20 text-primary-foreground" : "bg-primary/10 text-primary"}`}
                  >
                    Save {PRICES.savePct}%
                  </span>
                )}
              </button>
            ))}
          </motion.div>
        </div>
      </section>

      <section className="mx-auto mb-24 grid max-w-4xl gap-6 px-5 md:grid-cols-2 md:px-10">
        <Reveal>
          <div className="flex h-full flex-col rounded-3xl border border-border bg-card p-8 shadow-sm">
            <h2 className="text-2xl font-extrabold text-foreground">Free</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Start journaling. No strings attached.
            </p>
            <p className="mt-5 flex items-end gap-1">
              <span className="text-5xl font-extrabold text-foreground">
                $0
              </span>
              <span className="mb-1.5 text-muted-foreground">/month</span>
            </p>
            <p className="my-2 text-xs text-muted-foreground">Free forever</p>
            <ul className="mb-8 mt-7 flex-1 space-y-3 flex flex-col">
              {FREE_FEATURES.map((f) => (
                <li
                  key={f}
                  className="flex items-start gap-3 text-sm text-foreground"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  {f}
                </li>
              ))}
            </ul>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="w-full font-semibold"
            >
              <Link href="/signup">Start for free</Link>
            </Button>
          </div>
        </Reveal>

        <Reveal delay={0.12}>
          <div className="relative flex h-full flex-col rounded-3xl border border-primary/40 bg-primary/5 p-8 shadow-lg shadow-primary/10 md:scale-[1.02]">
            <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-primary px-4 py-1 text-xs font-bold uppercase tracking-wider text-primary-foreground shadow">
              Most popular
            </span>
            <h2 className="text-2xl font-extrabold text-foreground">Pro</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              For traders serious about improving their edge.
            </p>
            <div className="mt-5 flex items-end gap-1">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={String(yearly)}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.18 }}
                  className="text-5xl font-extrabold text-foreground"
                >
                  ${price}
                </motion.span>
              </AnimatePresence>
              <span className="mb-1.5 text-muted-foreground">/month</span>
            </div>
            <p className="my-2 h-4 text-xs text-muted-foreground">
              {yearly
                ? `Billed $${PRICES.yearlyTotal} a year`
                : "Billed monthly"}
            </p>
            <ul className="mb-8 mt-7 flex-1 space-y-3 flex- flex-col">
              {PRO_FEATURES.map((f) => (
                <li
                  key={f}
                  className="flex items-start gap-3 text-sm text-foreground"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  {f}
                </li>
              ))}
            </ul>
            <Button
              asChild
              size="lg"
              className="w-full gap-2 font-bold shadow-md shadow-primary/20"
            >
              <Link href="/signup?plan=pro">
                Go Pro <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto mb-24 w-full max-w-4xl px-5 md:px-10">
        <Reveal className="mb-8 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-foreground">
            Plan comparison
          </h2>
          <p className="mt-2 text-muted-foreground">
            A side by side look at what is included.
          </p>
        </Reveal>
        <Reveal>
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="grid grid-cols-[1.6fr_1fr_1fr] border-b border-border bg-muted/50 px-4 py-3.5 text-sm font-bold md:px-8">
              <span className="text-foreground">Feature</span>
              <span className="text-center text-foreground">Free</span>
              <span className="text-center text-primary">Pro</span>
            </div>
            {COMPARISON.map((row, i) => (
              <div
                key={row.feature}
                className={`grid grid-cols-[1.6fr_1fr_1fr] items-center px-4 py-3.5 text-sm md:px-8 ${i % 2 ? "bg-muted/20" : ""} ${i < COMPARISON.length - 1 ? "border-b border-border/60" : ""}`}
              >
                <span className="pr-3 font-medium text-foreground">
                  {row.feature}
                </span>
                <span className="text-center text-muted-foreground">
                  <Mark value={row.free} />
                </span>
                <span className="text-center font-semibold text-primary">
                  <Mark value={row.pro} />
                </span>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      <section className="mx-auto mb-24 max-w-4xl px-5 md:px-10">
        <div className="grid gap-5 md:grid-cols-1">
          {TRUST.map((t, i) => (
            <Reveal key={t.title} delay={i * 0.1}>
              <div className="h-full rounded-2xl border border-border bg-card p-6 text-center">
                <span className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                  <t.icon className="h-5 w-5 text-primary" />
                </span>
                <h3 className="font-bold text-foreground">{t.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {t.desc}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mx-auto mb-24 max-w-3xl px-5 md:px-10">
        <Reveal className="mb-10 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-foreground">
            Frequently asked questions
          </h2>
          <p className="mt-2 text-muted-foreground">
            Still have questions? Write to{" "}
            <Link
              href="mailto:support@glint.app"
              className="text-primary underline-offset-2 hover:underline"
            >
              support@glint.app
            </Link>
          </p>
        </Reveal>
        <div className="space-y-3">
          {FAQS.map((f) => (
            <Reveal key={f.q}>
              <Faq q={f.q} a={f.a} />
            </Reveal>
          ))}
        </div>
      </section>

      <section className="px-5 pb-24 md:px-10">
        <Reveal className="mx-auto max-w-4xl">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-primary/90 to-primary/70 p-10 text-center shadow-2xl shadow-primary/20 md:p-14">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_50%_-20%,rgba(255,255,255,0.18),transparent)]" />
            <div className="relative space-y-6">
              <h2 className="text-3xl font-extrabold tracking-tight text-primary-foreground md:text-4xl">
                Your next trade could be your best
              </h2>
              <p className="mx-auto max-w-md text-primary-foreground/80">
                Start free today and see what your trades have been telling you.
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
                  <Link href="/features">See all features</Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
