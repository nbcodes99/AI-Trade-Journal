"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BarChart2,
  BookOpen,
  Brain,
  CalendarDays,
  CheckCircle2,
  FileText,
  MessageSquare,
  Plug,
  Shield,
  Sparkles,
} from "lucide-react";
import { Spinner } from "@radix-ui/themes";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabaseClient";
import { FloatingIcons } from "./components/landing/FloatingIcons";
import { ProductShowcase } from "./components/landing/ProductShowcase";
import { Reveal } from "./components/landing/Reveal";
import {
  FREE_FEATURES,
  PRICES,
  PRO_FEATURES,
} from "./components/landing/plans";

function SectionHead({
  tag,
  title,
  sub,
}: {
  tag: string;
  title: string;
  sub: string;
}) {
  return (
    <Reveal className="mx-auto mb-12 max-w-2xl text-center">
      <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-primary">
        {tag}
      </span>
      <h2 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight text-foreground md:text-4xl">
        {title}
      </h2>
      <p className="mt-3 text-base leading-relaxed text-muted-foreground">
        {sub}
      </p>
    </Reveal>
  );
}

const STEPS = [
  {
    icon: Plug,
    title: "Connect or log",
    desc: "Link an MT4 or MT5 account read-only and your trades import on their own. Or log trades by hand.",
  },
  {
    icon: BookOpen,
    title: "Journal the why",
    desc: "Answer four short questions per trade. Glint reminds you about synced trades that still need a journal.",
  },
  {
    icon: Brain,
    title: "Get coached",
    desc: "See your behaviours, repeated mistakes and a three step plan, while the Risk Manager keeps you inside your limits.",
  },
];

