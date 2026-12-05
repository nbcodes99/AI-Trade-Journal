import { describe, it, expect } from "vitest";
import { writeFileSync } from "fs";
import { bestAndWorstDay, collapseGroups, computeHealthScore, dayStats, parseTradeDate, tradeDate } from "./src/lib/healthScore";
import { buildInsightsPdf, changeText, hasUsableReport, parseReport, pdfSafe, toPoints } from "./src/lib/insightReport";

const DAY = 86_400_000;
const NOW = new Date("2026-11-07T12:00:00Z").getTime();

let n = 0;
const trade = (daysAgo: number, o: any = {}) => ({
  id: `t${++n}`,
  result: "win",
  roi: 1,
  pnl: 10,
  closed_at: new Date(NOW - daysAgo * DAY).toISOString(),
  created_at: new Date(NOW).toISOString(),
  plan_adherence: "followed_completely",
  execution_rating: 9,
  journal_status: "complete",
  ...o,
});
const bad = (daysAgo: number, i = 0) =>
  trade(daysAgo, {
    result: i % 3 === 0 ? "win" : "loss",
    roi: i % 3 === 0 ? 0.6 : -1.2,
    plan_adherence: "deviated_significantly",
    execution_rating: 3,
    journal_status: "incomplete",
  });
const good = (daysAgo: number, i = 0) =>
  trade(daysAgo, { result: i % 5 === 4 ? "loss" : "win", roi: i % 5 === 4 ? -0.5 : 1.2 });

