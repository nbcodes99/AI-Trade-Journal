"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { format } from "date-fns";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Trash2,
  Calendar,
  Target,
  Zap,
  Brain,
  DollarSign,
  Hash,
  Clock,
  Activity,
  StickyNote,
  ImageIcon,
  AlertTriangle,
  Copy,
  Layers,
  Link2,
  ShieldCheck,
  Timer,
  Gauge,
  Crosshair,
  ExternalLink,
} from "lucide-react";
import { PLAN_OPTIONS } from "@/lib/journal";
import {
  EXIT_LABEL,
  confidenceOf,
  decimalsOf,
  directionOf,
  durationMs,
  emotionList,
  executionOf,
  exitKind,
  formatDuration,
  formatMoneySigned,
  formatPrice,
  formatR,
  ladderMarkers,
  parseTags,
  plannedRR,
  priceMove,
  realizedR,
  sourceLabel,
  strategyText,
  summarizeGroup,
  toNum,
  type TradeRow,
} from "@/lib/tradeDetail";
import { JournalStatusCard } from "@/app/components/journal/JournalStatusCard";

const LADDER_HEIGHT = 288;

const tone = (n: number | null) =>
  n === null || n === 0
    ? "text-muted-foreground"
    : n > 0
      ? "text-primary"
      : "text-destructive";

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, delay, ease: "easeOut" as const },
});

function Panel({
  title,
  icon: Icon,
  aside,
  delay = 0,
  children,
}: {
  title: string;
  icon: any;
  aside?: React.ReactNode;
  delay?: number;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      {...fadeUp(delay)}
      className="rounded-2xl border border-border bg-card overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border/60 bg-muted/20">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15">
            <Icon className="h-3.5 w-3.5 text-primary" />
          </div>
          <p className="text-sm font-bold text-foreground truncate">{title}</p>
        </div>
        {aside}
      </div>
      <div className="px-4 sm:px-5">{children}</div>
    </motion.div>
  );
}

