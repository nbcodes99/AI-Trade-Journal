"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Check, Layers, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/tradeCalculations";
import type { MergeCandidate } from "@/lib/journal";

interface MergePositionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: string;
  isBuy: boolean;
  candidates: MergeCandidate[];
  busy: boolean;
  onConfirm: (leadIds: string[]) => void;
}

export function MergePositionsDialog({
  open,
  onOpenChange,
  asset,
  isBuy,
  candidates,
  busy,
  onConfirm,
}: MergePositionsDialogProps) {
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (open) setSelected([]);
  }, [open]);

  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const picked = candidates.filter((c) => selected.includes(c.lead_id));
  const pickedPositions = picked.reduce((sum, c) => sum + c.positions, 0);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        className="flex max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-h-[85dvh] sm:max-w-md sm:rounded-2xl"
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="border-b border-border px-5 pb-4 pt-5 pr-12">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Layers className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold">
                Combine positions
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Other {asset} {isBuy ? "buys" : "sells"} you haven&apos;t
                journaled yet
              </DialogDescription>
            </div>
          </div>
        </div>

        <div
          className="flex-1 space-y-2 overflow-y-auto p-4"
          data-testid="merge-candidate-list"
        >
          {candidates.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No other positions to combine.
            </p>
          ) : (
            candidates.map((c) => {
              const active = selected.includes(c.lead_id);
              const pnl = Number(c.total_pnl) || 0;
              const lots =
                Math.round((Number(c.total_volume) || 0) * 100) / 100;
              return (
                <button
                  key={c.group_id}
                  type="button"
                  role="checkbox"
                  aria-checked={active}
                  data-testid="merge-candidate"
                  onClick={() => toggle(c.lead_id)}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all ${
                    active
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/40 hover:bg-muted/40"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/40"
                    }`}
                  >
                    {active && <Check className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {c.opened_at
                        ? format(new Date(c.opened_at), "MMM d · HH:mm")
                        : "No date"}
                      {c.entry !== null &&
                        c.entry !== undefined &&
                        ` · entry ${Number(c.entry)}`}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {c.positions > 1 ? `${c.positions} positions · ` : ""}
                      {lots} lots
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-extrabold ${
                      pnl > 0
                        ? "text-primary"
                        : pnl < 0
                          ? "text-destructive"
                          : "text-foreground"
                    }`}
                  >
                    {formatMoney(pnl, true)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-background px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="min-w-36 gap-1.5 font-semibold"
            disabled={busy || selected.length === 0}
            onClick={() => onConfirm(picked.map((c) => c.lead_id))}
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Combining…
              </>
            ) : (
              `Combine${pickedPositions > 0 ? ` ${pickedPositions}` : ""}`
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
