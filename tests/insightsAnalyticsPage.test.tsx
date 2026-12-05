// @ts-ignore -- Vitest types may be unavailable in the editor's TypeScript project.

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  render,
  screen,
  waitFor,
  within,
  fireEvent,
  // @ts-ignore -- Testing Library types may be unavailable in the editor's TypeScript project.
} from "@testing-library/react";
// @ts-ignore -- Testing Library types may be unavailable in the editor's TypeScript project.
import userEvent from "@testing-library/user-event";
import Insights from "../insights/page";
import { equitySeries } from "@/lib/insightsAnalytics";
import { EquityCurve } from "../components/insights/EquityCurve";

const h = vi.hoisted(() => ({
  trades: [] as any[],
  profile: {} as any,
  updates: [] as any[],
  reply: "" as string,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: () => {
      const q: any = {
        select: () => q,
        eq: () => (q._mode === "update" ? Promise.resolve({ error: null }) : q),
        order: async () => ({ data: h.trades }),
        single: async () => ({ data: h.profile }),
        update: (patch: any) => (
          (q._mode = "update"),
          h.updates.push(patch),
          q
        ),
      };
      return q;
    },
  },
}));

const DAY = 86_400_000;
let n = 0;
const trade = (daysAgo: number, pnl: number, o: any = {}) => ({
  id: `t${++n}`,
  user_id: "u1",
  asset: "XAUUSD",
  trade_type: "long",
  result: pnl >= 0 ? "win" : "loss",
  roi: pnl / 10,
  pnl,
  closed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
  opened_at: new Date(Date.now() - daysAgo * DAY - 3600_000).toISOString(),
  created_at: new Date().toISOString(),
  plan_adherence: "followed_completely",
  execution_rating: 8,
  journal_status: "complete",
  emotion: "calm",
  setup: "Breakout",
  ...o,
});

const mixed = () => [
  ...Array.from({ length: 12 }, (_, i) =>
    trade(i + 0.5, i % 3 === 0 ? -40 : 60),
  ),
  ...Array.from({ length: 6 }, (_, i) =>
    trade(40 + i, 30, {
      setup: "Range fade",
      emotion: "anxious",
      trade_type: "short",
    }),
  ),
  ...Array.from({ length: 4 }, (_, i) =>
    trade(3 + i, -25, {
      setup: "News spike",
      emotion: "greedy",
      asset: "BTCUSD",
      plan_adherence: "deviated_significantly",
    }),
  ),
  ...Array.from({ length: 3 }, (_, i) =>
    trade(8 + i, 15, {
      setup: "Trend pullback",
      emotion: "patient",
      asset: "EURUSD",
    }),
  ),
];

const saved = {
  strengths:
    "- Patient entries\n- You cut losers fast\n- You wait for confirmation",
  weaknesses:
    "- Late exits on Fridays\n- Oversized after wins\n- Skips stops\n- Chases breakouts\n- Trades news",
  behavior: "",
  recommendation: "- Cap Friday at two trades\n- Journal the same day",
};

const FIVE = `✅ WHAT YOU'RE DOING WELL:\n- One\n- Two\n- Three\n\n⚠️ WHAT'S HURTING YOUR PERFORMANCE:\n- A\n- B\n- C\n- D\n\n🎯 MY RECOMMENDATION FOR YOU:\n- X`;

beforeEach(() => {
  n = 0;
  h.updates = [];
  h.trades = mixed();
  h.profile = {
    plan: "pro",
    ai_insights_sections: saved,
    insights_generated_at: new Date(Date.now() - 5 * 3600_000).toISOString(),
    insights_trade_count: h.trades.length,
  };
  h.reply = FIVE;
  (globalThis as any).fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ result: h.reply }),
  }));
});

