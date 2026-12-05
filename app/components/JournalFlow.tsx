"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Layers,
  Loader2,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
// import { MergePositionsDialog } from "@/components/journal/MergePositionsDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/session";
import {
  formatMoney,
  getTradeDate,
  getTradePnl,
} from "@/lib/tradeCalculations";
import {
  EMOTION_OPTIONS,
  JOURNAL_STEPS,
  PLAN_OPTIONS,
  TOTAL_STEPS,
  answersFromTrade,
  emptyAnswers,
  fetchJournalGroup,
  fetchMergeCandidates,
  mergeJournalGroups,
  propagateAnswers,
  fetchJournalTrade,
  finishJournal,
  firstIncompleteStep,
  saveJournalStep,
  splitJournalGroup,
  uploadScreenshot,
  validateStep,
  type JournalAnswers,
  type JournalErrors,
  type JournalTrade,
  type MergeCandidate,
} from "@/lib/journal";
import { MergePositionsDialog } from "./Mergepositionsdialog ";

interface JournalFlowProps {
  tradeId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: (tradeId: string) => void;
}

const STEP_COPY = [
  {
    title: "What strategy did you use?",
    description:
      "Tell Glint about the trading strategy and setup behind this trade.",
  },
  {
    title: "What was your mindset?",
    description:
      "Help Glint understand how you felt before and during this trade.",
  },
  {
    title: "How well did you execute?",
    description: "Evaluate how closely you followed your trading plan.",
  },
  {
    title: "Reflect on your trade.",
    description: "Every trade is an opportunity to learn something.",
  },
];

const slideVariants = {
  enter: (dir: number) => ({ x: dir >= 0 ? 56 : -56, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir >= 0 ? -56 : 56, opacity: 0 }),
};

const textareaClass =
  "w-full min-h-[160px] rounded-xl border border-input bg-transparent px-3 py-3 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive resize-none";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="text-xs font-medium text-destructive mt-2"
    >
      {message}
    </p>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm font-semibold text-foreground mb-3">{children}</p>
  );
}

