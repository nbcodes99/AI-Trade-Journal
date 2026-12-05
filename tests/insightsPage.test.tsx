import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  trades: [] as any[],
  profile: { plan: "pro" } as any,
  updates: [] as any[],
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  fetchCalls: [] as any[],
  insightsReply: { ok: true, body: { result: "" } } as any,
  pdf: { save: vi.fn() },
  pdfInputs: [] as any[],
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => (q._mode === "update" ? Promise.resolve({ error: null }) : q),
        order: async () => ({ data: h.trades }),
        single: async () => ({ data: h.profile }),
        update: (patch: any) => ((q._mode = "update"), h.updates.push({ table, patch }), q),
      };
      return q;
    },
  },
}));
vi.mock("@/lib/insightReport", async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    buildInsightsPdf: async (input: any) => {
      h.pdfInputs.push(input);
      return h.pdf;
    },
  };
});

import Insights from "./src/insights/page";

const DAY = 86_400_000;
let n = 0;
const trade = (daysAgo: number, o: any = {}) => ({
  id: `t${++n}`,
  user_id: "u1",
  asset: "XAUUSD",
  result: n % 4 === 0 ? "loss" : "win",
  roi: n % 4 === 0 ? -0.8 : 1,
  pnl: 10,
  closed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
  created_at: new Date().toISOString(),
  plan_adherence: "followed_completely",
  execution_rating: 8,
  journal_status: "complete",
  emotion: "calm",
  setup: "Breakout",
  ...o,
});
const many = (count: number) => Array.from({ length: count }, (_, i) => trade(i + 0.5));

const FIVE = `📊 OVERVIEW:\nBig picture text.\n\n✅ WHAT YOU'RE DOING WELL:\n- Patient entries\n- You cut losers fast\n- You wait for confirmation\n\n⚠️ WHAT'S HURTING YOUR PERFORMANCE:\n- Late exits on Fridays\n\n🧠 YOUR BEHAVIORAL PATTERNS:\n- Revenge trades after two losses\n\n🎯 MY RECOMMENDATION FOR YOU:\n- Cap Friday at two trades\n- Journal the same day`;
const saved = {
  overview: "Big picture text.",
  strengths: "- Patient entries\n- You cut losers fast\n- You wait for confirmation",
  weaknesses: "- Late exits on Fridays\n- Oversized after wins\n- Skips stops\n- Chases breakouts\n- Trades news",
  behavior: "",
  recommendation: "- Cap Friday at two trades\n- Journal the same day",
};

beforeEach(() => {
  n = 0;
  h.trades = [];
  h.profile = { plan: "pro" };
  h.updates = [];
  h.fetchCalls = [];
  h.pdfInputs = [];
  h.pdf.save.mockClear();
  h.toast.success.mockClear();
  h.toast.error.mockClear();
  h.insightsReply = { ok: true, body: { result: FIVE } };
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    h.fetchCalls.push({ url, init });
    return { ok: h.insightsReply.ok, status: h.insightsReply.ok ? 200 : 500, json: async () => h.insightsReply.body };
  });
});

describe("gates", () => {
  it("free users see the upgrade prompt", async () => {
    h.profile = { plan: "free" };
    render(<Insights />);
    expect(await screen.findByText("Pro feature")).toBeInTheDocument();
  });

  it("pro users with too few trades see progress", async () => {
    h.trades = many(10);
    render(<Insights />);
    expect(await screen.findByText("Almost ready")).toBeInTheDocument();
    expect(screen.getByText("10 / 15")).toBeInTheDocument();
  });

  it("positions of one trade count once toward the minimum", async () => {
    h.trades = ["A", "B", "C"].flatMap((g) => Array.from({ length: 5 }, () => trade(2, { journal_group_id: g })));
    render(<Insights />);
    expect(await screen.findByText("3 / 15")).toBeInTheDocument();
  });
});

