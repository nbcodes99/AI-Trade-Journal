"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { animate, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Brain,
  Download,
  Lock,
  Minus,
  RefreshCw,
  Shield,
  Sparkles,
  Target,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import {
  DRAG_TEXT,
  LIFT_TEXT,
  computeHealthScore,
  collapseGroups,
  type HealthScore,
} from "@/lib/healthScore";
import { changeText } from "@/lib/insightReport";
import { analyse, type CoachRules } from "@/lib/coachAnalysis";
import { buildCoachPdf } from "@/lib/coachPdf";
import {
  buildCoachPrompt,
  hasUsableCoach,
  parseCoach,
  type CoachOutput,
} from "@/lib/coachReport";
import { PlanSection } from "../components/insights/PlanSection";
import { MistakesSection } from "../components/insights/MistakesSection";
import { BehaviourSection } from "../components/insights/BehaviourSection";

const MIN_TRADES = 15;
const COOLDOWN_HOURS = 2;
const REFRESH_AFTER_NEW_TRADES = 5;

const toneFor = (score: number) =>
  score >= 55
    ? {
        stroke: "hsl(var(--primary))",
        text: "text-primary",
        badge: "border-primary/30 bg-primary/10 text-primary",
      }
    : score >= 35
      ? {
          stroke: "#f59e0b",
          text: "text-amber-500",
          badge: "border-amber-500/30 bg-amber-500/10 text-amber-500",
        }
      : {
          stroke: "hsl(var(--destructive))",
          text: "text-destructive",
          badge: "border-destructive/30 bg-destructive/10 text-destructive",
        };

function PageHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="border-b border-border bg-background/80 backdrop-blur-sm px-4 sm:px-6 py-4">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-xl font-bold text-foreground">AI Insights</h1>
        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
      </div>
    </div>
  );
}

function LockedState() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <PageHeader subtitle="AI-powered insights into your trading patterns" />
      <div className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <div className="max-w-md w-full space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="rounded-3xl border border-border bg-card p-6 sm:p-8 text-center"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 border border-primary/20 mx-auto mb-4">
              <Lock className="h-6 w-6 text-primary" />
            </div>
            <h2 className="text-xl font-extrabold text-foreground mb-2">
              Pro feature
            </h2>
            <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
              Upgrade to Pro to see how you really trade, the mistakes you
              repeat and a plan to fix them, built from your own trades.
            </p>
            <Link href="/checkout">
              <Button className="w-full gap-2 font-bold h-11">
                <Sparkles className="h-4 w-4" /> Upgrade to Pro
              </Button>
            </Link>
            <p className="text-xs text-muted-foreground mt-3">
              14-day money back guarantee · Cancel anytime
            </p>
          </motion.div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { icon: Brain, title: "Behaviour" },
              { icon: Target, title: "Mistakes" },
              { icon: Shield, title: "Improvement plan" },
            ].map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.08 }}
                className="rounded-2xl border border-border bg-card p-3 text-center"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 mx-auto mb-2">
                  <f.icon className="h-4 w-4 text-primary" />
                </div>
                <p className="text-[11px] font-semibold text-foreground leading-tight">
                  {f.title}
                </p>
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function NotEnoughTrades({ count }: { count: number }) {
  const needed = MIN_TRADES - count;
  const pct = Math.round((count / MIN_TRADES) * 100);
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <PageHeader subtitle="AI-powered insights into your trading patterns" />
      <div className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="max-w-md w-full text-center space-y-6"
        >
          <div className="relative mx-auto h-20 w-20">
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-primary/15 border border-primary/20">
              <Brain className="h-9 w-9 text-primary" />
            </div>
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
              className="absolute inset-0"
            >
              <div className="h-20 w-20 rounded-3xl border-2 border-dashed border-primary/25" />
            </motion.div>
          </div>
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-foreground">
              Almost ready
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Your health score needs at least{" "}
              <span className="text-foreground font-semibold">
                {MIN_TRADES} trades
              </span>
              . You have <span className="text-primary font-bold">{count}</span>
              . Log{" "}
              <span className="text-foreground font-semibold">
                {needed} more
              </span>{" "}
              to unlock it.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-foreground">Progress</span>
              <span className="font-bold text-primary">
                {count} / {MIN_TRADES}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.9, ease: "easeOut", delay: 0.2 }}
                className="h-full rounded-full bg-primary"
              />
            </div>
          </div>
          <Link href="/journal">
            <Button className="w-full gap-2 font-bold h-11">
              <BookOpen className="h-4 w-4" /> Log a trade
            </Button>
          </Link>
        </motion.div>
      </div>
    </div>
  );
}

function AnimatedNumber({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const controls = animate(0, value, {
      duration: 1.1,
      ease: "easeOut",
      onUpdate: (v) => setShown(Math.round(v)),
    });
    return () => controls.stop();
  }, [value]);
  return <>{shown}</>;
}