describe("performance section", () => {
  it("shows the range tabs with 30D selected, the KPI tiles and the equity curve", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const tabs = screen.getByRole("tablist", { name: "Time range" });
    expect(within(tabs).getByRole("tab", { name: "30D" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    for (const k of ["net", "win", "pf", "exp", "avg", "dd", "streak", "hold"])
      expect(screen.getByTestId(`kpi-${k}`)).toBeInTheDocument();
    expect(screen.getByText("Equity Curve — 30 Days")).toBeInTheDocument();
    expect(screen.getByTestId("equity-net").textContent).toMatch(/^[+-]\$/);
  });

  it("Net P&L tile equals the sum of the pnl in the range", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const within30 = h.trades.filter(
      (t: any) => Date.now() - Date.parse(t.closed_at) < 30 * DAY,
    );
    const net = within30.reduce((a: any, t: any) => a + t.pnl, 0);
    const tile = screen.getByTestId("kpi-net");
    expect(tile.textContent).toContain(
      `${net >= 0 ? "+" : "-"}$${Math.abs(net).toLocaleString("en-US")}`,
    );
    expect(tile.textContent).toContain(`${within30.length} trades`);
  });

  it("switching the range changes the curve title and the numbers", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    const before = screen.getByTestId("kpi-net").textContent;
    await user.click(screen.getByRole("tab", { name: "7D" }));
    expect(screen.getByText("Equity Curve — 7 Days")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-net").textContent).not.toBe(before);
    await user.click(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByText("Equity Curve — All Time")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-net").textContent).toContain("25 trades");
  });

  it("a range with no trades shows dashes and the empty curve", async () => {
    h.trades = [
      ...mixed().filter((t) => Date.now() - Date.parse(t.closed_at) > 8 * DAY),
      ...Array.from({ length: 6 }, (_, i) => trade(60 + i, 10)),
    ];
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    await user.click(screen.getByRole("tab", { name: "7D" }));
    expect(screen.getByTestId("kpi-net").textContent).toContain("—");
    expect(screen.getByTestId("kpi-net").textContent).toContain("0 trades");
    expect(screen.getByText(/Not enough closed trades/)).toBeInTheDocument();
  });
});

describe("mobile versus desktop", () => {
  it("hides the curve and the secondary cards below the md breakpoint", async () => {
    const { container } = render(<Insights />);
    await screen.findByText("Health score");
    const curve = screen
      .getByText("Equity Curve — 30 Days")
      .closest("div.rounded-3xl")!;
    expect(curve.className).toMatch(/\bhidden\b/);
    expect(curve.className).toMatch(/\bmd:block\b/);
    for (const id of ["card-assets", "card-sessions", "card-direction"]) {
      const el = screen.getByTestId(id);
      expect(el.className).toMatch(/\bhidden\b/);
      expect(el.className).toMatch(/\bmd:block\b/);
    }
    for (const id of ["card-setups", "card-emotions", "card-discipline"]) {
      expect(screen.getByTestId(id).className).not.toMatch(/\bhidden\b/);
    }
    for (const k of ["net", "win", "pf", "exp"])
      expect(screen.getByTestId(`kpi-${k}`).className).not.toMatch(
        /\bhidden\b/,
      );
    for (const k of ["avg", "dd", "streak", "hold"])
      expect(screen.getByTestId(`kpi-${k}`).className).toMatch(
        /\bhidden md:block\b/,
      );
    expect(container.querySelectorAll(".overflow-x-auto").length).toBe(0);
  });

  it("keeps the explanatory paragraphs desktop only", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const p = screen.getByText(/most recent trades/);
    expect(p.className).toMatch(/\bhidden\b/);
    expect(p.className).toMatch(/\bsm:block\b/);
  });
});

describe("breakdown cards", () => {
  it("ranks setups by what they made, shows three, then the rest on demand", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    await user.click(screen.getByRole("tab", { name: "90D" }));
    const card = screen.getByTestId("card-setups");
    const names = within(card)
      .getAllByRole("listitem")
      .map((li: { textContent: string | null }) => li.textContent || "");
    expect(names).toHaveLength(3);
    expect(names[0]).toMatch(/Breakout/);
    await user.click(within(card).getByRole("button", { name: /Show 1 more/ }));
    expect(within(card).getAllByRole("listitem")).toHaveLength(4);
    await user.click(within(card).getByRole("button", { name: /Show less/ }));
    expect(within(card).getAllByRole("listitem")).toHaveLength(3);
  });

  it("shows the emotion that cost the most as the tag", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    expect(
      within(screen.getByTestId("card-emotions")).getByText(
        /Costliest: Greedy/,
      ),
    ).toBeInTheDocument();
  });

  it("shows plan and journal numbers", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const card = screen.getByTestId("card-discipline");
    expect(within(card).getByText("Kept the plan")).toBeInTheDocument();
    expect(within(card).getByText("Broke the plan")).toBeInTheDocument();
    expect(within(card).getByText("100%")).toBeInTheDocument();
  });
});

