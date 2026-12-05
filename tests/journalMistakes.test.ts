import { describe, it, expect } from "vitest";
import { JOURNAL_TRADE_COLUMNS, MISTAKE_OPTIONS, answersFromTrade, emptyAnswers, stepPatch, validateStep } from "./src/lib/journal";

describe("mistake tags in the journal", () => {
  it("offers the eight mistakes the insights page counts", () => {
    expect(MISTAKE_OPTIONS.map((m) => m.key)).toEqual(["entered_early", "moved_stop", "outside_plan", "closed_early", "held_loser", "oversized", "chased", "no_stop"]);
  });
  it("starts empty and is never required", () => {
    expect(emptyAnswers().mistakes).toEqual([]);
    const a = { ...emptyAnswers(), planAdherence: "followed_completely" as const, executionRating: 7 };
    expect(validateStep(2, a)).toEqual({});
  });
  it("saves the picks with the execution step and clears them when none are picked", () => {
    const a = { ...emptyAnswers(), planAdherence: "mostly_followed" as const, executionRating: 6, mistakes: ["moved_stop", "chased"] };
    expect(stepPatch(2, a)).toEqual({ plan_adherence: "mostly_followed", execution_rating: 6, mistakes: ["moved_stop", "chased"] });
    expect(stepPatch(2, { ...a, mistakes: [] }).mistakes).toBeNull();
  });
  it("reads saved picks back and drops unknown keys", () => {
    expect(answersFromTrade({ mistakes: ["moved_stop", "made_up"] }).mistakes).toEqual(["moved_stop"]);
    expect(answersFromTrade({ mistakes: null }).mistakes).toEqual([]);
  });
  it("loads the column with the trade", () => {
    expect(JOURNAL_TRADE_COLUMNS).toContain("mistakes");
  });
});
