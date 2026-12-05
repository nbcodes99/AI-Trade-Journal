"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, ChevronDown } from "lucide-react";
import type { MistakeRow } from "@/lib/coachAnalysis";

const PREVIEW = 5;

export function MistakesSection({ rows }: { rows: MistakeRow[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, PREVIEW);
  const hidden = rows.length - PREVIEW;

  return (
    <motion.div
      data-testid="mistakes-section"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
        <p className="text-sm font-bold text-foreground">Your Most Repeated Mistakes</p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Identified from journal reflections and execution reviews</p>

      {rows.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-border/70 px-3 py-6 text-center text-xs leading-relaxed text-muted-foreground">
          No repeated mistakes found. Tag the mistakes you make when you finish a journal and they will be counted here.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border/50">
          {shown.map((m, i) => (
            <motion.li
              key={m.key}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i < PREVIEW ? 0.06 + i * 0.05 : 0 }}
              className="flex items-center gap-3 py-3"
            >
              <span className="w-5 shrink-0 text-sm font-bold tabular-nums text-muted-foreground">{i + 1}</span>
              <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">{m.label}</p>
              <p className="shrink-0 text-xs font-semibold tabular-nums text-destructive">
                {m.count} occurrence{m.count === 1 ? "" : "s"}
              </p>
            </motion.li>
          ))}
        </ul>
      )}

      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-2 flex items-center gap-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {open ? "Show less" : `Show ${hidden} more`}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </motion.div>
  );
}
