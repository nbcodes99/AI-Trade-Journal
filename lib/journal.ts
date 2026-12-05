import { supabase } from "@/lib/supabaseClient";
import { MISTAKE_OPTIONS } from "./coachAnalysis";

export { MISTAKE_OPTIONS };

export const JOURNAL_STEPS = ["Strategy", "Psychology", "Execution", "Reflection"] as const;
export const TOTAL_STEPS = JOURNAL_STEPS.length;

export const EMOTION_OPTIONS = [
  "Confident",
  "Calm",
  "Excited",
  "Fearful",
  "Anxious",
  "Greedy",
  "Impatient",
  "Frustrated",
  "Unsure",
  "FOMO",
  "Other",
] as const;

export const PLAN_OPTIONS = [
  { value: "followed_completely", label: "Followed my plan completely" },
  { value: "mostly_followed", label: "Mostly followed my plan" },
  { value: "deviated_slightly", label: "Deviated slightly from my plan" },
  { value: "deviated_significantly", label: "Deviated significantly from my plan" },
  { value: "no_clear_plan", label: "I had no clear plan" },
] as const;

export type PlanAdherence = (typeof PLAN_OPTIONS)[number]["value"];
export type JournalStatus = "incomplete" | "complete";

export const SCREENSHOT_BUCKET = "trade-screenshots";
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const JOURNAL_CHANGED_EVENT = "glint:journal-changed";

export interface JournalAnswers {
  strategy: string;
  emotions: string[];
  confidence: number | null;
  planAdherence: PlanAdherence | "";
  executionRating: number | null;
  mistakes: string[];
  notes: string;
  screenshotUrl: string | null;
}

export type JournalErrors = Partial<Record<keyof JournalAnswers, string>>;

export interface JournalTrade {
  id: string;
  asset: string | null;
  trade_type: string | null;
  pnl: number | string | null;
  roi: number | string | null;
  result: string | null;
  date: string | null;
  opened_at: string | null;
  closed_at: string | null;
  created_at: string;
  source: string | null;
  journal_status: JournalStatus;
  strategy: string | null;
  emotions: string[] | null;
  emotion: string | null;
  confidence_level: number | string | null;
  plan_adherence: string | null;
  execution_rating: number | null;
  mistakes: string[] | null;
  notes: string | null;
  screenshot_url: string | null;
  journal_completed_at: string | null;
  journal_group_id: string | null;
  position_size: number | string | null;
}

export const JOURNAL_TRADE_COLUMNS =
  "id, asset, trade_type, pnl, roi, result, date, opened_at, closed_at, created_at, source, journal_status, strategy, emotions, emotion, confidence_level, plan_adherence, execution_rating, mistakes, notes, screenshot_url, journal_completed_at, journal_group_id, position_size";

export const emptyAnswers = (): JournalAnswers => ({
  strategy: "",
  emotions: [],
  confidence: null,
  planAdherence: "",
  executionRating: null,
  mistakes: [],
  notes: "",
  screenshotUrl: null,
});

const toRating = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : null;
};

export const answersFromTrade = (t: Partial<JournalTrade>): JournalAnswers => ({
  strategy: t.strategy ?? "",
  emotions: Array.isArray(t.emotions) ? t.emotions.filter(Boolean) : [],
  confidence: toRating(t.confidence_level),
  planAdherence: (PLAN_OPTIONS.find((p) => p.value === t.plan_adherence)?.value ?? "") as
    | PlanAdherence
    | "",
  executionRating: toRating(t.execution_rating),
  mistakes: Array.isArray(t.mistakes) ? t.mistakes.filter((k) => MISTAKE_OPTIONS.some((o) => o.key === k)) : [],
  notes: t.notes ?? "",
  screenshotUrl: t.screenshot_url ?? null,
});

export const validateStep = (step: number, a: JournalAnswers): JournalErrors => {
  const errors: JournalErrors = {};
  if (step === 0) {
    if (!a.strategy.trim()) errors.strategy = "Describe the strategy you used before continuing.";
  }
  if (step === 1) {
    if (a.emotions.length === 0) errors.emotions = "Select at least one emotion.";
    if (a.confidence === null) errors.confidence = "Rate your confidence from 1 to 10.";
  }
  if (step === 2) {
    if (!a.planAdherence) errors.planAdherence = "Choose how closely you followed your plan.";
    if (a.executionRating === null) errors.executionRating = "Rate your execution from 1 to 10.";
  }
  return errors;
};

export const firstIncompleteStep = (a: JournalAnswers): number => {
  for (let s = 0; s < TOTAL_STEPS - 1; s++) {
    if (Object.keys(validateStep(s, a)).length > 0) return s;
  }
  return TOTAL_STEPS - 1;
};

export const stepPatch = (step: number, a: JournalAnswers): Record<string, unknown> => {
  if (step === 0) {
    const strategy = a.strategy.trim() || null;
    return { strategy, setup: strategy };
  }
  if (step === 1)
    return {
      emotions: a.emotions.length ? a.emotions : null,
      emotion: a.emotions.length ? a.emotions[0].toLowerCase() : null,
      confidence_level: a.confidence,
    };
  if (step === 2)
    return {
      plan_adherence: a.planAdherence || null,
      execution_rating: a.executionRating,
      mistakes: a.mistakes.length ? a.mistakes : null,
    };
  return {
    notes: a.notes.trim() || null,
    screenshot_url: a.screenshotUrl,
  };
};

