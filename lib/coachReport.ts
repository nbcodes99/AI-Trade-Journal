import { BEHAVIOUR_ORDER, type Analysis, type BehaviourKey, type CoachTrade, type PlanItem } from "./coachAnalysis";

export const COACH_VERSION = 2;

export interface CoachOutput {
  version: number;
  behaviour: Partial<Record<BehaviourKey, string>>;
  plan: PlanItem[] | null;
}

export const COACH_SYSTEM_PROMPT = `You are a trading performance coach inside a trading journal called Glint. You turn measured findings into plain, honest coaching.

You get findings that were already measured from the trader's real data. Broker data shows what happened. Journal data explains why it happened. Use both.

Rules:
- Use only the numbers you are given. Never invent a number, a percentage or a dollar amount.
- Write in second person, in short plain sentences. No jargon, no markdown, no emojis, no lists.
- Each behaviour note is one or two sentences, 45 words at most. Say what the pattern is and why it matters. If the finding is clear, say so in one reassuring sentence.
- Never mention win rate, profit factor or risk to reward.
- The improvement plan has exactly three priorities. Follow the order of the suggested priorities unless the journal notes clearly point to something more important. Each has a short title, one action sentence, and one measurable goal for the next 10 trades.
- Reply with JSON only, in this exact shape:
{"behaviour":{"<key>":"<note>"},"plan":[{"title":"","action":"","goal":""},{"title":"","action":"","goal":""},{"title":"","action":"","goal":""}]}
The behaviour keys are the finding keys you were given.`;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const buildCoachPrompt = (analysis: Analysis, trades: CoachTrade[]): string => {
  const notes = trades
    .filter((t) => t.notes && String(t.notes).trim().length > 0)
    .slice(-10)
    .map((t) => ({ asset: t.asset || null, result: t.result || null, note: clip(String(t.notes).trim(), 220) }));
  const payload = {
    period: analysis.window.label,
    trades: analysis.coverage,
    dailyTradeLimit: analysis.limit,
    findings: analysis.findings.map((f) => ({ key: f.key, title: f.title, severity: f.severity, measured: f.text, facts: f.facts })),
    repeatedMistakes: analysis.mistakes.slice(0, 5).map((m) => ({ mistake: m.label, occurrences: m.count })),
    suggestedPriorities: analysis.plan.map((p) => ({ title: p.title, action: p.action, goal: p.goal })),
    journalNotes: notes,
  };
  return `Write the coaching for this trader.\n\n${JSON.stringify(payload, null, 2)}`;
};

const NUMBER_TOKEN = /\$?-?\d[\d,]*(?:\.\d+)?%?/g;

const normaliseToken = (t: string) => t.replace(/[$,%]/g, "").replace(/^-/, "");

export const allowedNumbers = (analysis: Analysis): Set<string> => {
  const allowed = new Set<string>();
  const add = (text: string) => (text.match(NUMBER_TOKEN) || []).forEach((tok) => allowed.add(normaliseToken(tok)));
  analysis.findings.forEach((f) => {
    add(f.text);
    Object.values(f.facts).forEach((v) => v !== null && add(String(v)));
  });
  analysis.mistakes.forEach((m) => add(`${m.count} ${m.percent}`));
  analysis.plan.forEach((p) => add(`${p.action} ${p.goal}`));
  add(`${analysis.limit} ${analysis.coverage.total} ${analysis.coverage.journaled} ${analysis.coverage.broker} ${analysis.coverage.manual}`);
  return allowed;
};

export const numbersAreGrounded = (text: string, allowed: Set<string>): boolean =>
  (text.match(NUMBER_TOKEN) || []).every((tok) => {
    const bare = normaliseToken(tok);
    const plainSmallInt = /^\d+$/.test(bare) && !tok.includes("$") && !tok.includes("%") && Number(bare) <= 30;
    return plainSmallInt || allowed.has(bare);
  });

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t.length > 0 && t.length <= max ? t : null;
};

export const parseCoach = (raw: string, analysis: Analysis): CoachOutput | null => {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let data: any;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;

  const allowed = allowedNumbers(analysis);
  const behaviour: CoachOutput["behaviour"] = {};
  BEHAVIOUR_ORDER.forEach((key) => {
    const finding = analysis.findings.find((f) => f.key === key);
    if (!finding || finding.severity === "nodata") return;
    const note = text(data.behaviour?.[key], 320);
    if (note && numbersAreGrounded(note, allowed)) behaviour[key] = note;
  });

  let plan: PlanItem[] | null = null;
  if (Array.isArray(data.plan) && data.plan.length >= 3) {
    const items = data.plan.slice(0, 3).map((p: any, i: number) => {
      const title = text(p?.title, 70);
      const action = text(p?.action, 220);
      const goal = text(p?.goal, 180);
      if (!title || !action || !goal) return null;
      if (!numbersAreGrounded(`${title} ${action} ${goal}`, allowed)) return null;
      return { theme: analysis.plan[i]?.theme || `ai_${i}`, title, action, goal } as PlanItem;
    });
    plan = items.every(Boolean) ? (items as PlanItem[]) : null;
  }

  if (Object.keys(behaviour).length === 0 && !plan) return null;
  return { version: COACH_VERSION, behaviour, plan };
};

export const hasUsableCoach = (s: unknown): s is CoachOutput => {
  const c = s as Partial<CoachOutput> | null | undefined;
  return !!c && c.version === COACH_VERSION && !!c.behaviour && typeof c.behaviour === "object";
};
