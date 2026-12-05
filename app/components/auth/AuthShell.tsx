"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  BarChart2,
  Brain,
  CheckCircle2,
  DollarSign,
  Shield,
  TrendingUp,
} from "lucide-react";

const POINTS = [
  "Sync MT4 and MT5 accounts, prop firms included",
  "Journal why you took every trade",
  "An AI coach that spots the mistakes you repeat",
  "A Risk Manager that keeps you inside your limits",
];

const ICONS = [
  { Icon: TrendingUp, cls: "left-[8%] top-[18%]", delay: 0, dur: 6, amp: 12 },
  {
    Icon: DollarSign,
    cls: "left-[78%] top-[12%]",
    delay: 1.1,
    dur: 7,
    amp: 10,
  },
  { Icon: BarChart2, cls: "left-[88%] top-[46%]", delay: 0.5, dur: 8, amp: 12 },
  { Icon: Brain, cls: "left-[82%] top-[66%]", delay: 1.8, dur: 7, amp: 10 },
  { Icon: Shield, cls: "left-[72%] top-[78%]", delay: 0.9, dur: 6.5, amp: 11 },
  { Icon: Activity, cls: "left-[36%] top-[8%]", delay: 2.2, dur: 8, amp: 9 },
];

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2.5 font-extrabold tracking-tight"
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl shadow-sm ${
          light
            ? "bg-primary-foreground/15 text-primary-foreground"
            : "bg-primary text-primary-foreground"
        }`}
      >
        <TrendingUp className="h-4 w-4" />
      </span>
      <span
        className={`text-lg ${light ? "text-primary-foreground" : "text-foreground"}`}
      >
        Glint
      </span>
    </Link>
  );
}

function BrandPanel() {
  const reduce = useReducedMotion();
  return (
    <aside className="relative hidden overflow-hidden bg-gradient-to-br from-primary via-primary/60 to-primary/20 text-primary-foreground lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(255,255,255,0.22),transparent)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-[size:36px_36px] [mask-image:radial-gradient(ellipse_70%_70%_at_50%_50%,black,transparent)]" />

      <div aria-hidden className="pointer-events-none absolute inset-0">
        {ICONS.map(({ Icon, cls, delay, dur, amp }, i) => (
          <motion.div
            key={i}
            className={`absolute ${cls}`}
            animate={
              reduce
                ? undefined
                : { y: [0, -amp, 0, amp, 0], rotate: [0, 3, 0, -3, 0] }
            }
            transition={{
              duration: dur,
              delay,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary-foreground/20 bg-primary-foreground/20 backdrop-blur-sm">
              <Icon className="h-5 w-5 text-primary-foreground/80" />
            </div>
          </motion.div>
        ))}
      </div>

      <div className="relative">
        <Logo light />
      </div>

      <div className="relative max-w-md">
        <motion.h2
          initial={reduce ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="text-4xl font-extrabold leading-[1.1] tracking-tight xl:text-5xl"
        >
          Your trades have a story. Glint reads it.
        </motion.h2>
        <ul className="mt-8 space-y-2 flex flex-col">
          {POINTS.map((p, i) => (
            <motion.li
              key={p}
              initial={reduce ? false : { opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, delay: 0.4 + i * 0.1 }}
              className="flex items-start gap-3 text-[15px] text-primary-foreground/90"
            >
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary-foreground" />
              {p}
            </motion.li>
          ))}
        </ul>
      </div>

      <div className="relative">
        <svg
          viewBox="0 0 400 70"
          className="h-16 w-full"
          fill="none"
          aria-hidden
        >
          <motion.path
            d="M0,56 C40,52 60,40 100,38 S160,50 200,32 S270,14 310,20 S370,6 400,8"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={{ pathLength: reduce ? 1 : 0 } as any}
            animate={{ pathLength: 1 } as any}
            transition={{ duration: 2.2, delay: 0.6, ease: "easeInOut" }}
          />
        </svg>
        <p className="mt-3 text-sm text-primary-foreground/70">
          Start trading smarter.
        </p>
      </div>
    </aside>
  );
}

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <BrandPanel />
      <section className="relative flex min-w-0 flex-col items-center justify-center overflow-hidden px-5 py-10 sm:px-8">
        <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-primary/10 blur-[110px] lg:hidden" />
        <div className="relative mb-8 lg:hidden">
          <Logo />
        </div>
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-full max-w-md"
        >
          <div className="mb-7 text-center lg:text-left">
            <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
              {title}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <div className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
            {children}
            <div className="mt-6 text-center text-sm text-muted-foreground">
              {footer}
            </div>
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            By continuing, you agree to our{" "}
            <Link
              href="/terms"
              className="underline underline-offset-2 hover:text-foreground"
            >
              Terms
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              className="underline underline-offset-2 hover:text-foreground"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </motion.div>
      </section>
    </main>
  );
}
