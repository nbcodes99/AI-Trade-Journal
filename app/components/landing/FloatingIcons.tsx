"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Activity, BarChart2, DollarSign, Percent, Shield, Target, TrendingDown, TrendingUp } from "lucide-react";

function Candles({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 3v3M6 15v4M12 6v2M12 17v3M18 2v3M18 13v5" />
      <rect x="4" y="6" width="4" height="9" rx="1" />
      <rect x="10" y="8" width="4" height="9" rx="1" />
      <rect x="16" y="5" width="4" height="8" rx="1" />
    </svg>
  );
}

const tile = (icon: ReactNode, tone: "up" | "down" | "flat" = "up") => (
  <span
    className={`flex h-11 w-11 items-center justify-center rounded-2xl border border-border/60 bg-card/70 shadow-lg shadow-primary/5 backdrop-blur-md ${
      tone === "up" ? "text-primary" : tone === "down" ? "text-destructive" : "text-muted-foreground"
    }`}
  >
    {icon}
  </span>
);

const chip = (label: string, value: string, up: boolean) => (
  <span className="flex items-center gap-2 rounded-full border border-border/60 bg-card/70 px-3 py-1.5 text-[11px] font-bold tabular-nums shadow-lg shadow-primary/5 backdrop-blur-md">
    <span className="text-muted-foreground">{label}</span>
    <span className={up ? "text-primary" : "text-destructive"}>{value}</span>
  </span>
);

interface Item {
  cls: string;
  delay: number;
  duration: number;
  amp: number;
  node: ReactNode;
}

const ITEMS: Item[] = [
  { cls: "flex left-[7%] top-[78px] lg:left-[45%] lg:top-[104px]", delay: 0, duration: 6, amp: 12, node: tile(<TrendingUp className="h-5 w-5" />) },
  { cls: "hidden sm:flex left-[46%] top-[82px] lg:left-[58%] lg:top-[88px]", delay: 1.2, duration: 7, amp: 10, node: tile(<DollarSign className="h-5 w-5" />, "flat") },
  { cls: "hidden sm:flex left-[64%] top-[88px] lg:left-[72%] lg:top-[96px]", delay: 0.6, duration: 8, amp: 10, node: chip("Today", "+$320", true) },
  { cls: "flex left-[86%] top-[78px] lg:left-[93%] lg:top-[100px]", delay: 0.4, duration: 7, amp: 12, node: tile(<BarChart2 className="h-5 w-5" />) },
  { cls: "hidden lg:flex lg:left-[44%] lg:top-[250px]", delay: 2, duration: 7.5, amp: 9, node: tile(<Candles className="h-5 w-5" />) },
  { cls: "hidden lg:flex lg:left-[94%] lg:top-[470px]", delay: 1.6, duration: 6.5, amp: 12, node: tile(<TrendingDown className="h-5 w-5" />, "down") },
  { cls: "hidden md:flex md:left-[6%] md:bottom-[22px] lg:left-[4%] lg:bottom-[26px]", delay: 2.4, duration: 7, amp: 9, node: chip("XAUUSD", "+0.42%", true) },
  { cls: "hidden md:flex md:left-[30%] md:bottom-[30px] lg:left-[26%] lg:bottom-[34px]", delay: 1, duration: 9, amp: 8, node: chip("EURUSD", "-0.18%", false) },
  { cls: "hidden sm:flex left-[8%] bottom-[28px] lg:left-[48%] lg:bottom-[30px]", delay: 2.8, duration: 8.5, amp: 10, node: tile(<Percent className="h-5 w-5" />, "flat") },
  { cls: "hidden sm:flex left-[70%] bottom-[30px] lg:left-[62%] lg:bottom-[24px]", delay: 1.4, duration: 7, amp: 11, node: tile(<Target className="h-5 w-5" />) },
  { cls: "flex left-[88%] bottom-[26px] lg:left-[80%] lg:bottom-[34px]", delay: 0.2, duration: 9, amp: 11, node: tile(<Shield className="h-5 w-5" />) },
  { cls: "hidden lg:flex lg:left-[93%] lg:bottom-[20px]", delay: 3, duration: 7, amp: 9, node: tile(<Activity className="h-5 w-5" />) },
];

export function FloatingIcons() {
  const reduce = useReducedMotion();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg viewBox="0 0 1200 300" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-56 w-full opacity-60">
        <defs>
          <linearGradient id="heroLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0" />
            <stop offset="50%" stopColor="hsl(var(--primary))" stopOpacity="0.7" />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d="M0,230 C80,210 130,250 200,200 S320,150 400,175 S520,90 620,120 S760,60 860,85 S1020,30 1200,50"
          fill="none"
          stroke="url(#heroLine)"
          strokeWidth="2.5"
          strokeLinecap="round"
          initial={{ pathLength: reduce ? 1 : 0, opacity: reduce ? 0.6 : 0 } as any}
          animate={reduce ? undefined : ({ pathLength: [0, 1, 1], opacity: [0, 0.9, 0] } as any)}
          transition={{ duration: 9, repeat: Infinity, ease: "easeInOut", times: [0, 0.6, 1] }}
        />
      </svg>
      {ITEMS.map((it, i) => (
        <motion.div
          key={i}
          className={`absolute ${it.cls}`}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 0.85, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.3 + i * 0.08 }}
        >
          <motion.div
            animate={reduce ? undefined : { y: [0, -it.amp, 0], rotate: [-3, 3, -3] }}
            transition={{ duration: it.duration, delay: it.delay, repeat: Infinity, ease: "easeInOut" }}
          >
            {it.node}
          </motion.div>
        </motion.div>
      ))}
    </div>
  );
}