function ScoreRing({ score }: { score: number }) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const tone = toneFor(score);
  return (
    <div className="relative h-28 w-28 sm:h-32 sm:w-32 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth="7"
        />
        <motion.circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={tone.stroke}
          strokeWidth="7"
          strokeLinecap="round"
          initial={{ strokeDasharray: `0 ${circ}` }}
          animate={{ strokeDasharray: `${(score / 100) * circ} ${circ}` }}
          transition={{ duration: 1.2, ease: "easeOut", delay: 0.2 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-3xl sm:text-4xl font-extrabold text-foreground leading-none tabular-nums">
          <AnimatedNumber value={score} />
        </p>
        <p className="text-[10px] text-muted-foreground mt-1">/100</p>
      </div>
    </div>
  );
}

function ChangeLine({ change }: { change: number | null }) {
  const text = changeText(change);
  if (change === null || change === 0) {
    return (
      <p className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        <Minus className="h-3.5 w-3.5" /> {text}
      </p>
    );
  }
  const up = change > 0;
  return (
    <p
      className={`flex items-center gap-1.5 text-sm font-bold ${up ? "text-primary" : "text-destructive"}`}
    >
      {up ? (
        <ArrowUp className="h-3.5 w-3.5" />
      ) : (
        <ArrowDown className="h-3.5 w-3.5" />
      )}{" "}
      {text}
    </p>
  );
}

function HealthCard({
  health,
  className = "",
}: {
  health: HealthScore | null;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45 }}
      className={`relative overflow-hidden rounded-3xl border border-border bg-card ${className}`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_20%_-20%,hsl(var(--primary)/0.08),transparent)] pointer-events-none" />
      <div className="relative flex h-full flex-col justify-center p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            Your trading profile
          </p>
        </div>
        {health ? (
          <div className="flex items-center gap-4 sm:gap-6">
            <ScoreRing score={health.score} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-lg sm:text-xl font-extrabold text-foreground leading-tight">
                  Health score
                </p>
                <Badge
                  variant="outline"
                  className={`text-[10px] font-bold ${toneFor(health.score).badge}`}
                >
                  {health.label}
                </Badge>
              </div>
              <ChangeLine change={health.change} />
              <div className="space-y-1">
                {health.drag && (
                  <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                    <ArrowDown className="h-3 w-3 text-destructive shrink-0 mt-0.5" />
                    <span>{DRAG_TEXT[health.drag]}</span>
                  </p>
                )}
                {health.lift && (
                  <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                    <ArrowUp className="h-3 w-3 text-primary shrink-0 mt-0.5" />
                    <span>{LIFT_TEXT[health.lift]}</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Your trades need dates before they can be scored.
          </p>
        )}
        <p className="hidden sm:block text-[11px] text-muted-foreground mt-4 leading-relaxed">
          {health
            ? `Based on your ${health.tradeCount} most recent trades. `
            : ""}
          It goes up when you follow your plan, finish your journals and stay in
          control. It drops when you don't.
        </p>
      </div>
    </motion.div>
  );
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div className="pt-2">
      <h2 className="text-base sm:text-lg font-extrabold text-foreground leading-tight">
        {title}
      </h2>
      <p className="hidden sm:block text-xs text-muted-foreground mt-0.5">
        {subtitle}
      </p>
    </div>
  );
}

