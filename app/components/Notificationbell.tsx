"use client";

import { useState } from "react";
import { format } from "date-fns";
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/session";
import { useIncompleteJournals } from "@/lib/useIncompleteJournals";
import { formatMoney } from "@/lib/tradeCalculations";
import { JournalFlow } from "./JournalFlow";

export function NotificationBell() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const { count, items, loading, refresh, removeLocal } =
    useIncompleteJournals(userId);

  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTradeId, setActiveTradeId] = useState<string | null>(null);
  const [flowOpen, setFlowOpen] = useState(false);

  const badgeText = count > 99 ? "99+" : String(count);

  const openTrade = (id: string) => {
    setActiveTradeId(id);
    setPanelOpen(false);
    setFlowOpen(true);
  };

  return (
    <>
      <Popover
        open={panelOpen}
        onOpenChange={(next) => {
          setPanelOpen(next);
          if (next) refresh();
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={
              count > 0
                ? `Notifications, ${count} incomplete journals`
                : "Notifications"
            }
            className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border/60 bg-muted/40 text-muted-foreground transition-all duration-150 hover:bg-muted hover:text-foreground"
          >
            <Bell className="h-4 w-4" />
            {count > 0 && (
              <span
                data-testid="notification-badge"
                className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-extrabold leading-none text-destructive-foreground ring-2 ring-background"
              >
                {badgeText}
              </span>
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="end"
          sideOffset={8}
          className="w-[min(92vw,24rem)] overflow-hidden rounded-2xl p-0 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-bold text-foreground">Notifications</p>
          </div>

          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Incomplete Journals
            </p>
            {count > 0 && (
              <span className="text-[10px] font-bold text-muted-foreground">
                {count}
              </span>
            )}
          </div>

          <div
            className="max-h-[min(60vh,26rem)] overflow-y-auto p-2"
            data-testid="notification-list"
          >
            {loading ? (
              <div className="space-y-2 p-1">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <CheckCircle2 className="h-5 w-5 text-primary" />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  You&apos;re all caught up.
                </p>
                <p className="text-xs text-muted-foreground">
                  No incomplete journals.
                </p>
              </div>
            ) : (
              <>
                {items.map((t) => {
                  const pnl = Number(t.total_pnl) || 0;
                  const isBuy = t.trade_type === "long";
                  const whenRaw = t.closed_at || t.opened_at;
                  const volume = Number(t.total_volume) || 0;
                  return (
                    <button
                      key={t.group_id}
                      type="button"
                      data-testid="notification-item"
                      onClick={() => openTrade(t.lead_id)}
                      className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-muted"
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isBuy
                            ? "bg-primary/10 text-primary"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        {isBuy ? (
                          <TrendingUp className="h-4 w-4" />
                        ) : (
                          <TrendingDown className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-bold text-foreground">
                            {t.asset || "Trade"}
                          </p>
                          <span className="shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">
                            {isBuy ? "Buy" : "Sell"}
                          </span>
                          <span
                            className={`ml-auto shrink-0 text-xs font-extrabold ${
                              pnl > 0
                                ? "text-primary"
                                : pnl < 0
                                  ? "text-destructive"
                                  : "text-foreground"
                            }`}
                          >
                            {formatMoney(pnl, true)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {whenRaw
                            ? format(new Date(whenRaw), "MMM d, yyyy · HH:mm")
                            : "No date"}
                          {t.positions > 1 &&
                            ` · ${t.positions} positions · ${volume} lots`}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <Badge
                            variant="outline"
                            className="h-4 border-amber-500/40 px-1.5 py-0 text-[10px] text-amber-500"
                          >
                            Incomplete
                          </Badge>
                          <span className="flex items-center gap-0.5 text-[11px] font-semibold text-primary">
                            Complete Journal
                            <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                {count > items.length && (
                  <p className="px-3 py-2 text-center text-[11px] text-muted-foreground">
                    Showing the latest {items.length} of {count}
                  </p>
                )}
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <JournalFlow
        tradeId={activeTradeId}
        open={flowOpen}
        onOpenChange={setFlowOpen}
        onCompleted={(id) => {
          removeLocal(id);
          refresh();
        }}
      />
    </>
  );
}