describe("report page", () => {
  beforeEach(() => {
    h.trades = many(25);
    h.profile = { plan: "pro", ai_insights_sections: saved, insights_generated_at: new Date(Date.now() - 5 * 3600_000).toISOString(), insights_trade_count: 25 };
  });

  it("shows the health card, best and worst day, and the three report cards", async () => {
    render(<Insights />);
    expect(await screen.findByText("Your trading profile")).toBeInTheDocument();
    expect(screen.getByText("Health score")).toBeInTheDocument();
    expect(screen.getByText("Best day")).toBeInTheDocument();
    expect(screen.getByText("Worst day")).toBeInTheDocument();
    expect(screen.getByText("What you do well")).toBeInTheDocument();
    expect(screen.getByText("What is going wrong")).toBeInTheDocument();
    expect(screen.getByText("Plan for next week")).toBeInTheDocument();
    expect(screen.getByText("Patient entries")).toBeInTheDocument();
    expect(screen.getByText("Cap Friday at two trades")).toBeInTheDocument();
    expect(screen.getByText(/most recent trades/)).toBeInTheDocument();
  });

  it("has none of the removed sections or stats", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const text = document.body.textContent || "";
    for (const gone of [/avg\.? ?r:?r/i, /edge score/i, /consistency/i, /overview/i, /best emotion/i, /worst emotion/i, /behavioral/i, /big picture/i]) {
      expect(text).not.toMatch(gone);
    }
  });

  it("does not auto-regenerate a fresh report", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    expect(h.fetchCalls.filter((c) => c.url === "/api/insights")).toHaveLength(0);
  });

  it("shows three points and expands the rest", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    expect(screen.queryByText("Chases breakouts")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Show 2 more/ }));
    expect(screen.getByText("Chases breakouts")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Show less/ }));
    expect(screen.queryByText("Chases breakouts")).toBeNull();
  });

  it("blocks Refresh during the cooldown", async () => {
    h.profile.insights_generated_at = new Date(Date.now() - 30 * 60_000).toISOString();
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringMatching(/Cooldown active/));
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("Refresh after the cooldown calls the coach and saves three sections", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(h.updates.length).toBe(1));
    const call = h.fetchCalls.find((c) => c.url === "/api/insights");
    const body = JSON.parse(call.init.body);
    expect(body.userId).toBe("u1");
    expect(body.prompt).toContain("healthScore");
    const patch = h.updates[0].patch;
    expect(patch.ai_insights_sections.strengths).toMatch(/Patient entries/);
    expect(patch.insights_trade_count).toBe(25);
  });

  it("downloads the PDF with what is on screen", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(h.pdf.save).toHaveBeenCalled());
    const input = h.pdfInputs[0];
    expect(input.health.score).toBeGreaterThan(0);
    expect(input.sections.strengths).toMatch(/Patient entries/);
    expect(h.pdf.save.mock.calls[0][0]).toMatch(/^Glint-AI-Insights-\d{4}-\d{2}-\d{2}\.pdf$/);
  });
});

describe("generating", () => {
  it("builds the first report on its own, once, using one entry per trade", async () => {
    h.trades = [
      ...Array.from({ length: 4 }, () => trade(2, { journal_group_id: "G" })),
      ...many(15),
    ];
    render(<Insights />);
    await screen.findByText("What you do well");
    const calls = h.fetchCalls.filter((c) => c.url === "/api/insights");
    expect(calls).toHaveLength(1);
    const prompt = JSON.parse(calls[0].init.body).prompt as string;
    expect(prompt).toMatch(/"totalTrades": 16/);
    expect(screen.getByText("Late exits on Fridays")).toBeInTheDocument();
    expect(screen.getByText("Revenge trades after two losses")).toBeInTheDocument();
  });

  it("shows the retry state once when the reply has no usable sections", async () => {
    h.trades = many(20);
    h.insightsReply = { ok: true, body: { result: "I cannot do that." } };
    render(<Insights />);
    expect(await screen.findByText("Your coaching report is not ready yet.")).toBeInTheDocument();
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringMatching(/unexpected/));
    expect(h.fetchCalls.filter((c) => c.url === "/api/insights")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Download PDF" })).toBeNull();
  });

  it("surfaces an API error", async () => {
    h.trades = many(20);
    h.insightsReply = { ok: false, body: { error: "Rate limited" } };
    render(<Insights />);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Rate limited"));
  });
});