export default function Insights() {
  const { session } = useAuth();
  const userId = session?.user?.id;
  const accessToken = (session as any)?.access_token as string | undefined;

  const [trades, setTrades] = useState<any[]>([]);
  const [rules, setRules] = useState<CoachRules>({});
  const [loading, setLoading] = useState(true);
  const [isPro, setIsPro] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [coach, setCoach] = useState<CoachOutput | null>(null);
  const [lastGeneratedAt, setLastGeneratedAt] = useState<string | null>(null);
  const [lastTradeCount, setLastTradeCount] = useState(0);
  const autoRan = useRef(false);

  useEffect(() => {
    if (!userId) return;
    const load = async () => {
      setLoading(true);
      const [tradesRes, profileRes, rulesRes] = await Promise.all([
        supabase
          .from("trades")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        supabase
          .from("profiles")
          .select(
            "plan, ai_insights_sections, insights_generated_at, insights_trade_count",
          )
          .eq("id", userId)
          .single(),
        supabase
          .from("risk_rules")
          .select("max_trades_per_day, max_position_size")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);
      setTrades(tradesRes.data || []);
      setIsPro(profileRes.data?.plan === "pro");
      if (rulesRes?.data) {
        setRules({
          maxTradesPerDay: rulesRes.data.max_trades_per_day ?? null,
          maxPositionSize: rulesRes.data.max_position_size ?? null,
        });
      }
      if (hasUsableCoach(profileRes.data?.ai_insights_sections)) {
        setCoach(profileRes.data.ai_insights_sections);
        setLastGeneratedAt(profileRes.data.insights_generated_at || null);
        setLastTradeCount(profileRes.data.insights_trade_count || 0);
      }
      setLoading(false);
    };
    load();
  }, [userId]);

  const merged = useMemo(() => collapseGroups(trades) as any[], [trades]);
  const health = useMemo(() => computeHealthScore(trades), [trades]);
  const analysis = useMemo(() => analyse(trades, rules), [trades, rules]);

  const generate = async (manual: boolean) => {
    if (aiLoading) return;
    if (manual && lastGeneratedAt) {
      const hoursSince =
        (Date.now() - new Date(lastGeneratedAt).getTime()) / 3_600_000;
      if (hoursSince < COOLDOWN_HOURS) {
        const minutesLeft = Math.ceil((COOLDOWN_HOURS - hoursSince) * 60);
        toast.error(
          `Cooldown active. Try again in ${minutesLeft} minute${minutesLeft !== 1 ? "s" : ""}.`,
        );
        return;
      }
    }
    setAiLoading(true);
    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken || ""}`,
        },
        body: JSON.stringify({
          prompt: buildCoachPrompt(analysis, analysis.window.trades),
        }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || "API request failed");
      }
      const data = await response.json();
      const parsed = parseCoach(data.result || "", analysis);
      if (!parsed)
        throw new Error(
          "The coaching came back in an unexpected format. Try again.",
        );
      const now = new Date().toISOString();
      const { error: saveError } = await supabase
        .from("profiles")
        .update({
          ai_insights_sections: parsed,
          insights_generated_at: now,
          insights_trade_count: merged.length,
        })
        .eq("id", userId);
      if (saveError) {
        console.error("Saving the coaching failed:", saveError);
        toast.error(`Coaching written but not saved: ${saveError.message}`);
      }
      setCoach(parsed);
      setLastGeneratedAt(now);
      setLastTradeCount(merged.length);
    } catch (error: any) {
      toast.error(error?.message || "Failed to write your coaching.");
    }
    setAiLoading(false);
  };

  const downloadPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const pdf = await buildCoachPdf({
        health,
        windowLabel: analysis.window.label,
        findings: analysis.findings,
        notes: coach?.behaviour ?? {},
        mistakes: analysis.mistakes,
        plan: coach?.plan ?? analysis.plan,
      });
      pdf.save(`glint-insights-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch {
      toast.error("Could not create the PDF. Try again.");
    }
    setPdfBusy(false);
  };

  useEffect(() => {
    if (loading || !isPro || merged.length < MIN_TRADES || autoRan.current)
      return;
    if (
      !hasUsableCoach(coach) ||
      merged.length - lastTradeCount >= REFRESH_AFTER_NEW_TRADES
    ) {
      autoRan.current = true;
      generate(false);
    }
  }, [loading, isPro, merged.length]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="space-y-3 text-center">
          <div className="h-10 w-10 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground">
            Loading your insights...
          </p>
        </div>
      </div>
    );
  }

  if (!isPro) return <LockedState />;
  if (merged.length < MIN_TRADES)
    return <NotEnoughTrades count={merged.length} />;

  const notes = coach?.behaviour ?? {};
  const plan = coach?.plan ?? analysis.plan;

  return (
    <section className="min-h-screen bg-background">
      <div className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-10 px-4 sm:px-6 py-3 sm:py-4">
        <div className="flex items-center justify-between gap-3 max-w-3xl mx-auto">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 shrink-0">
              <Brain className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-foreground leading-tight text-center md:text-left">
                AI Insights
              </h1>
              <p className="text-xs text-muted-foreground truncate text-center md:text-left hidden md:block">
                {lastGeneratedAt
                  ? `Updated ${formatDistanceToNow(new Date(lastGeneratedAt), { addSuffix: true })}`
                  : "AI-powered insights into your trading patterns"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              data-testid="window-pill"
              className="hidden sm:inline-flex h-9 items-center rounded-lg border border-border bg-muted/30 px-3 text-xs font-medium text-muted-foreground"
            >
              {analysis.window.label}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Download PDF"
              className="h-9 w-9 px-0 sm:w-auto sm:px-3 gap-2"
              onClick={downloadPdf}
              disabled={pdfBusy}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">PDF</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Generate report"
              className="h-9 w-9 px-0 sm:w-auto sm:px-3 gap-2 border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
              onClick={() => generate(true)}
              disabled={aiLoading}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${aiLoading ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">
                {aiLoading ? "Writing..." : "Generate Report"}
              </span>
            </Button>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-4">
        <HealthCard health={health} />

        <SectionHeading
          title="Behaviour"
          subtitle="What your trades say about how you trade, and what your journals say about why"
        />
        <BehaviourSection findings={analysis.findings} notes={notes} />

        <SectionHeading
          title="Mistakes"
          subtitle="The errors you keep repeating"
        />
        <MistakesSection rows={analysis.mistakes} />

        <SectionHeading
          title="Improvement"
          subtitle="Three things to work on, in order"
        />
        <PlanSection items={plan} />
      </div>
    </section>
  );
}
