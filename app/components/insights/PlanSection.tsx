"use client";

import { motion } from "framer-motion";
import { Target } from "lucide-react";
import type { PlanItem } from "@/lib/coachAnalysis";

export function PlanSection({ items }: { items: PlanItem[] }) {
  return (
    <motion.div
      data-testid="plan-section"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="absolute left-0 right-0 top-0 h-0.5 bg-gradient-to-r from-primary/60 via-primary to-primary/60" />
      <div className="flex items-center gap-2.5">
        <Target className="h-4 w-4 shrink-0 text-primary" />
        <p className="text-sm font-bold text-foreground">Your Improvement Plan</p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Your priorities based on your recent trading behaviour</p>

      <ol className="mt-3 divide-y divide-border/50">
        {items.map((p, i) => (
          <motion.li
            key={`${p.theme}-${i}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 + i * 0.07 }}
            className="flex gap-4 py-4 last:pb-1"
          >
            <span className="w-8 shrink-0 text-xl font-extrabold tabular-nums text-primary/50">{String(i + 1).padStart(2, "0")}</span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{p.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{p.action}</p>
              <p className="mt-2 text-xs font-semibold leading-relaxed text-primary">Goal: {p.goal}</p>
            </div>
          </motion.li>
        ))}
      </ol>
    </motion.div>
  );
}
