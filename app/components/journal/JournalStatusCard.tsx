"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
// import { JournalFlow } from "@/components/journal/JournalFlow";
import { PLAN_OPTIONS } from "@/lib/journal";
import { JournalFlow } from "../JournalFlow";

interface JournalStatusCardProps {
  trade: {
    id: string;
    journal_status?: string | null;
    strategy?: string | null;
    emotions?: string[] | null;
    confidence_level?: number | string | null;
    plan_adherence?: string | null;
    execution_rating?: number | null;
  };
  onChanged: () => void;
}

export function JournalStatusCard({
  trade,
  onChanged,
}: JournalStatusCardProps) {
  const [open, setOpen] = useState(false);
  const incomplete = trade.journal_status === "incomplete";

  if (!trade.journal_status) return null;

  const plan = PLAN_OPTIONS.find(
    (p) => p.value === trade.plan_adherence,
  )?.label;

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className={`rounded-2xl border p-4 sm:p-5 ${
          incomplete
            ? "border-amber-500/30 bg-amber-500/5"
            : "border-border bg-card"
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                incomplete
                  ? "bg-amber-500/15 text-amber-500"
                  : "bg-primary/15 text-primary"
              }`}
            >
              {incomplete ? (
                <PenLine className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-bold text-foreground">Journal</p>
                <Badge
                  variant="outline"
                  className={`h-4 px-1.5 py-0 text-[10px] ${
                    incomplete
                      ? "border-amber-500/40 text-amber-500"
                      : "border-primary/40 text-primary"
                  }`}
                >
                  {incomplete ? "Incomplete" : "Complete"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {incomplete
                  ? "Add your strategy, mindset and execution to finish this journal."
                  : [
                      plan,
                      trade.execution_rating
                        ? `Execution ${trade.execution_rating}/10`
                        : null,
                      trade.confidence_level
                        ? `Confidence ${trade.confidence_level}/10`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant={incomplete ? "default" : "outline"}
            className="h-9 w-full sm:w-auto font-semibold"
            onClick={() => setOpen(true)}
          >
            {incomplete ? "Complete Journal" : "Edit Journal"}
          </Button>
        </div>

        {!incomplete &&
          (trade.strategy || (trade.emotions && trade.emotions.length > 0)) && (
            <div className="mt-4 space-y-3 border-t border-border/60 pt-4">
              {trade.strategy && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">
                    Strategy
                  </p>
                  <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                    {trade.strategy}
                  </p>
                </div>
              )}
              {trade.emotions && trade.emotions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {trade.emotions.map((e) => (
                    <span
                      key={e}
                      className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-semibold text-foreground"
                    >
                      {e}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
      </motion.div>

      <JournalFlow
        tradeId={trade.id}
        open={open}
        onOpenChange={setOpen}
        onCompleted={onChanged}
      />
    </>
  );
}