describe("health score", () => {
  it("is high for a disciplined, profitable trader and low for a rule-breaking one", () => {
    const strong = computeHealthScore(Array.from({ length: 25 }, (_, i) => good(i + 1, i)), NOW)!;
    const weak = computeHealthScore(Array.from({ length: 25 }, (_, i) => bad(i + 1, i)), NOW)!;
    expect(strong.score).toBeGreaterThanOrEqual(75);
    expect(strong.label).toBe("Strong");
    expect(weak.score).toBeLessThanOrEqual(35);
    expect(weak.label).toMatch(/Slipping|At risk/);
    expect(weak.drag).toBeTruthy();
    expect(strong.lift).toBeTruthy();
  });

  it("goes up when the trader improves this week", () => {
    const older = Array.from({ length: 15 }, (_, i) => bad(10 + i, i));
    const recent = Array.from({ length: 8 }, (_, i) => good(i * 0.7, i));
    const h = computeHealthScore([...older, ...recent], NOW)!;
    expect(h.change).not.toBeNull();
    expect(h.change!).toBeGreaterThan(5);
  });

  it("goes down when the trader slips this week", () => {
    const older = Array.from({ length: 15 }, (_, i) => good(10 + i, i));
    const recent = Array.from({ length: 8 }, (_, i) => bad(i * 0.7, i));
    const h = computeHealthScore([...older, ...recent], NOW)!;
    expect(h.change!).toBeLessThan(-5);
  });

  it("drops when only the rules slip, even with the same results", () => {
    const base = Array.from({ length: 20 }, (_, i) => good(i + 1, i));
    const sloppy = base.map((t) => ({ ...t, plan_adherence: "deviated_significantly" }));
    const a = computeHealthScore(base, NOW)!.score;
    const b = computeHealthScore(sloppy, NOW)!.score;
    expect(a - b).toBeGreaterThanOrEqual(20);
    expect(computeHealthScore(sloppy, NOW)!.drag).toBe("rules");
  });

  it("drops when journals are left unfinished", () => {
    const base = Array.from({ length: 20 }, (_, i) => good(i + 1, i));
    const lazy = base.map((t) => ({ ...t, journal_status: "incomplete" }));
    const h = computeHealthScore(lazy, NOW)!;
    expect(computeHealthScore(base, NOW)!.score - h.score).toBeGreaterThanOrEqual(8);
    expect(h.drag).toBe("journal");
  });

  it("drops after a long losing streak", () => {
    const calm = Array.from({ length: 20 }, (_, i) => good(i + 1, i));
    const streak = calm.map((t, i) => (i < 7 ? { ...t, result: "loss", roi: -1 } : t));
    expect(computeHealthScore(calm, NOW)!.score).toBeGreaterThan(computeHealthScore(streak, NOW)!.score);
  });

  it("still scores trades with no journal fields and reports no change when history is short", () => {
    const plain = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`, result: i % 2 ? "win" : "loss", roi: i % 2 ? 1 : -0.5, created_at: new Date(NOW - i * 0.4 * DAY).toISOString(),
    }));
    const h = computeHealthScore(plain, NOW)!;
    expect(h.score).toBeGreaterThan(0);
    expect(h.parts.rules.known).toBe(false);
    expect(h.parts.journal.known).toBe(false);
    expect(h.change).toBeNull();
    expect(changeText(h.change)).toBe("Not enough history yet");
  });

  it("is null with no trades and stays within 0-100", () => {
    expect(computeHealthScore([], NOW)).toBeNull();
    const h = computeHealthScore(Array.from({ length: 30 }, (_, i) => good(i, i)), NOW)!;
    expect(h.score).toBeLessThanOrEqual(100);
    expect(h.score).toBeGreaterThanOrEqual(0);
  });

  it("counts positions of one trade once", () => {
    const rows = [
      ...[0, 1, 2, 3].map((k) => trade(2, { id: `g${k}`, journal_group_id: "G", roi: 0.5, pnl: 5 })),
      ...Array.from({ length: 12 }, (_, i) => good(i + 3, i)),
    ];
    const merged = collapseGroups(rows);
    expect(merged.length).toBe(13);
    const g = merged.find((t) => t.journal_group_id === "G")!;
    expect(g.roi).toBeCloseTo(2);
    expect(g.pnl).toBe(20);
    expect(computeHealthScore(rows, NOW)!.tradeCount).toBe(13);
  });

  it("a split group that is not fully journaled counts as unfinished", () => {
    const rows = [
      trade(2, { id: "a", journal_group_id: "G", journal_status: "complete" }),
      trade(2, { id: "b", journal_group_id: "G", journal_status: "incomplete" }),
    ];
    expect(collapseGroups(rows)[0].journal_status).toBe("incomplete");
  });
});

describe("dates and days", () => {
  it("uses the close time, not the sync time", () => {
    const rows = [
      trade(0, { id: "m1", closed_at: "2026-11-02T10:00:00Z" }),
      trade(0, { id: "m2", closed_at: "2026-11-02T14:00:00Z" }),
      trade(0, { id: "w1", closed_at: "2026-11-04T10:00:00Z", result: "loss", roi: -2 }),
      trade(0, { id: "w2", closed_at: "2026-11-04T12:00:00Z", result: "loss", roi: -2 }),
    ];
    const { best, worst } = bestAndWorstDay(dayStats(rows));
    expect(best?.day).toBe("Mon");
    expect(worst?.day).toBe("Wed");
    expect(best!.count).toBe(2);
  });

  it("needs two trades on a day and never calls the same day best and worst", () => {
    const one = bestAndWorstDay(dayStats([trade(1), trade(1), trade(2, { roi: -5 })]));
    expect(one.worst).toBeNull();
    expect(one.best).not.toBeNull();
    expect(bestAndWorstDay(dayStats([trade(1)]))).toEqual({ best: null, worst: null });
  });

  it("reads a plain date as a local day", () => {
    const d = parseTradeDate("2026-11-03")!;
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 10, 3]);
    expect(tradeDate({ date: "2026-11-03" })!.getDate()).toBe(3);
  });
});

describe("report parsing", () => {
  const five = `📊 OVERVIEW:\nBig picture.\n\n✅ WHAT YOU'RE DOING WELL:\nYou cut losers fast.\n\n⚠️ WHAT'S HURTING YOUR PERFORMANCE:\nYou over-trade on Fridays.\n\n🧠 YOUR BEHAVIORAL PATTERNS:\nYou revenge trade.\n\n🎯 MY RECOMMENDATION FOR YOU:\nCap Friday at 2 trades.`;
  it("reads all five sections and drops decoration", () => {
    const s = parseReport(five);
    expect(s.strengths).toBe("You cut losers fast.");
    expect(s.weaknesses).toBe("You over-trade on Fridays.");
    expect(s.behavior).toBe("You revenge trade.");
    expect(s.recommendation).toBe("Cap Friday at 2 trades.");
    expect(hasUsableReport(s)).toBe(true);
  });
  it("works when the model returns only three sections and uses markdown bold", () => {
    const s = parseReport(`**WHAT YOU'RE DOING WELL:**\n- Patient entries\n**WHAT'S HURTING YOUR PERFORMANCE:**\n- Late exits\n**MY RECOMMENDATION FOR YOU:**\n- Trade London only`);
    expect(s.strengths).toBe("- Patient entries");
    expect(s.weaknesses).toBe("- Late exits");
    expect(s.recommendation).toBe("- Trade London only");
    expect(s.overview).toBe("");
  });
  it("flags an unusable response", () => {
    expect(hasUsableReport(parseReport("Sorry, I cannot help."))).toBe(false);
    expect(hasUsableReport(null)).toBe(false);
  });
  it("turns text into short points", () => {
    expect(toPoints("- one\n- **two**\n3. three")).toEqual(["one", "two", "three"]);
    expect(toPoints("First thing. Second thing! Third?")).toEqual(["First thing.", "Second thing!", "Third?"]);
    expect(toPoints("")).toEqual([]);
    expect(toPoints("- Only one bullet")).toEqual(["Only one bullet"]);
    expect(toPoints("1) Only one. Second sentence.")).toEqual(["Only one.", "Second sentence."]);
  });
  it("makes text safe for the PDF font", () => {
    expect(pdfSafe("Don’t “quote” — this 🚀 ok…")).toBe("Don't \"quote\" - this  ok...");
  });
});

describe("pdf", () => {
  const sections = {
    strengths: "You cut losers fast. You wait for confirmation.",
    weaknesses: "You over-trade on Fridays after a loss.",
    behavior: "Revenge trading shows up after two losses in a row.",
    recommendation: "Cap Friday at two trades. Journal every trade the same day.",
  };
  it("builds a valid one page report", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => good(i + 1, i));
    const health = computeHealthScore(rows, NOW);
    const days = dayStats(rows);
    const { best, worst } = bestAndWorstDay(days);
    const pdf = await buildInsightsPdf({ health, days, best, worst, sections, generatedAt: new Date(NOW) });
    const buf = Buffer.from(pdf.output("arraybuffer"));
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.getNumberOfPages()).toBe(1);
    writeFileSync("out/report.pdf", buf);
  });
  it("runs long text across pages without losing it and handles no score", async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Point number ${i + 1} explains one specific habit in your own trades and what to do about it.`).join("\n");
    const pdf = await buildInsightsPdf({ health: null, days: dayStats([]), best: null, worst: null, sections: { ...sections, weaknesses: long } });
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    writeFileSync("out/report-long.pdf", Buffer.from(pdf.output("arraybuffer")));
  });
});