export const notifyJournalChanged = () => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(JOURNAL_CHANGED_EVENT));
};

export const fetchJournalTrade = async (
  tradeId: string,
  userId: string,
): Promise<JournalTrade | null> => {
  const { data, error } = await supabase
    .from("trades")
    .select(JOURNAL_TRADE_COLUMNS)
    .eq("id", tradeId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as JournalTrade | null) ?? null;
};

export const fetchJournalGroup = async (
  trade: JournalTrade,
  userId: string,
): Promise<JournalTrade[]> => {
  if (!trade.journal_group_id) return [trade];
  const { data, error } = await supabase
    .from("trades")
    .select(JOURNAL_TRADE_COLUMNS)
    .eq("journal_group_id", trade.journal_group_id)
    .eq("user_id", userId)
    .order("opened_at", { ascending: true, nullsFirst: false });
  if (error) throw new Error(error.message);
  const rows = (data as JournalTrade[] | null) ?? [];
  return rows.length > 0 ? rows : [trade];
};

export interface MergeCandidate {
  group_id: string;
  lead_id: string;
  positions: number;
  total_volume: number | string | null;
  total_pnl: number | string | null;
  entry: number | string | null;
  opened_at: string | null;
  closed_at: string | null;
}

export const fetchMergeCandidates = async (tradeId: string): Promise<MergeCandidate[]> => {
  const { data, error } = await supabase.rpc("journal_merge_candidates", { p_trade_id: tradeId });
  if (error) return [];
  return (data as MergeCandidate[] | null) ?? [];
};

export const mergeJournalGroups = async (tradeIds: string[]): Promise<string> => {
  const { data, error } = await supabase.rpc("merge_journal_groups", { p_trade_ids: tradeIds });
  if (error) throw new Error(error.message.replace(/^merge_invalid:\s*/, ""));
  notifyJournalChanged();
  return String(data);
};

export const propagateAnswers = async (
  userId: string,
  groupId: string,
  answers: JournalAnswers,
): Promise<void> => {
  const patch: Record<string, unknown> = {};
  for (let s = 0; s < TOTAL_STEPS; s++) {
    Object.entries(stepPatch(s, answers)).forEach(([k, v]) => {
      if (v !== null && v !== undefined) patch[k] = v;
    });
  }
  if (Object.keys(patch).length === 0) return;
  const { error } = await supabase
    .from("trades")
    .update(patch)
    .eq("user_id", userId)
    .eq("journal_group_id", groupId)
    .eq("journal_status", "incomplete");
  if (error) throw new Error(error.message);
};

export const splitJournalGroup = async (groupId: string): Promise<number> => {
  const { data, error } = await supabase.rpc("split_journal_group", { p_group_id: groupId });
  if (error) throw new Error(error.message);
  notifyJournalChanged();
  return typeof data === "number" ? data : 0;
};

export const saveJournalStep = async (
  tradeId: string,
  userId: string,
  step: number,
  answers: JournalAnswers,
  groupId: string | null = null,
): Promise<void> => {
  const base = supabase.from("trades").update(stepPatch(step, answers)).eq("user_id", userId);
  const { data, error } = await (groupId
    ? base.eq("journal_group_id", groupId)
    : base.eq("id", tradeId)
  ).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("Trade not found or you do not have access.");
  notifyJournalChanged();
};

export const finishJournal = async (
  tradeId: string,
  userId: string,
  answers: JournalAnswers,
  groupId: string | null = null,
): Promise<void> => {
  for (let s = 0; s < TOTAL_STEPS - 1; s++) {
    const errs = validateStep(s, answers);
    if (Object.keys(errs).length > 0) throw new Error(Object.values(errs)[0]);
  }
  const base = supabase
    .from("trades")
    .update({
      ...stepPatch(0, answers),
      ...stepPatch(1, answers),
      ...stepPatch(2, answers),
      ...stepPatch(3, answers),
      journal_status: "complete",
    })
    .eq("user_id", userId);
  const { data, error } = await (groupId
    ? base.eq("journal_group_id", groupId)
    : base.eq("id", tradeId)
  ).select("id");
  if (error) throw new Error(error.message.replace(/^journal_incomplete:\s*/, ""));
  if (!data || data.length === 0) throw new Error("Trade not found or you do not have access.");
  notifyJournalChanged();
};

export const uploadScreenshot = async (userId: string, file: File): Promise<string> => {
  if (!file.type.startsWith("image/")) throw new Error("Please upload an image file.");
  if (file.size > MAX_SCREENSHOT_BYTES) throw new Error("Image must be under 5MB.");
  const ext = (file.name.split(".").pop() || "png").toLowerCase();
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from(SCREENSHOT_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(error.message);
  return supabase.storage.from(SCREENSHOT_BUCKET).getPublicUrl(path).data.publicUrl;
};