function RatingScale({
  name,
  value,
  onChange,
  lowLabel,
  highLabel,
  invalid,
  describedBy,
}: {
  name: string;
  value: number | null;
  onChange: (n: number) => void;
  lowLabel: string;
  highLabel: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div>
      <div
        role="radiogroup"
        aria-label={name}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="grid grid-cols-5 gap-2 sm:grid-cols-10"
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${n}`}
              onClick={() => onChange(n)}
              className={`h-10 rounded-lg border text-sm font-bold transition-all ${
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : invalid
                    ? "border-destructive/50 text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between mt-2 text-[11px] text-muted-foreground">
        <span>1 = {lowLabel}</span>
        <span>10 = {highLabel}</span>
      </div>
    </div>
  );
}

export function JournalFlow({
  tradeId,
  open,
  onOpenChange,
  onCompleted,
}: JournalFlowProps) {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;

  const [trade, setTrade] = useState<JournalTrade | null>(null);
  const [members, setMembers] = useState<JournalTrade[]>([]);
  const [splitting, setSplitting] = useState(false);
  const [candidates, setCandidates] = useState<MergeCandidate[]>([]);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<JournalAnswers>(emptyAnswers());
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [errors, setErrors] = useState<JournalErrors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const answersRef = useRef(answers);
  const stepRef = useRef(step);
  const fileRef = useRef<HTMLInputElement>(null);
  const completedRef = useRef(false);

  const groupId = trade?.journal_group_id ?? null;

  answersRef.current = answers;
  stepRef.current = step;

  const load = useCallback(
    async (keepPosition = false) => {
      if (!tradeId || !userId) return;
      setLoading(true);
      setLoadError(null);
      try {
        const t = await fetchJournalTrade(tradeId, userId);
        if (!t) {
          setLoadError("Trade not found or you do not have access.");
          setTrade(null);
        } else {
          const [group, nearby] = await Promise.all([
            fetchJournalGroup(t, userId),
            t.journal_status === "incomplete" && t.source === "broker_sync"
              ? fetchMergeCandidates(t.id)
              : Promise.resolve([] as MergeCandidate[]),
          ]);
          const a = answersFromTrade(t);
          setTrade(t);
          setMembers(group);
          setCandidates(nearby);
          if (!keepPosition) {
            setAnswers(a);
            setStep(
              t.journal_status === "complete" ? 0 : firstIncompleteStep(a),
            );
            setDirection(1);
            setErrors({});
          }
          dirtyRef.current = false;
          completedRef.current = false;
        }
      } catch (e: any) {
        setLoadError(e?.message || "Could not load this trade.");
      }
      setLoading(false);
    },
    [tradeId, userId],
  );

  useEffect(() => {
    if (open && tradeId) load();
    if (!open) {
      setTrade(null);
      setMembers([]);
      setCandidates([]);
      setMergeOpen(false);
      setMerging(false);
      setSplitting(false);
      setAnswers(emptyAnswers());
      setStep(0);
      setErrors({});
      setSaving(false);
      setUploading(false);
      savingRef.current = false;
    }
  }, [open, tradeId, load]);

  const update = (patch: Partial<JournalAnswers>) => {
    dirtyRef.current = true;
    setAnswers((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      (Object.keys(patch) as (keyof JournalAnswers)[]).forEach(
        (k) => delete next[k],
      );
      return next;
    });
  };

  const toggleEmotion = (emotion: string) => {
    const has = answers.emotions.includes(emotion);
    update({
      emotions: has
        ? answers.emotions.filter((e) => e !== emotion)
        : [...answers.emotions, emotion],
    });
  };

  const goTo = (target: number, dir: number) => {
    setDirection(dir);
    setStep(target);
    setErrors({});
  };

  const saveCurrent = async (): Promise<boolean> => {
    if (!tradeId || !userId) return false;
    await saveJournalStep(tradeId, userId, step, answers, groupId);
    dirtyRef.current = false;
    return true;
  };

  const handleNext = async () => {
    if (savingRef.current || uploading) return;
    const errs = validateStep(step, answers);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await saveCurrent();
      goTo(step + 1, 1);
    } catch (e: any) {
      toast.error(
        e?.message || "Could not save your answers. Please try again.",
      );
    }
    savingRef.current = false;
    setSaving(false);
  };

  const handleBack = () => {
    if (savingRef.current || step === 0) return;
    goTo(step - 1, -1);
  };

  const handleFinish = async () => {
    if (savingRef.current || uploading || !tradeId || !userId) return;
    for (let s = 0; s < TOTAL_STEPS - 1; s++) {
      const errs = validateStep(s, answers);
      if (Object.keys(errs).length > 0) {
        goTo(s, -1);
        setErrors(errs);
        return;
      }
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await finishJournal(tradeId, userId, answers, groupId);
      completedRef.current = true;
      dirtyRef.current = false;
      toast.success("Journal complete. Nice work.");
      onCompleted?.(tradeId);
      onOpenChange(false);
    } catch (e: any) {
      toast.error(
        e?.message || "Could not finish your journal. Please try again.",
      );
    }
    savingRef.current = false;
    setSaving(false);
  };

  const handleOpenChange = async (next: boolean) => {
    if (!next && savingRef.current) return;
    if (
      !next &&
      dirtyRef.current &&
      !completedRef.current &&
      tradeId &&
      userId &&
      trade
    ) {
      try {
        await saveJournalStep(
          tradeId,
          userId,
          stepRef.current,
          answersRef.current,
          groupId,
        );
        dirtyRef.current = false;
        toast.message("Progress saved. Pick up where you left off any time.");
      } catch {
        toast.error("Could not save your progress.");
      }
    }
    onOpenChange(next);
  };

  const handleSplit = async () => {
    if (!groupId || savingRef.current || splitting) return;
    setSplitting(true);
    try {
      if (dirtyRef.current && tradeId && userId) {
        await saveJournalStep(
          tradeId,
          userId,
          stepRef.current,
          answersRef.current,
          groupId,
        );
        dirtyRef.current = false;
      }
      await splitJournalGroup(groupId);
      toast.success("Split into separate journals.");
      await load(true);
    } catch (e: any) {
      toast.error(e?.message || "Could not split these trades.");
    }
    setSplitting(false);
  };

  const handleMerge = async (leadIds: string[]) => {
    if (!tradeId || !userId || savingRef.current || merging) return;
    setMerging(true);
    try {
      if (dirtyRef.current) {
        await saveJournalStep(
          tradeId,
          userId,
          stepRef.current,
          answersRef.current,
          groupId,
        );
        dirtyRef.current = false;
      }
      const target = await mergeJournalGroups([tradeId, ...leadIds]);
      await propagateAnswers(userId, target, answersRef.current);
      toast.success("Positions combined into one journal.");
      setMergeOpen(false);
      await load(true);
    } catch (e: any) {
      toast.error(e?.message || "Could not combine these positions.");
    }
    setMerging(false);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !userId) return;
    setUploading(true);
    try {
      const url = await uploadScreenshot(userId, file);
      update({ screenshotUrl: url });
      toast.success("Screenshot uploaded.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload screenshot.");
    }
    setUploading(false);
  };

  const groupSize = members.length;
  const isGroup = groupSize > 1;
  const pnl = members.reduce((sum, m) => sum + getTradePnl(m as any), 0);
  const totalLots = members.reduce(
    (sum, m) => sum + (Number(m.position_size) || 0),
    0,
  );
  const canSplit =
    isGroup &&
    !!groupId &&
    members.some((m) => m.journal_status === "incomplete");
  const canMerge =
    candidates.length > 0 && trade?.journal_status === "incomplete";
  const showBanner = !!trade && (isGroup || canMerge);
  const isBuy = trade?.trade_type === "long";
  const when = trade ? getTradeDate(trade as any) : null;
  const copy = STEP_COPY[step];
  const busy = saving || uploading || splitting || merging;

  const renderStep = () => {
    if (step === 0) {
      return (
        <div>
          <label htmlFor="journal-strategy" className="sr-only">
            Strategy
          </label>
          <textarea
            id="journal-strategy"
            value={answers.strategy}
            onChange={(e) => update({ strategy: e.target.value })}
            placeholder="Describe the strategy or trading model you used…"
            aria-invalid={!!errors.strategy}
            aria-describedby={
              errors.strategy ? "journal-strategy-error" : undefined
            }
            className={textareaClass}
            rows={7}
          />
          <FieldError id="journal-strategy-error" message={errors.strategy} />
        </div>
      );
    }

    if (step === 1) {
      return (
        <div className="space-y-7">
          <div>
            <SectionLabel>
              How did you feel before entering this trade?
            </SectionLabel>
            <div
              role="group"
              aria-label="Emotions"
              aria-describedby={
                errors.emotions ? "journal-emotions-error" : undefined
              }
              className="flex flex-wrap gap-2"
            >
              {EMOTION_OPTIONS.map((emotion) => {
                const active = answers.emotions.includes(emotion);
                return (
                  <button
                    key={emotion}
                    type="button"
                    role="checkbox"
                    aria-checked={active}
                    onClick={() => toggleEmotion(emotion)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : errors.emotions
                          ? "border-destructive/50 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                          : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {emotion}
                  </button>
                );
              })}
            </div>
            <FieldError id="journal-emotions-error" message={errors.emotions} />
          </div>

          <div>
            <SectionLabel>
              How confident were you about this trade before entering?
            </SectionLabel>
            <RatingScale
              name="Confidence"
              value={answers.confidence}
              onChange={(n) => update({ confidence: n })}
              lowLabel="Not confident at all"
              highLabel="Extremely confident"
              invalid={!!errors.confidence}
              describedBy={
                errors.confidence ? "journal-confidence-error" : undefined
              }
            />
            <FieldError
              id="journal-confidence-error"
              message={errors.confidence}
            />
          </div>
        </div>
      );
    }

    if (step === 2) {
      return (
        <div className="space-y-7">
          <div>
            <SectionLabel>Did you follow your trading plan?</SectionLabel>
            <div
              role="radiogroup"
              aria-label="Plan adherence"
              aria-describedby={
                errors.planAdherence ? "journal-plan-error" : undefined
              }
              className="space-y-2"
            >
              {PLAN_OPTIONS.map((opt) => {
                const active = answers.planAdherence === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => update({ planAdherence: opt.value })}
                    className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : errors.planAdherence
                          ? "border-destructive/50 text-muted-foreground hover:border-primary/40"
                          : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        active
                          ? "border-primary bg-primary"
                          : "border-muted-foreground/40"
                      }`}
                    >
                      {active && (
                        <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                      )}
                    </span>
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <FieldError
              id="journal-plan-error"
              message={errors.planAdherence}
            />
          </div>

          <div>
            <SectionLabel>How would you rate your execution?</SectionLabel>
            <RatingScale
              name="Execution rating"
              value={answers.executionRating}
              onChange={(n) => update({ executionRating: n })}
              lowLabel="Very poor execution"
              highLabel="Excellent execution"
              invalid={!!errors.executionRating}
              describedBy={
                errors.executionRating ? "journal-execution-error" : undefined
              }
            />
            <FieldError
              id="journal-execution-error"
              message={errors.executionRating}
            />
            <p className="text-[11px] text-muted-foreground mt-3">
              Rate the process, not the outcome. A losing trade can still be
              well executed.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-7">
        <div>
          <SectionLabel>
            What went well? What could you have done better?
          </SectionLabel>
          <label htmlFor="journal-notes" className="sr-only">
            Trade notes
          </label>
          <textarea
            id="journal-notes"
            value={answers.notes}
            onChange={(e) => update({ notes: e.target.value })}
            placeholder="Write down your observations, mistakes, lessons learned, or anything worth remembering about this trade…"
            className={textareaClass}
            rows={6}
          />
        </div>

        <div>
          <SectionLabel>
            Chart screenshot{" "}
            <span className="font-normal text-muted-foreground">
              (optional)
            </span>
          </SectionLabel>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            data-testid="journal-screenshot-input"
            onChange={handleFile}
          />
          {answers.screenshotUrl ? (
            <div className="overflow-hidden rounded-xl border border-border">
              <img
                src={answers.screenshotUrl}
                alt="Chart screenshot preview"
                className="max-h-52 w-full object-cover"
              />
              <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 p-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Replace
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  disabled={uploading}
                  onClick={() => update({ screenshotUrl: null })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ImagePlus className="h-5 w-5" />
              )}
              <span className="text-xs font-semibold">
                {uploading ? "Uploading…" : "Upload a chart screenshot"}
              </span>
              <span className="text-[11px]">PNG, JPG or WebP up to 5MB</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-h-[90dvh] sm:max-w-xl sm:rounded-2xl"
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">Complete journal</DialogTitle>
        <DialogDescription className="sr-only">
          Four short steps to journal this trade.
        </DialogDescription>

        <div className="border-b border-border px-5 pb-4 pt-5 pr-12">
          {loading || !trade ? (
            <Skeleton className="h-10 w-2/3" />
          ) : (
            <div
              className="flex items-center gap-3"
              data-testid="journal-trade-summary"
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  isBuy
                    ? "bg-primary/15 text-primary"
                    : "bg-destructive/15 text-destructive"
                }`}
              >
                {isBuy ? (
                  <TrendingUp className="h-4 w-4" />
                ) : (
                  <TrendingDown className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-foreground">
                  {trade.asset || "Trade"} · {isBuy ? "Buy" : "Sell"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {when ? format(when, "MMM d, yyyy · HH:mm") : "No date"}
                </p>
              </div>
              <p
                className={`shrink-0 text-sm font-extrabold ${
                  pnl > 0
                    ? "text-primary"
                    : pnl < 0
                      ? "text-destructive"
                      : "text-foreground"
                }`}
              >
                {formatMoney(pnl, true)}
              </p>
            </div>
          )}

          {showBanner && (
            <div
              data-testid="journal-group-banner"
              className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2.5"
            >
              <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {isGroup
                    ? `These ${groupSize} positions (${Math.round(totalLots * 100) / 100} lots) look like one trade, so your answers apply to all of them.`
                    : `Found ${candidates.length} similar ${candidates.length === 1 ? "position" : "positions"} nearby. Combine them to journal once.`}
                </p>
                {(canSplit || canMerge) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {canMerge && (
                      <button
                        type="button"
                        onClick={() => setMergeOpen(true)}
                        disabled={busy}
                        className="text-[11px] font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50"
                      >
                        {isGroup ? "Add more positions" : "Combine positions"}
                      </button>
                    )}
                    {canSplit && (
                      <button
                        type="button"
                        onClick={handleSplit}
                        disabled={busy}
                        className="text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                      >
                        Journal separately
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <p
                className="text-xs font-bold uppercase tracking-widest text-muted-foreground"
                aria-live="polite"
                data-testid="journal-progress-label"
              >
                Step {step + 1} of {TOTAL_STEPS}
              </p>
              <p className="text-xs font-semibold text-foreground">
                {JOURNAL_STEPS[step]}
              </p>
            </div>
            <div
              className="mt-2 grid grid-cols-4 gap-1.5"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={TOTAL_STEPS}
              aria-valuenow={step + 1}
            >
              {JOURNAL_STEPS.map((label, i) => (
                <div
                  key={label}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <motion.div
                    className="h-full rounded-full bg-primary"
                    initial={false}
                    animate={{ width: i <= step ? "100%" : "0%" }}
                    transition={{ duration: 0.35, ease: "easeOut" }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="relative flex-1 overflow-x-hidden overflow-y-auto px-5 py-6">
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-7 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <p className="text-sm font-medium text-foreground">{loadError}</p>
              <Button variant="outline" size="sm" onClick={() => load()}>
                Try again
              </Button>
            </div>
          ) : trade ? (
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={step}
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.24, ease: "easeInOut" }}
                data-testid={`journal-step-${step + 1}`}
              >
                <h2 className="text-xl font-extrabold tracking-tight text-foreground">
                  {copy.title}
                </h2>
                <p className="mb-6 mt-1.5 text-sm text-muted-foreground">
                  {copy.description}
                </p>
                {renderStep()}
              </motion.div>
            </AnimatePresence>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-background px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              disabled={busy || loading || !trade}
              className="gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          ) : (
            <span />
          )}

          {step < TOTAL_STEPS - 1 ? (
            <Button
              type="button"
              onClick={handleNext}
              disabled={busy || loading || !trade}
              className="min-w-28 gap-1.5 font-semibold"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleFinish}
              disabled={busy || loading || !trade}
              className="min-w-36 gap-1.5 font-semibold"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Finish Journal
                </>
              )}
            </Button>
          )}
        </div>
        <MergePositionsDialog
          open={mergeOpen}
          onOpenChange={setMergeOpen}
          asset={trade?.asset || "this pair"}
          isBuy={isBuy}
          candidates={candidates}
          busy={merging}
          onConfirm={handleMerge}
        />
      </DialogContent>
    </Dialog>
  );
}