describe("report lists", () => {
  it("lists every point on its own row with an arrow", async () => {
    render(<Insights />);
    await screen.findByText("Health score");
    const card = screen
      .getByText("What you do well")
      .closest("div.rounded-3xl") as HTMLElement;
    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    rows.forEach((r: { textContent: string | null }) =>
      expect(r.textContent?.startsWith("→")).toBe(true),
    );
    const plan = screen
      .getByText("Plan for next week")
      .closest("div.rounded-3xl") as HTMLElement;
    expect(within(plan).getAllByRole("listitem")).toHaveLength(2);
    expect(within(plan).queryByRole("button")).toBeNull();
  });

  it("starts at three rows and goes back to three when a new report arrives", async () => {
    const user = userEvent.setup();
    render(<Insights />);
    await screen.findByText("Health score");
    const wrong = () =>
      screen
        .getByText("What is going wrong")
        .closest("div.rounded-3xl") as HTMLElement;
    expect(within(wrong()).getAllByRole("listitem")).toHaveLength(3);
    await user.click(
      within(wrong()).getByRole("button", { name: /Show 2 more/ }),
    );
    expect(within(wrong()).getAllByRole("listitem")).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(h.updates.length).toBe(1));
    await waitFor(() =>
      expect(within(wrong()).getAllByRole("listitem")).toHaveLength(3),
    );
    expect(
      within(wrong()).getByRole("button", { name: /Show 1 more/ }),
    ).toBeInTheDocument();
  });
});

describe("equity curve", () => {
  const now = Date.now();
  const series = equitySeries(
    [
      { id: "a", pnl: 100, closed_at: new Date(now - 10 * DAY).toISOString() },
      { id: "b", pnl: -70, closed_at: new Date(now - 6 * DAY).toISOString() },
      { id: "c", pnl: 300, closed_at: new Date(now - 2 * DAY).toISOString() },
    ],
    "30d",
  );

  it("shows the title, the net, five dates and the drawdown marker", () => {
    render(<EquityCurve series={series} title="30 Days" />);
    expect(screen.getByText("Equity Curve — 30 Days")).toBeInTheDocument();
    expect(screen.getByTestId("equity-net")).toHaveTextContent("+$330");
    expect(screen.getByText("DD -$70.00")).toBeInTheDocument();
    const svg = screen.getByRole("img");
    expect(svg.getAttribute("aria-label")).toMatch(/Equity curve for 30 Days/);
    expect(svg.querySelectorAll("path").length).toBe(2);
  });

  it("turns red when the period is a loss", () => {
    const losing = equitySeries(
      [
        {
          id: "a",
          pnl: -100,
          closed_at: new Date(now - 4 * DAY).toISOString(),
        },
        { id: "b", pnl: -20, closed_at: new Date(now - 2 * DAY).toISOString() },
      ],
      "7d",
    );
    render(<EquityCurve series={losing} title="7 Days" />);
    expect(screen.getByTestId("equity-net").className).toMatch(
      /text-destructive/,
    );
    expect(screen.getByTestId("equity-net")).toHaveTextContent("-$120");
  });

  it("shows a tooltip while hovering and removes it on leave", () => {
    render(<EquityCurve series={series} title="30 Days" />);
    const svg = screen.getByRole("img");
    expect(screen.queryByTestId("equity-tip")).toBeNull();
    fireEvent.pointerMove(svg, { clientX: 0 });
    expect(screen.getByTestId("equity-tip")).toBeInTheDocument();
    fireEvent.pointerLeave(svg);
    expect(screen.queryByTestId("equity-tip")).toBeNull();
  });

  it("shows a message instead of a flat line when there is too little data", () => {
    render(<EquityCurve series={equitySeries([], "30d")} title="30 Days" />);
    expect(screen.getByText(/Not enough closed trades/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