const FEATURES = [
  {
    icon: BookOpen,
    title: "Trade journal",
    desc: "Strategy, mindset, execution and reflection for every trade, plus a chart screenshot.",
    pro: false,
  },
  {
    icon: Plug,
    title: "Broker and prop firm sync",
    desc: "Import MT4 and MT5 trades automatically from your broker or prop firm account.",
    pro: true,
  },
  {
    icon: Brain,
    title: "AI Insights",
    desc: "Behaviour, repeated mistakes and a three step improvement plan from your own trades.",
    pro: true,
  },
  {
    icon: Shield,
    title: "Risk Manager",
    desc: "Daily loss, weekly drawdown and trade limits with live alerts, a position size calculator and a checklist.",
    pro: true,
  },
  {
    icon: BarChart2,
    title: "Dashboard",
    desc: "Equity curve, win rate, net P&L and your latest trades. Expectancy, profit factor and max drawdown on Pro.",
    pro: false,
  },
  {
    icon: CalendarDays,
    title: "Calendar",
    desc: "Your daily P&L on a month grid. Tap a day to see its trades.",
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
];

export default function Home() {
  const heroRef = useRef(null);

  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    const checkUser = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session) {
        router.replace("/dashboard");
        return;
      }

      setCheckingAuth(false);
    };

    checkUser();
  }, [router]);

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen flex-col items-center bg-background">
        <div className="mt-44 text-center">
          <Spinner size="3" />
        </div>
      </div>
    );
  }

  const intro = (
    <div>
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5"
      >
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
        <span className="text-xs font-semibold text-primary">
          The trading journal with an AI coach
        </span>
      </motion.div>

      <motion.h1
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.1 }}
        className="mt-6 text-4xl text-center md:text-left font-extrabold leading-[1.06] tracking-tight text-foreground sm:text-5xl xl:text-6xl"
      >
        Turn every trade into{" "}
        <span className="relative inline-block">
          <span className="text-primary">data.</span>
          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.6, delay: 0.8 }}
            className="absolute -bottom-1 left-0 right-0 h-1 origin-left rounded-full bg-primary/40"
          />
        </span>{" "}
        Build your <span className="text-primary">edge.</span>
      </motion.h1>

      <motion.p
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.3 }}
        className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg"
      >
        Glint syncs your MT4 and MT5 trades, asks you why you took them, and
        coaches you on the habits that cost you money.
      </motion.p>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.4 }}
        className="mt-7 flex items-center gap-3"
      >
        <Button
          asChild
          size="lg"
          className="h-12 gap-2 px-7 text-base font-bold shadow-lg shadow-primary/25"
        >
          <Link href="/signup">
            Start for free <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <Button
          asChild
          size="lg"
          variant="outline"
          className="h-12 px-7 text-base font-bold"
        >
          <Link href="/features">Features</Link>
        </Button>
      </motion.div>

      <motion.ul
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.6 }}
        className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground"
      >
        {["Free plan, no card", "MT4 and MT5 sync", "Prop firm accounts"].map(
          (t) => (
            <li key={t} className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              {t}
            </li>
          ),
        )}
      </motion.ul>
    </div>
  );

  return (
    <main className="min-h-screen overflow-x-hidden bg-background">
      <section className="relative overflow-hidden px-5 pb-20 pt-28 md:px-10 md:pt-32">
        <div className="absolute inset-0 -z-10">
          <div className="absolute left-1/2 top-0 h-[600px] w-[800px] -translate-x-1/2 rounded-full bg-primary/10 blur-[120px]" />
          <div className="absolute bottom-0 right-0 h-[400px] w-[500px] rounded-full bg-primary/5 blur-[100px]" />
          <div className="absolute inset-0 bg-[linear-gradient(hsl(var(--border)/0.35)_1px,transparent_1px),linear-gradient(90deg,hsl(var(--border)/0.35)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_80%_70%_at_50%_40%,black,transparent)]" />
        </div>
        <FloatingIcons />
        <div className="relative z-10 mx-auto max-w-6xl">
          <ProductShowcase intro={intro} />
        </div>
      </section>

      <section className="px-5 py-24 md:px-10">
        <div className="mx-auto max-w-6xl">
          <SectionHead
            tag="How it works"
            title="From raw trades to clear habits"
            sub="Three steps, and most of the first one happens by itself."
          />
          <div className="relative grid gap-5 md:grid-cols-3">
            <div className="absolute left-[16%] right-[16%] top-9 hidden h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent md:block" />
            {STEPS.map((s, i) => (
              <Reveal key={s.title} delay={i * 0.12}>
                <div className="relative h-full rounded-3xl border border-border bg-card p-6 text-center transition-colors hover:border-primary/30">
                  <div className="relative mx-auto mb-5 flex h-[72px] w-[72px] items-center justify-center rounded-2xl border border-primary/20 bg-primary/10">
                    <s.icon className="h-7 w-7 text-primary" />
                    <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-primary-foreground">
                      {i + 1}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-foreground">
                    {s.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {s.desc}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-border/60 bg-muted/30 px-5 py-24 md:px-10">
        <div className="mx-auto max-w-6xl">
          <SectionHead
            tag="Everything in Glint"
            title="The tools you actually use"
            sub="Every feature here is in the app today."
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f, i) => (
              <Reveal key={f.title} delay={(i % 4) * 0.08}>
                <motion.div
                  whileHover={{ y: -4 }}
                  transition={{ type: "spring", stiffness: 300, damping: 22 }}
                  className="group h-full rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/30"
                >
                  <div className="mb-4 flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 transition-colors group-hover:bg-primary/20">
                      <f.icon className="h-5 w-5 text-primary" />
                    </span>
                    {f.pro && (
                      <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                        Pro
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-foreground">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {f.desc}
                  </p>
                </motion.div>
              </Reveal>
            ))}
          </div>
          <Reveal className="mt-10 text-center">
            <Button
              asChild
              variant="outline"
              size="lg"
              className="gap-2 font-bold"
            >
              <Link href="/features">
                Explore all features <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </Reveal>
        </div>
      </section>

      <section className="px-5 py-24 md:px-10">
        <div className="mx-auto max-w-4xl">
          <SectionHead
            tag="Pricing"
            title="Start free. Upgrade when you are ready."
            sub="No card needed for the Free plan."
          />
          <div className="grid gap-5 md:grid-cols-2">
            <Reveal>
              <div className="flex h-full flex-col rounded-3xl border border-border bg-card p-7">
                <h3 className="text-xl font-extrabold text-foreground">Free</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Start journaling. No strings attached.
                </p>
                <p className="mt-4 flex items-end gap-1">
                  <span className="text-4xl font-extrabold text-foreground">
                    $0
                  </span>
                  <span className="mb-1 text-muted-foreground">/month</span>
                </p>
                <ul className="mb-7 mt-6 flex-1 space-y-2.5 flex flex-col">
                  {FREE_FEATURES.map((f) => (
                    <li
                      key={f}
                      className="flex items-start gap-2.5 text-sm text-muted-foreground"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  asChild
                  variant="outline"
                  className="h-11 w-full font-semibold"
                >
                  <Link href="/signup">Start for free</Link>
                </Button>
              </div>
            </Reveal>
            <Reveal delay={0.12}>
              <div className="relative flex h-full flex-col rounded-3xl border border-primary/40 bg-primary/5 p-7 shadow-lg shadow-primary/10">
                <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-primary px-4 py-1 text-xs font-bold text-primary-foreground">
                  Most popular
                </span>
                <h3 className="text-xl font-extrabold text-foreground">Pro</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  For traders serious about their edge.
                </p>
                <p className="mt-4 flex items-end gap-1">
                  <span className="text-4xl font-extrabold text-foreground">
                    ${PRICES.monthly}
                  </span>
                  <span className="mb-1 text-muted-foreground">/month</span>
                </p>
                <p className="mt-1 text-xs font-semibold text-primary">
                  or ${PRICES.yearly}/month billed yearly
                </p>
                <ul className="mb-7 mt-6 flex-1 space-y-2.5 flex flex-col">
                  {PRO_FEATURES.map((f) => (
                    <li
                      key={f}
                      className="flex items-start gap-2.5 text-sm text-muted-foreground"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button asChild className="h-11 w-full gap-2 font-bold">
                  <Link href="/signup?checkout">
                    <Sparkles className="h-4 w-4" /> Go Pro
                  </Link>
                </Button>
              </div>
            </Reveal>
          </div>
          <Reveal className="mt-8 text-center">
            <Link
              href="/pricing"
              className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              Compare plans in detail
            </Link>
          </Reveal>
        </div>
      </section>

      <section className="px-5 pb-24 md:px-10">
        <Reveal className="mx-auto max-w-3xl">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-primary/90 to-primary/70 p-10 text-center shadow-2xl shadow-primary/20 md:p-14">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(255,255,255,0.18),transparent)]" />
            <div className="absolute inset-0 bg-[linear-gradient(hsl(0,0%,100%,0.05)_1px,transparent_1px),linear-gradient(90deg,hsl(0,0%,100%,0.05)_1px,transparent_1px)] bg-[size:24px_24px]" />
            <div className="relative space-y-6">
              <h2 className="text-3xl font-extrabold text-primary-foreground md:text-4xl">
                Your next trade could be your best.
              </h2>
              <p className="mx-auto max-w-md text-primary-foreground/80">
                Start with the free plan and see what your trades have been
                telling you.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  asChild
                  size="lg"
                  className="h-12 bg-background px-8 font-bold text-foreground hover:bg-background/90"
                >
                  <Link href="/signup">
                    Get started free <ArrowRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 border-primary-foreground/40 bg-transparent px-8 font-bold text-primary-foreground hover:bg-primary-foreground/10"
                >
                  <Link href="/pricing">View pricing</Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
