"use client";

import { motion } from "framer-motion";
import {
  Brain,
  CheckCircle2,
  Flame,
  Gauge,
  Shuffle,
  Timer,
  Zap,
} from "lucide-react";
import {
  BEHAVIOUR_TITLES,
  severityTag,
  sortFindings,
  type BehaviourKey,
  type Finding,
} from "@/lib/coachAnalysis";
import { Highlight } from "./Highlight";

const ICONS: Record<BehaviourKey, any> = {
  revenge: Flame,
  overtrading: Gauge,
  early_exits: Timer,
  impulsive: Zap,
  emotional: Brain,
  inconsistency: Shuffle,
};

const BOX: Record<string, string> = {
  high: "border-destructive/25 bg-destructive/5",
  medium: "border-amber-500/25 bg-amber-500/5",
  low: "border-border bg-card",
};

const ICON_TONE: Record<string, string> = {
  high: "text-destructive",
  medium: "text-amber-500",
  low: "text-primary",
};

const TAG: Record<string, string> = {
  high: "border-destructive/30 bg-destructive/10 text-destructive",
  medium: "border-amber-500/30 bg-amber-500/10 text-amber-500",
  low: "border-primary/30 bg-primary/10 text-primary",
};

interface BehaviourSectionProps {
  findings: Finding[];
  notes: Partial<Record<BehaviourKey, string>>;
}

export function BehaviourSection({ findings, notes }: BehaviourSectionProps) {
  const sorted = sortFindings(findings);
  const flagged = sorted.filter(
    (f) =>
      f.severity === "high" || f.severity === "medium" || f.severity === "low",
  );
  const clear = sorted.filter((f) => f.severity === "clear");
  const missing = sorted.filter((f) => f.severity === "nodata");
  const textOf = (f: Finding) => notes[f.key] || f.text;

  return (
    <div className="space-y-3" data-testid="behaviour-section">
      {flagged.map((f, i) => {
        const Icon = ICONS[f.key];
        return (
          <motion.div
            key={f.key}
            data-testid={`behaviour-${f.key}`}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 * i }}
            className={`rounded-2xl border p-4 sm:p-5 ${BOX[f.severity]}`}
          >
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Icon className={`h-4 w-4 shrink-0 ${ICON_TONE[f.severity]}`} />
                <p className="truncate text-sm font-bold text-foreground">
                  {f.title}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${TAG[f.severity]}`}
              >
                {severityTag(f.severity)}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              <Highlight text={textOf(f)} />
            </p>
          </motion.div>
        );
      })}

      {clear.length > 0 && (
        <motion.div
          data-testid="behaviour-clear"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.05 * flagged.length }}
          className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5"
        >
          <div className="mb-1 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              <p className="text-sm font-bold text-foreground">Looking good</p>
            </div>
            <span className="shrink-0 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
              All good
            </span>
          </div>
          <div>
            {clear.map((f, i) => (
              <div
                key={f.key}
                data-testid={`behaviour-clear-${f.key}`}
                className={
                  i === 0 ? "mt-2" : "mt-3 border-t border-primary/15 pt-3"
                }
              >
                <p className="text-sm font-semibold text-foreground">
                  {f.title}
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  <Highlight text={textOf(f)} />
                </p>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {missing.length > 0 && (
        <p
          data-testid="behaviour-missing"
          className="px-1 text-xs leading-relaxed text-muted-foreground"
        >
          Not enough data yet for{" "}
          {missing.map((f) => BEHAVIOUR_TITLES[f.key].toLowerCase()).join(", ")}
          . Keep journaling and these will appear.
        </p>
      )}
    </div>
  );
}