function Row({
  label,
  value,
  icon: Icon,
  color,
  mono,
}: {
  label: string;
  value: React.ReactNode;
  icon?: any;
  color?: string;
  mono?: boolean;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex items-center justify-between gap-4 py-3 border-b border-border/50 last:border-0">
      <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
        {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
        <span className="truncate">{label}</span>
      </div>
      <span
        className={`text-sm font-semibold text-right break-words max-w-[62%] ${mono ? "font-mono tabular-nums" : ""} ${color || "text-foreground"}`}
      >
        {value}
      </span>
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  color,
  icon: Icon,
  delay,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  color?: string;
  icon: any;
  delay: number;
}) {
  return (
    <motion.div
      {...fadeUp(delay)}
      className="rounded-2xl border border-border bg-card p-4"
    >
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          {label}
        </p>
        <Icon className="h-3.5 w-3.5 text-muted-foreground/70" />
      </div>
      <p
        className={`text-xl sm:text-2xl font-extrabold tabular-nums leading-tight break-words ${color || "text-foreground"}`}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
    </motion.div>
  );
}

function Meter({
  label,
  value,
  max,
  icon: Icon,
}: {
  label: string;
  value: number;
  max: number;
  icon: any;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="py-3.5 border-b border-border/50 last:border-0">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon className="h-3.5 w-3.5" />
          {label}
        </div>
        <span className="text-sm font-semibold text-foreground tabular-nums">
          {value}
          <span className="text-muted-foreground font-medium">/{max}</span>
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="h-full rounded-full bg-primary"
        />
      </div>
    </div>
  );
}

function PriceLadder({
  trade,
  win,
  loss,
}: {
  trade: TradeRow;
  win: boolean;
  loss: boolean;
}) {
  const markers = useMemo(() => ladderMarkers(trade), [trade]);
  if (markers.length === 0) return null;

  const y = (pct: number) => ((100 - pct) / 100) * LADDER_HEIGHT;
  const entry = markers.find((m) => m.key === "entry");
  const exit = markers.find((m) => m.key === "exit");
  const decimals = decimalsOf(...markers.map((m) => m.price));
  const exitColor = win
    ? "bg-primary"
    : loss
      ? "bg-destructive"
      : "bg-muted-foreground";
  const dot = (key: string) =>
    key === "tp"
      ? "border-primary bg-background"
      : key === "sl"
        ? "border-destructive bg-background"
        : key === "entry"
          ? "border-foreground bg-foreground"
          : `border-transparent ${exitColor}`;
  const text = (key: string) =>
    key === "tp"
      ? "text-primary"
      : key === "sl"
        ? "text-destructive"
        : "text-foreground";

  return (
    <div
      className="relative w-full py-4"
      style={{ height: LADDER_HEIGHT + 32 }}
    >
      <div className="relative w-full" style={{ height: LADDER_HEIGHT }}>
        <div className="absolute left-5 top-0 bottom-0 w-px bg-border" />
        {entry && exit && (
          <motion.div
            initial={{ opacity: 0, scaleY: 0 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            style={{
              top: Math.min(y(entry.pct), y(exit.pct)),
              height: Math.max(3, Math.abs(y(entry.pct) - y(exit.pct))),
              transformOrigin: "top",
            }}
            className={`absolute left-[17px] w-[7px] rounded-full ${exitColor} opacity-70`}
          />
        )}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {markers.map((m) => (
            <line
              key={m.key}
              x1={26}
              y1={y(m.pct)}
              x2={64}
              y2={y(m.labelPct)}
              className="stroke-border"
              strokeWidth={1}
            />
          ))}
        </svg>
        {markers.map((m, i) => (
          <motion.div
            key={m.key}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, delay: 0.1 + i * 0.07 }}
          >
            <span
              className={`absolute h-3 w-3 rounded-full border-2 ${dot(m.key)}`}
              style={{ left: 14.5, top: y(m.pct) - 6 }}
            />
            <div
              className="absolute flex items-baseline gap-2 whitespace-nowrap"
              style={{ left: 72, top: y(m.labelPct) - 10 }}
            >
              <span className={`text-sm font-bold ${text(m.key)}`}>
                {m.label}
              </span>
              <span className="text-sm font-mono tabular-nums text-muted-foreground">
                {m.price.toFixed(decimals)}
              </span>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Chip({
  children,
  strong,
}: {
  children: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <span
      className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${
        strong
          ? "border-primary/20 bg-primary/5 text-primary"
          : "border-border bg-muted/40 text-muted-foreground"
      }`}
    >
      {children}
    </span>
  );
}

const fmtTime = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : format(d, "MMM d, yyyy · HH:mm");
};

export default function TradeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  const [trade, setTrade] = useState<TradeRow | null>(null);
  const [group, setGroup] = useState<TradeRow[]>([]);
  const [account, setAccount] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);

  const loadTrade = useCallback(async () => {
    const { data, error } = await supabase
      .from("trades")
      .select("*")
      .eq("id", id)
      .single();
    if (error || !data) {
      toast.error("Trade not found.");
      routerRef.current.push("/trades");
      return;
    }
    const row = data as TradeRow;
    setTrade(row);
    setLoading(false);

    if (row.journal_group_id && row.user_id) {
      const { data: rows } = await supabase
        .from("trades")
        .select(
          "id, entry, exit, position_size, pnl, commission, opened_at, closed_at, trade_type",
        )
        .eq("journal_group_id", row.journal_group_id)
        .eq("user_id", row.user_id)
        .order("opened_at", { ascending: true, nullsFirst: false });
      setGroup((rows as TradeRow[] | null) ?? []);
    } else {
      setGroup([]);
    }

    if (row.broker_connection_id) {
      const { data: conn } = await supabase
        .from("broker_connections")
        .select("broker_display_name, broker, account_login")
        .eq("id", row.broker_connection_id)
        .maybeSingle();
      if (conn) {
        const name =
          (conn as any).broker_display_name || (conn as any).broker || "Broker";
        setAccount(`${name} · ${(conn as any).account_login}`);
      }
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    loadTrade();
  }, [id, loadTrade]);

  const handleDelete = async () => {
    if (!trade) return;
    setDeleting(true);
    const { error } = await supabase.from("trades").delete().eq("id", id);
    if (error) {
      toast.error("Failed to delete trade.");
      setDeleting(false);
      return;
    }
    toast.success("Trade deleted.");
    router.push("/trades");
  };

  const copyId = async () => {
    if (!trade) return;
    try {
      await navigator.clipboard.writeText(trade.id);
      toast.success("Trade ID copied.");
    } catch {
      toast.error("Could not copy.");
    }
  };

  if (loading) {
    return (
      <section className="min-h-screen bg-background">
        <div className="border-b border-border px-4 sm:px-6 py-4">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-8 w-32 rounded-md" />
          </div>
        </div>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
          <Skeleton className="h-40 w-full rounded-3xl" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      </section>
    );
  }

  if (!trade) return null;

  const pnl = toNum(trade.pnl);
  const roi = toNum(trade.roi);
  const isWin = trade.result === "win";
  const isLoss = trade.result === "loss";
  const dir = directionOf(trade);
  const opened = trade.opened_at || null;
  const closed = trade.closed_at || null;
  const dur = formatDuration(durationMs(opened, closed));
  const fallbackDate = trade.date || trade.created_at || null;
  const headline = closed || opened || fallbackDate;
  const headlineDate = headline ? new Date(headline) : null;
  const validHeadline =
    headlineDate && !Number.isNaN(headlineDate.getTime()) ? headlineDate : null;

  const move = priceMove(trade);
  const rr = plannedRR(trade);
  const rReal = realizedR(trade);
  const kind = exitKind(trade);
  const entryNum = toNum(trade.entry);
  const exitNum = toNum(trade.exit);
  const moveDecimals = decimalsOf(entryNum, exitNum);
  const strategy = strategyText(trade);
  const emotions = emotionList(trade);
  const confidence = confidenceOf(trade);
  const execution = executionOf(trade);
  const plan = PLAN_OPTIONS.find((p) => p.value === trade.plan_adherence);
  const planTone =
    plan?.value === "followed_completely" || plan?.value === "mostly_followed"
      ? "text-primary"
      : plan?.value === "deviated_significantly" ||
          plan?.value === "no_clear_plan"
        ? "text-destructive"
        : "text-foreground";
  const tags = parseTags(trade.confluence_tags);
  const commission = toNum(trade.commission);
  const balance = toNum(trade.account_balance);
  const sizeNum = toNum(trade.position_size);
  const groupSummary = group.length > 1 ? summarizeGroup(group) : null;
  const synced = trade.source === "broker_sync";
  const hasJournal = !!(
    strategy ||
    emotions.length ||
    confidence !== null ||
    execution ||
    plan ||
    trade.notes
  );

  return (
    <section className="min-h-screen bg-background">
      <div className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-10 px-4 sm:px-6 py-3.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <button
            onClick={() => router.back()}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground gap-2"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Delete Trade</span>
                <span className="sm:hidden">Delete</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this trade?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently remove this trade and all its data from
                  your journal. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDelete}
                  disabled={deleting}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2"
                >
                  {deleting ? (
                    <span className="flex items-center gap-2">
                      <span className="h-4 w-4 border-2 border-destructive-foreground/30 border-t-destructive-foreground rounded-full animate-spin" />
                      Deleting...
                    </span>
                  ) : (
                    "Yes, delete it"
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <motion.div
          {...fadeUp()}
          className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 sm:p-6"
        >
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-20%,hsl(var(--primary)/0.07),transparent)] pointer-events-none" />
          <div className="relative flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="space-y-3 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight break-all">
                  {trade.asset || "Unknown"}
                </h1>
                {dir !== 0 && (
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                      dir === 1
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-destructive/30 bg-destructive/10 text-destructive"
                    }`}
                  >
                    {dir === 1 ? (
                      <TrendingUp className="h-3 w-3" />
                    ) : (
                      <TrendingDown className="h-3 w-3" />
                    )}
                    {dir === 1 ? "LONG" : "SHORT"}
                  </div>
                )}
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase ${
                    isWin
                      ? "bg-primary/15 text-primary"
                      : isLoss
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${isWin ? "bg-primary" : isLoss ? "bg-destructive" : "bg-muted-foreground"}`}
                  />
                  {trade.result || "—"}
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                {validHeadline
                  ? format(validHeadline, "EEEE, MMMM d, yyyy")
                  : "No date"}
                {trade.session ? ` · ${trade.session} session` : ""}
                {trade.timeframe ? ` · ${trade.timeframe}` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                <Chip>{sourceLabel(trade)}</Chip>
                {strategy && (
                  <Chip strong>
                    {strategy.length > 40
                      ? `${strategy.slice(0, 40)}…`
                      : strategy}
                  </Chip>
                )}
                {emotions.slice(0, 3).map((e) => (
                  <Chip key={e}>{e}</Chip>
                ))}
                {trade.market_condition && (
                  <Chip>{trade.market_condition}</Chip>
                )}
              </div>
            </div>
            <div className="sm:text-right shrink-0">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-1">
                Net P&L
              </p>
              <p
                className={`text-3xl sm:text-4xl font-extrabold tabular-nums ${tone(pnl)}`}
              >
                {pnl === null ? "—" : formatMoneySigned(pnl)}
              </p>
              {roi !== null && (
                <p
                  className={`text-sm font-semibold mt-1 tabular-nums ${tone(roi)}`}
                >
                  {roi > 0 ? "+" : ""}
                  {roi.toFixed(2)}% ROI
                </p>
              )}
            </div>
          </div>
        </motion.div>

        <JournalStatusCard trade={trade as any} onChanged={loadTrade} />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tile
            label="Duration"
            value={dur || "—"}
            sub={opened && closed ? "Open to close" : "Times not recorded"}
            icon={Timer}
            delay={0.05}
          />
          <Tile
            label="Position size"
            value={sizeNum === null ? "—" : `${sizeNum} lots`}
            sub={
              groupSummary
                ? `${groupSummary.positions} positions combined`
                : "Single position"
            }
            icon={Layers}
            delay={0.08}
          />
          <Tile
            label="Result in R"
            value={formatR(rReal) || "—"}
            color={tone(rReal)}
            sub={rReal === null ? "Needs a stop loss" : "Price move ÷ risk"}
            icon={Gauge}
            delay={0.11}
          />
          <Tile
            label="Planned R:R"
            value={rr === null ? "—" : `1 : ${rr.toFixed(2)}`}
            sub={
              rr === null ? "Needs stop loss and take profit" : "Reward to risk"
            }
            icon={Crosshair}
            delay={0.14}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-4 min-w-0">
            {ladderMarkers(trade).length > 0 && (
              <Panel
                title="Price levels"
                icon={Activity}
                delay={0.16}
                aside={
                  kind && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        kind === "take_profit"
                          ? "bg-primary/15 text-primary"
                          : kind === "stop_loss"
                            ? "bg-destructive/15 text-destructive"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {EXIT_LABEL[kind]}
                    </span>
                  )
                }
              >
                <PriceLadder trade={trade} win={isWin} loss={isLoss} />
              </Panel>
            )}

            <Panel title="Execution" icon={DollarSign} delay={0.18}>
              <Row
                label="Entry price"
                value={entryNum === null ? null : formatPrice(entryNum)}
                icon={TrendingUp}
                mono
              />
              <Row
                label="Exit price"
                value={exitNum === null ? null : formatPrice(exitNum)}
                icon={TrendingDown}
                mono
              />
              <Row
                label="Stop loss"
                value={
                  toNum(trade.stop_loss)
                    ? formatPrice(trade.stop_loss)
                    : "Not set"
                }
                icon={AlertTriangle}
                color={
                  toNum(trade.stop_loss) ? undefined : "text-muted-foreground"
                }
                mono
              />
              <Row
                label="Take profit"
                value={
                  toNum(trade.take_profit)
                    ? formatPrice(trade.take_profit)
                    : "Not set"
                }
                icon={Target}
                color={
                  toNum(trade.take_profit) ? undefined : "text-muted-foreground"
                }
                mono
              />
              <Row
                label="Price move"
                value={
                  move === null
                    ? null
                    : `${move > 0 ? "+" : ""}${move.toFixed(moveDecimals)}`
                }
                icon={Activity}
                color={tone(move)}
                mono
              />
              <Row
                label="Exit type"
                value={kind ? EXIT_LABEL[kind] : null}
                icon={Crosshair}
              />
              <Row
                label="Position size"
                value={sizeNum === null ? null : `${sizeNum} lots`}
                icon={Layers}
              />
            </Panel>

            {groupSummary && (
              <Panel
                title={`Positions in this trade (${groupSummary.positions})`}
                icon={Layers}
                delay={0.2}
                aside={
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {groupSummary.volume.toFixed(2)} lots
                  </span>
                }
              >
                <div className="overflow-x-auto -mx-4 sm:-mx-5">
                  <table className="w-full min-w-[460px] text-sm">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border/50">
                        <th className="text-left font-semibold px-4 sm:px-5 py-2.5">
                          Opened
                        </th>
                        <th className="text-right font-semibold py-2.5">
                          Lots
                        </th>
                        <th className="text-right font-semibold py-2.5">
                          Entry
                        </th>
                        <th className="text-right font-semibold py-2.5">
                          Exit
                        </th>
                        <th className="text-right font-semibold px-4 sm:px-5 py-2.5">
                          P&L
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.map((g) => {
                        const gp = toNum(g.pnl);
                        const current = g.id === trade.id;
                        return (
                          <tr
                            key={g.id}
                            className={`border-b border-border/40 last:border-0 ${current ? "bg-primary/5" : ""}`}
                          >
                            <td className="px-4 sm:px-5 py-2.5 text-muted-foreground whitespace-nowrap">
                              {g.opened_at
                                ? format(new Date(g.opened_at), "MMM d, HH:mm")
                                : "—"}
                            </td>
                            <td className="py-2.5 text-right tabular-nums">
                              {toNum(g.position_size) ?? "—"}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums">
                              {formatPrice(g.entry)}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums">
                              {formatPrice(g.exit)}
                            </td>
                            <td
                              className={`px-4 sm:px-5 py-2.5 text-right font-semibold tabular-nums ${tone(gp)}`}
                            >
                              {formatMoneySigned(gp)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-border bg-muted/20 font-bold">
                        <td className="px-4 sm:px-5 py-2.5 text-foreground">
                          Combined
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {groupSummary.volume.toFixed(2)}
                        </td>
                        <td />
                        <td />
                        <td
                          className={`px-4 sm:px-5 py-2.5 text-right tabular-nums ${tone(groupSummary.pnl)}`}
                        >
                          {formatMoneySigned(groupSummary.pnl)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Panel>
            )}

            <Panel title="Strategy & psychology" icon={Brain} delay={0.22}>
              {hasJournal ||
              trade.market_condition ||
              trade.session ||
              trade.timeframe ||
              tags.length > 0 ? (
                <>
                  {strategy && (
                    <div className="py-3.5 border-b border-border/50">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1.5">
                        <Target className="h-3.5 w-3.5" />
                        Strategy / setup
                      </div>
                      <p className="text-sm font-semibold text-foreground leading-relaxed whitespace-pre-wrap break-words">
                        {strategy}
                      </p>
                    </div>
                  )}
                  {emotions.length > 0 && (
                    <div className="py-3.5 border-b border-border/50">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
                        <Brain className="h-3.5 w-3.5" />
                        Emotions
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {emotions.map((e) => (
                          <Chip key={e}>{e}</Chip>
                        ))}
                      </div>
                    </div>
                  )}
                  {confidence !== null && (
                    <Meter
                      label="Confidence"
                      value={confidence}
                      max={10}
                      icon={Zap}
                    />
                  )}
                  {execution && (
                    <Meter
                      label="Execution rating"
                      value={execution.value}
                      max={execution.max}
                      icon={Gauge}
                    />
                  )}
                  <Row
                    label="Plan adherence"
                    value={plan?.label}
                    icon={ShieldCheck}
                    color={planTone}
                  />
                  <Row
                    label="Market condition"
                    value={trade.market_condition}
                    icon={Activity}
                  />
                  <Row label="Session" value={trade.session} icon={Clock} />
                  <Row label="Timeframe" value={trade.timeframe} icon={Clock} />
                  {tags.length > 0 && (
                    <div className="py-3.5">
                      <p className="text-sm text-muted-foreground mb-2">
                        Confluence factors
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <Chip key={tag} strong>
                            {tag}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="py-6 text-sm text-muted-foreground">
                  No journal answers yet. Complete the journal above to record
                  the strategy, emotions and execution for this trade.
                </p>
              )}
            </Panel>

            {trade.notes && (
              <Panel title="Reflection notes" icon={StickyNote} delay={0.24}>
                <p className="text-sm text-foreground leading-relaxed py-4 whitespace-pre-wrap break-words">
                  {trade.notes}
                </p>
              </Panel>
            )}

            {trade.screenshot_url && (
              <Panel
                title="Chart screenshot"
                icon={ImageIcon}
                delay={0.26}
                // aside={
                //   <a
                //     href={trade.screenshot_url}
                //     target="_blank"
                //     rel="noopener noreferrer"
                //     className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                //   >
                //     Open <ExternalLink className="h-3 w-3" />
                //   </a>
                // }
              >
                <a
                  href={trade.screenshot_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block py-4"
                >
                  <img
                    src={trade.screenshot_url}
                    alt="Trade chart screenshot"
                    className="w-full rounded-xl border border-border object-contain max-h-[560px] bg-muted/20"
                    loading="lazy"
                  />
                </a>
              </Panel>
            )}
          </div>

          <div className="space-y-4 min-w-0 lg:sticky lg:top-20">
            <Panel title="Financials" icon={DollarSign} delay={0.18}>
              <Row
                label="Net P&L"
                value={pnl === null ? null : formatMoneySigned(pnl)}
                color={tone(pnl)}
              />
              <Row
                label="ROI"
                value={
                  roi === null
                    ? null
                    : `${roi > 0 ? "+" : ""}${roi.toFixed(2)}%`
                }
                color={tone(roi)}
              />
              <Row
                label={synced ? "Commission & fees" : "Commission"}
                value={
                  commission === null || commission === 0
                    ? null
                    : formatMoneySigned(-Math.abs(commission), false)
                }
              />
              <Row
                label="Balance before trade"
                value={
                  balance === null || balance === 0
                    ? null
                    : formatMoneySigned(balance, false)
                }
              />
              {groupSummary && (
                <Row
                  label="Combined P&L"
                  value={formatMoneySigned(groupSummary.pnl)}
                  color={tone(groupSummary.pnl)}
                />
              )}
              {synced && commission !== null && commission !== 0 && (
                <p className="py-3 text-xs text-muted-foreground">
                  Net P&L already includes commission and swap.
                </p>
              )}
            </Panel>

            <Panel title="Timing" icon={Calendar} delay={0.2}>
              <Row label="Opened" value={fmtTime(opened)} icon={Clock} />
              <Row label="Closed" value={fmtTime(closed)} icon={Clock} />
              <Row label="Duration" value={dur} icon={Timer} />
              <Row
                label="Day"
                value={validHeadline ? format(validHeadline, "EEEE") : null}
                icon={Calendar}
              />
              <Row
                label="Logged in Glint"
                value={fmtTime(trade.created_at)}
                icon={Calendar}
              />
              <Row
                label="Journal completed"
                value={fmtTime(trade.journal_completed_at)}
                icon={ShieldCheck}
              />
            </Panel>

            <Panel title="Source" icon={Link2} delay={0.22}>
              <Row label="Origin" value={sourceLabel(trade)} icon={Link2} />
              <Row label="Account" value={account} icon={Hash} />
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
                  <Hash className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono text-[11px] truncate">
                    {trade.id}
                  </span>
                </div>
                <button
                  onClick={copyId}
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  aria-label="Copy trade ID"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </section>
  );
}
