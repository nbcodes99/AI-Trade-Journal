import { describe, it, expect } from "vitest";
import { analyse, type CoachTrade } from "./src/lib/coachAnalysis";
import { COACH_SYSTEM_PROMPT, COACH_VERSION, buildCoachPrompt, hasUsableCoach, numbersAreGrounded, allowedNumbers, parseCoach } from "./src/lib/coachReport";

const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const DAY = 86_400_000;
let n = 0;
const at = (d: number, h: number, m = 0) => new Date(NOW - d * DAY + (h - 12) * 3_600_000 + m * 60_000).toISOString();
const trade = (d: number, h: number, m: number, hold: number, pnl: number, o: Partial<CoachTrade> = {}): CoachTrade => ({
  id: `t${++n}`,
  pnl,
  roi: pnl,
  result: pnl >= 0 ? "win" : "loss",
  opened_at: at(d, h, m),
  closed_at: at(d, h, m + hold),
  ...o,
});

const rows = (): CoachTrade[] => {
  const out: CoachTrade[] = [];
  for (let d = 1; d <= 10; d++) {
    out.push(trade(d, 9, 0, 20, -40, { notes: d === 1 ? "Jumped in before my confirmation candle closed." : null }));
    out.push(trade(d, 9, 24, 15, -35, { emotion: "frustrated", plan_adherence: "deviated_slightly" }));
  }
  for (let d = 11; d <= 18; d++) out.push(trade(d, 10, 0, 30, d % 2 ? 60 : -30));
  return out;
};

const analysis = analyse(rows(), {}, NOW);
const revenge = analysis.findings.find((f) => f.key === "revenge")!;

describe("prompt", () => {
  const prompt = buildCoachPrompt(analysis, analysis.window.trades);
  it("carries the measured findings, mistakes, priorities and notes", () => {
    const body = JSON.parse(prompt.slice(prompt.indexOf("{")));
    expect(body.period).toBe(analysis.window.label);
    expect(body.findings.map((f: any) => f.key)).toEqual(["revenge", "overtrading", "early_exits", "impulsive", "emotional", "inconsistency"]);
    expect(body.findings[0].measured).toBe(revenge.text);
    expect(body.repeatedMistakes[0]).toEqual({ mistake: "Taking trades outside your plan", occurrences: 10 });
    expect(body.suggestedPriorities).toHaveLength(3);
    expect(body.journalNotes[0].note).toMatch(/before my confirmation candle/);
    expect(body.trades.total).toBe(analysis.coverage.total);
  });
  it("tells the model to stay inside the numbers it was given", () => {
    expect(COACH_SYSTEM_PROMPT).toMatch(/Use only the numbers you are given/);
    expect(COACH_SYSTEM_PROMPT).toMatch(/Broker data shows what happened/);
    expect(COACH_SYSTEM_PROMPT).toMatch(/exactly three priorities/);
  });
  it("trims long notes and only sends the last ten", () => {
    const many = rows().map((t, i) => ({ ...t, notes: `note ${i} ${"x".repeat(500)}` }));
    const body = JSON.parse(buildCoachPrompt(analysis, many).split("\n\n").slice(1).join("\n\n"));
    expect(body.journalNotes).toHaveLength(10);
    expect(body.journalNotes[0].note.length).toBeLessThanOrEqual(220);
  });
});

const good = {
  behaviour: {
    revenge: "After a loss your next trade loses 100% of the time, against 0% otherwise. You re-enter in about 4 minutes and journaled them as frustrated.",
    impulsive: "10 of your 18 journaled trades broke your plan. That is the pattern costing you most.",
  },
  plan: [
    { title: "Stop revenge trading", action: "After a loss, walk away for 15 minutes before the next setup.", goal: "Keep trades after a loss at your normal loss rate over the next 10 trades." },
    { title: "Wait for confirmation", action: "Enter only after your confirmation candle closes.", goal: "Zero early entries in 10 trades." },
    { title: "Finish journals", action: "Complete each journal the same day.", goal: "Every trade journaled within 24 hours." },
  ],
};

describe("parsing", () => {
  it("accepts grounded notes and a three item plan", () => {
    const out = parseCoach(JSON.stringify(good), analysis)!;
    expect(out.version).toBe(COACH_VERSION);
    expect(out.behaviour.revenge).toMatch(/loses 100% of the time/);
    expect(out.plan).toHaveLength(3);
    expect(out.plan![0].theme).toBe(analysis.plan[0].theme);
  });
  it("reads JSON wrapped in a code fence", () => {
    expect(parseCoach("```json\n" + JSON.stringify(good) + "\n```", analysis)).not.toBeNull();
  });
  it("drops a note that invents a number and keeps the rest", () => {
    const bad = { ...good, behaviour: { ...good.behaviour, revenge: "After a loss your next trade loses 83% of the time and costs you $4,200." } };
    const out = parseCoach(JSON.stringify(bad), analysis)!;
    expect(out.behaviour.revenge).toBeUndefined();
    expect(out.behaviour.impulsive).toBeDefined();
  });
  it("drops the whole plan when one priority invents a figure, and keeps the notes", () => {
    const bad = { ...good, plan: [{ ...good.plan[0], goal: "Win back $9,999 by Friday." }, good.plan[1], good.plan[2]] };
    const out = parseCoach(JSON.stringify(bad), analysis)!;
    expect(out.plan).toBeNull();
    expect(out.behaviour.revenge).toBeDefined();
  });
  it("needs three priorities with every field filled", () => {
    expect(parseCoach(JSON.stringify({ behaviour: {}, plan: good.plan.slice(0, 2) }), analysis)).toBeNull();
    expect(parseCoach(JSON.stringify({ behaviour: {}, plan: [good.plan[0], good.plan[1], { title: "x", action: "", goal: "y" }] }), analysis)).toBeNull();
  });
  it("ignores notes for findings that have no data and overlong notes", () => {
    const noData = analysis.findings.find((f) => f.severity === "nodata");
    const out = parseCoach(JSON.stringify({ behaviour: { ...(noData ? { [noData.key]: "You do this sometimes." } : {}), revenge: "x".repeat(400) }, plan: good.plan }), analysis)!;
    if (noData) expect(out.behaviour[noData.key]).toBeUndefined();
    expect(out.behaviour.revenge).toBeUndefined();
  });
  it("rejects garbage and empty answers", () => {
    expect(parseCoach("not json", analysis)).toBeNull();
    expect(parseCoach("null", analysis)).toBeNull();
    expect(parseCoach("{}", analysis)).toBeNull();
  });
});

describe("number check", () => {
  const allowed = allowedNumbers(analysis);
  it("allows measured figures, small counts and nothing else", () => {
    expect(numbersAreGrounded("100% of the time", allowed)).toBe(true);
    expect(numbersAreGrounded("over the next 10 trades", allowed)).toBe(true);
    expect(numbersAreGrounded("you lost $7,777", allowed)).toBe(false);
    expect(numbersAreGrounded("a 97% loss rate", allowed)).toBe(false);
    expect(numbersAreGrounded("no numbers at all", allowed)).toBe(true);
  });
});

describe("stored coaching", () => {
  it("is usable only for the current version", () => {
    expect(hasUsableCoach({ version: COACH_VERSION, behaviour: {}, plan: null })).toBe(true);
    expect(hasUsableCoach({ strengths: "- old format" })).toBe(false);
    expect(hasUsableCoach(null)).toBe(false);
    expect(hasUsableCoach({ version: 1, behaviour: {} })).toBe(false);
  });
});
