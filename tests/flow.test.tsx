import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, within, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "./stubs/supabaseClient";
import { state } from "./stubs/session";
import { NotificationBell } from "@/components/NotificationBell";

const mk = (over: any) => ({
  user_id: "u1",
  source: "broker_sync",
  journal_status: "incomplete",
  asset: "XAUUSD",
  trade_type: "long",
  pnl: 120.5,
  roi: 1.2,
  entry: 2300,
  exit: 2310,
  position_size: 0.1,
  commission: 1,
  date: "2026-11-03",
  opened_at: "2026-11-03T08:00:00Z",
  closed_at: "2026-11-03T10:30:00Z",
  created_at: "2026-11-03T10:31:00Z",
  strategy: null,
  emotions: null,
  emotion: null,
  confidence_level: null,
  plan_adherence: null,
  execution_rating: null,
  notes: null,
  screenshot_url: null,
  journal_completed_at: null,
  journal_group_id: null,
  ...over,
});

const seed = () => {
  db.rows = [
    mk({ id: "t1", asset: "XAUUSD", trade_type: "long", pnl: 120.5 }),
    mk({ id: "t2", asset: "EURUSD", trade_type: "short", pnl: -45.2, closed_at: "2026-11-02T09:00:00Z" }),
    mk({ id: "t3", asset: "GBPJPY", trade_type: "long", pnl: 10, closed_at: "2026-11-01T09:00:00Z" }),
    mk({ id: "m1", source: null, journal_status: "complete", asset: "NAS100" }),
    mk({ id: "x1", user_id: "u2", asset: "OTHERUSER" }),
  ];
  db.files.clear();
  db.updates = [];
  db.failNextUpdate = null;
  db.failMerge = null;
  db.uploadDelay = 0;
  state.userId = "u1";
};

const stepIds = () =>
  [1, 2, 3, 4].filter((n) => screen.queryByTestId(`journal-step-${n}`)).map(String);

const openFirst = async (user: ReturnType<typeof userEvent.setup>, id = 0) => {
  await user.click(await screen.findByRole("button", { name: /Notifications/ }));
  const items = await screen.findAllByTestId("notification-item");
  await user.click(items[id]);
  await screen.findByTestId("journal-progress-label");
};

const goToStep = async (n: number) => {
  await waitFor(() => expect(screen.getByTestId(`journal-step-${n}`)).toBeInTheDocument());
  await waitFor(() => expect(stepIds()).toEqual([String(n)]));
};

const waitUntilCount = (c: string | null) =>
  waitFor(() => {
    if (c === null) expect(screen.queryByTestId("notification-badge")).toBeNull();
    else expect(screen.getByTestId("notification-badge")).toHaveTextContent(c);
  });

beforeEach(seed);

describe("notification bell", () => {
  it("shows the real DB count and only this user's incomplete synced trades", async () => {
    render(<NotificationBell />);
    await waitUntilCount("3");
  });

  it("lists pair, direction, P&L, date, status and action, newest first, scrollable", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("3");
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(await screen.findByText("Notifications")).toBeInTheDocument();
    expect(screen.getByText("Incomplete Journals")).toBeInTheDocument();
    const items = await screen.findAllByTestId("notification-item");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("XAUUSD")).toBeInTheDocument();
    expect(within(items[0]).getByText("Buy")).toBeInTheDocument();
    expect(within(items[0]).getByText("+$120.50")).toBeInTheDocument();
    expect(within(items[0]).getByText(/Nov 3, 2026/)).toBeInTheDocument();
    expect(within(items[0]).getByText("Incomplete")).toBeInTheDocument();
    expect(within(items[0]).getByText("Complete Journal")).toBeInTheDocument();
    expect(within(items[1]).getByText("EURUSD")).toBeInTheDocument();
    expect(within(items[1]).getByText("Sell")).toBeInTheDocument();
    expect(within(items[1]).getByText("-$45.20")).toBeInTheDocument();
    expect(screen.queryByText("NAS100")).toBeNull();
    expect(screen.queryByText("OTHERUSER")).toBeNull();
    expect(screen.getByTestId("notification-list").className).toMatch(/overflow-y-auto/);
  });

  it("shows the empty state when nothing is incomplete", async () => {
    db.rows = db.rows.filter((r) => r.journal_status === "complete");
    const user = userEvent.setup();
    render(<NotificationBell />);
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument();
    expect(screen.getByText("No incomplete journals.")).toBeInTheDocument();
    expect(screen.queryByTestId("notification-badge")).toBeNull();
  });

  it("picks up a newly synced trade after the DB changes", async () => {
    render(<NotificationBell />);
    await waitUntilCount("3");
    db.rows.push(mk({ id: "t9", asset: "USDJPY" }));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitUntilCount("4");
  });

  it("caps the badge at 99+", async () => {
    for (let i = 0; i < 120; i++) db.rows.push(mk({ id: `bulk${i}`, asset: `B${i}` }));
    render(<NotificationBell />);
    await waitUntilCount("99+");
  });
});

describe("4-step journal flow", () => {
  it("shows the trade summary and Step 1 of 4 with exactly one card", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    expect(screen.getByTestId("journal-progress-label")).toHaveTextContent("Step 1 of 4");
    expect(screen.getByText("What strategy did you use?")).toBeInTheDocument();
    expect(screen.getByText("Tell Glint about the trading strategy and setup behind this trade.")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Describe the strategy or trading model you used…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(stepIds()).toEqual(["1"]);
    const summary = screen.getByTestId("journal-trade-summary");
    expect(summary).toHaveTextContent("XAUUSD");
    expect(summary).toHaveTextContent("Buy");
    expect(summary).toHaveTextContent("+$120.50");
  });

  it("blocks Continue on empty required fields on every step and writes nothing", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText(/Describe the strategy you used/)).toBeInTheDocument();
    expect(stepIds()).toEqual(["1"]);
    expect(db.updates).toHaveLength(0);

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "   ");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText(/Describe the strategy you used/)).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "H4 order block retest");
    expect(screen.queryByText(/Describe the strategy you used/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText("Select at least one emotion.")).toBeInTheDocument();
    expect(screen.getByText("Rate your confidence from 1 to 10.")).toBeInTheDocument();
    expect(stepIds()).toEqual(["2"]);

    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.queryByText("Select at least one emotion.")).toBeNull();
    expect(screen.getByText("Rate your confidence from 1 to 10.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "7" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(3);

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText("Choose how closely you followed your plan.")).toBeInTheDocument();
    expect(screen.getByText("Rate your execution from 1 to 10.")).toBeInTheDocument();
    expect(stepIds()).toEqual(["3"]);
  });

  it("runs the full workflow, preserves answers both ways, saves to the right trade and clears the bell", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("3");
    await openFirst(user);

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "H4 order block retest");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    expect(screen.getByTestId("journal-progress-label")).toHaveTextContent("Step 2 of 4");
    expect(screen.getByText("What was your mindset?")).toBeInTheDocument();
    expect(screen.getByText("How did you feel before entering this trade?")).toBeInTheDocument();
    expect(screen.getByText("1 = Not confident at all")).toBeInTheDocument();
    expect(screen.getByText("10 = Extremely confident")).toBeInTheDocument();
    ["Confident","Calm","Excited","Fearful","Anxious","Greedy","Impatient","Frustrated","Unsure","FOMO","Other"].forEach((e) =>
      expect(screen.getByRole("checkbox", { name: e })).toBeInTheDocument(),
    );
    expect(db.rows.find((r) => r.id === "t1")!.strategy).toBe("H4 order block retest");
    expect(db.rows.find((r) => r.id === "t1")!.setup).toBe("H4 order block retest");
    expect(db.rows.find((r) => r.id === "t1")!.journal_status).toBe("incomplete");

    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    await user.click(screen.getByRole("checkbox", { name: "FOMO" }));
    expect(screen.getByRole("checkbox", { name: "Calm" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    expect(screen.getByRole("checkbox", { name: "Calm" })).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    await user.click(screen.getByRole("radio", { name: "7" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(3);

    expect(screen.getByText("How well did you execute?")).toBeInTheDocument();
    expect(screen.getByText("1 = Very poor execution")).toBeInTheDocument();
    expect(screen.getByText("10 = Excellent execution")).toBeInTheDocument();
    [
      "Followed my plan completely",
      "Mostly followed my plan",
      "Deviated slightly from my plan",
      "Deviated significantly from my plan",
      "I had no clear plan",
    ].forEach((l) => expect(screen.getByRole("radio", { name: l })).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Back" }));
    await goToStep(2);
    expect(screen.getByRole("checkbox", { name: "Calm" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: "FOMO" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "7" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("button", { name: "Back" }));
    await goToStep(1);
    expect(screen.getByPlaceholderText(/Describe the strategy/)).toHaveValue("H4 order block retest");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(3);
    await user.click(screen.getByRole("radio", { name: "Mostly followed my plan" }));
    await user.click(screen.getByRole("radio", { name: "9" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(4);

    expect(screen.getByTestId("journal-progress-label")).toHaveTextContent("Step 4 of 4");
    expect(screen.getByText("Reflect on your trade.")).toBeInTheDocument();
    expect(screen.getByText("Every trade is an opportunity to learn something.")).toBeInTheDocument();
    expect(screen.getByText("What went well? What could you have done better?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Finish Journal/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue/ })).toBeNull();

    await user.type(
      screen.getByPlaceholderText(/Write down your observations/),
      "Waited for the sweep. Moved SL too early.",
    );

    const input = screen.getByTestId("journal-screenshot-input") as HTMLInputElement;
    await user.upload(input, new File(["x"], "chart.png", { type: "image/png" }));
    const img = await screen.findByAltText("Chart screenshot preview");
    expect((img as HTMLImageElement).src).toMatch(/^https:\/\/cdn\.test\/u1\/\d+\.png$/);
    const firstUrl = (img as HTMLImageElement).src;

    await user.click(screen.getByRole("button", { name: /Replace/ }));
    await new Promise((r) => setTimeout(r, 3));
    await user.upload(input, new File(["y"], "chart2.jpg", { type: "image/jpeg" }));
    await waitFor(() =>
      expect((screen.getByAltText("Chart screenshot preview") as HTMLImageElement).src).toMatch(/\.jpg$/),
    );
    expect((screen.getByAltText("Chart screenshot preview") as HTMLImageElement).src).not.toBe(firstUrl);

    await user.click(screen.getByRole("button", { name: /Remove/ }));
    expect(screen.queryByAltText("Chart screenshot preview")).toBeNull();
    expect(screen.getByText("Upload a chart screenshot")).toBeInTheDocument();
    await user.upload(input, new File(["z"], "final.png", { type: "image/png" }));
    await screen.findByAltText("Chart screenshot preview");

    await user.click(screen.getByRole("button", { name: /Finish Journal/ }));

    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());
    const t1 = db.rows.find((r) => r.id === "t1")!;
    expect(t1.journal_status).toBe("complete");
    expect(t1.journal_completed_at).toBeTruthy();
    expect(t1.strategy).toBe("H4 order block retest");
    expect(t1.setup).toBe("H4 order block retest");
    expect(t1.emotions.sort()).toEqual(["Calm", "FOMO"]);
    expect(t1.emotion).toBe("fomo");
    expect(t1.confidence_level).toBe(7);
    expect(t1.plan_adherence).toBe("mostly_followed");
    expect(t1.execution_rating).toBe(9);
    expect(t1.notes).toBe("Waited for the sweep. Moved SL too early.");
    expect(t1.screenshot_url).toMatch(/final|cdn\.test\/u1\//);
    expect(db.rows.filter((r) => r.id !== "t1" && r.strategy).length).toBe(0);
    expect(db.rows.find((r) => r.id === "x1")!.journal_status).toBe("incomplete");
    expect(db.rows.find((r) => r.id === "t1")!.pnl).toBe(120.5);
    expect(db.rows.find((r) => r.id === "t1")!.entry).toBe(2300);

    await waitUntilCount("2");
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    const items = await screen.findAllByTestId("notification-item");
    expect(items).toHaveLength(2);
    expect(screen.queryByText("XAUUSD")).toBeNull();
  });

  it("does not let a single click sequence double-submit while saving", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Breakout");
    const btn = screen.getByRole("button", { name: /Continue/ });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await goToStep(2);
    expect(db.updates.filter((u) => u.patch.strategy)).toHaveLength(1);
  });

  it("disables Finish and Back while a screenshot is uploading", async () => {
    db.rows[0] = mk({
      id: "t1",
      strategy: "s",
      emotions: ["Calm"],
      confidence_level: 6,
      plan_adherence: "mostly_followed",
      execution_rating: 6,
    });
    db.uploadDelay = 150;
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await screen.findByTestId("journal-step-4");
    const input = screen.getByTestId("journal-screenshot-input") as HTMLInputElement;
    await user.upload(input, new File(["x"], "c.png", { type: "image/png" }));
    expect(screen.getByRole("button", { name: /Finish Journal/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    await screen.findByAltText("Chart screenshot preview");
    expect(screen.getByRole("button", { name: /Finish Journal/ })).toBeEnabled();
  });

  it("rejects non-images and files over 5MB without calling storage", async () => {
    db.rows[0] = mk({
      id: "t1", strategy: "s", emotions: ["Calm"], confidence_level: 6,
      plan_adherence: "mostly_followed", execution_rating: 6,
    });
    const user = userEvent.setup({ applyAccept: false });
    render(<NotificationBell />);
    await openFirst(user);
    await screen.findByTestId("journal-step-4");
    const input = screen.getByTestId("journal-screenshot-input") as HTMLInputElement;
    await user.upload(input, new File(["x"], "a.pdf", { type: "application/pdf" }));
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await user.upload(input, big);
    expect(db.files.size).toBe(0);
    expect(screen.queryByAltText("Chart screenshot preview")).toBeNull();
  });

  it("saves partial progress on close, stays incomplete, and resumes at the right step with answers", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Liquidity sweep");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    await user.click(screen.getByRole("checkbox", { name: "Anxious" }));

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());

    const t1 = db.rows.find((r) => r.id === "t1")!;
    expect(t1.journal_status).toBe("incomplete");
    expect(t1.strategy).toBe("Liquidity sweep");
    expect(t1.emotions).toEqual(["Anxious"]);
    expect(t1.journal_completed_at).toBeNull();
    await waitUntilCount("3");

    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    const items = await screen.findAllByTestId("notification-item");
    await user.click(items[0]);
    await screen.findByTestId("journal-step-2");
    expect(screen.getByTestId("journal-progress-label")).toHaveTextContent("Step 2 of 4");
    expect(screen.getByRole("checkbox", { name: "Anxious" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("button", { name: "Back" }));
    await goToStep(1);
    expect(screen.getByPlaceholderText(/Describe the strategy/)).toHaveValue("Liquidity sweep");
  });

  it("keeps the journal open and incomplete when the save fails", async () => {
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Trend follow");
    db.failNextUpdate = "network down";
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Continue/ })).toBeEnabled());
    expect(stepIds()).toEqual(["1"]);
    expect(db.rows.find((r) => r.id === "t1")!.strategy).toBeNull();
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    expect(db.rows.find((r) => r.id === "t1")!.strategy).toBe("Trend follow");
  });

  it("refuses to complete when the database rejects it and leaves the trade incomplete", async () => {
    db.rows[0] = mk({
      id: "t1", strategy: "s", emotions: ["Calm"], confidence_level: 6,
      plan_adherence: "mostly_followed", execution_rating: 6,
    });
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await screen.findByTestId("journal-step-4");
    db.failNextUpdate = "journal_incomplete: execution rating is required";
    await user.click(screen.getByRole("button", { name: /Finish Journal/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Finish Journal/ })).toBeEnabled());
    expect(db.rows[0].journal_status).toBe("incomplete");
    expect(screen.getByTestId("notification-badge", { exact: false } as any) ?? true).toBeTruthy;
  });

  it("allows finishing with empty notes and no screenshot (both optional)", async () => {
    db.rows[0] = mk({
      id: "t1", strategy: "s", emotions: ["Calm"], confidence_level: 6,
      plan_adherence: "no_clear_plan", execution_rating: 3, pnl: 500,
    });
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await screen.findByTestId("journal-step-4");
    await user.click(screen.getByRole("button", { name: /Finish Journal/ }));
    await waitFor(() => expect(db.rows[0].journal_status).toBe("complete"));
    expect(db.rows[0].execution_rating).toBe(3);
    expect(db.rows[0].notes).toBeNull();
    expect(db.rows[0].screenshot_url).toBeNull();
  });

  it("cannot open another user's trade", async () => {
    const { JournalFlow } = await import("@/components/journal/JournalFlow");
    render(<JournalFlow tradeId="x1" open onOpenChange={() => {}} />);
    expect(await screen.findByText(/not found or you do not have access/i)).toBeInTheDocument();
    expect(screen.queryByTestId("journal-step-1")).toBeNull();
  });

  it("uses slide variants with opposite directions going forward and back", async () => {
    const mod = await import("@/components/journal/JournalFlow");
    expect(mod.JournalFlow).toBeTypeOf("function");
    const src = await import("fs").then((fs) =>
      fs.readFileSync("src/components/journal/JournalFlow.tsx", "utf8"),
    );
    expect(src).toMatch(/enter: \(dir: number\) => \(\{ x: dir >= 0 \? 56 : -56/);
    expect(src).toMatch(/exit: \(dir: number\) => \(\{ x: dir >= 0 \? -56 : 56/);
    expect(src).toMatch(/mode="wait"/);
  });

  it("treats scale-ins as one journal: one bell item, one flow, answers saved to every position", async () => {
    db.rows = [
      ...[0, 1, 2, 3].map((i) =>
        mk({
          id: `g${i}`,
          journal_group_id: "G1",
          asset: "XAUUSD",
          position_size: 0.01,
          pnl: 10,
          opened_at: `2026-11-03T10:00:${10 + i}Z`,
          closed_at: "2026-11-03T12:00:00Z",
        }),
      ),
      mk({ id: "other", asset: "EURUSD", trade_type: "short", pnl: -5, closed_at: "2026-11-02T09:00:00Z" }),
      mk({ id: "x1", user_id: "u2", asset: "OTHERUSER" }),
    ];
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("2");
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    const items = await screen.findAllByTestId("notification-item");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("XAUUSD")).toBeInTheDocument();
    expect(within(items[0]).getByText("+$40.00")).toBeInTheDocument();
    expect(within(items[0]).getByText(/4 positions · 0\.04 lots/)).toBeInTheDocument();
    expect(within(items[1]).queryByText(/positions/)).toBeNull();

    await user.click(items[0]);
    await screen.findByTestId("journal-step-1");
    expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("4 positions");
    expect(screen.getByTestId("journal-trade-summary")).toHaveTextContent("+$40.00");

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Scaled into OB");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    ["g0", "g1", "g2", "g3"].forEach((id) => {
      expect(db.rows.find((r) => r.id === id)!.strategy).toBe("Scaled into OB");
      expect(db.rows.find((r) => r.id === id)!.setup).toBe("Scaled into OB");
    });
    expect(db.rows.find((r) => r.id === "other")!.strategy).toBeNull();
    expect(db.rows.find((r) => r.id === "other")!.setup ?? null).toBeNull();

    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    await user.click(screen.getByRole("radio", { name: "6" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(3);
    await user.click(screen.getByRole("radio", { name: "Followed my plan completely" }));
    await user.click(screen.getByRole("radio", { name: "8" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(4);
    await user.click(screen.getByRole("button", { name: /Finish Journal/ }));

    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());
    ["g0", "g1", "g2", "g3"].forEach((id) => {
      const r = db.rows.find((x) => x.id === id)!;
      expect(r.journal_status).toBe("complete");
      expect(r.plan_adherence).toBe("followed_completely");
      expect(r.execution_rating).toBe(8);
      expect(r.confidence_level).toBe(6);
      expect(r.pnl).toBe(10);
    });
    expect(db.rows.find((r) => r.id === "other")!.journal_status).toBe("incomplete");
    expect(db.rows.find((r) => r.id === "x1")!.journal_status).toBe("incomplete");
    await waitUntilCount("1");
  });

  it("Journal separately splits the group into independent journals", async () => {
    db.rows = [0, 1, 2].map((i) =>
      mk({
        id: `g${i}`,
        journal_group_id: "G1",
        asset: "EURUSD",
        position_size: 0.01,
        pnl: 5,
        opened_at: `2026-11-03T10:00:0${i}Z`,
      }),
    );
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("1");
    await openFirst(user);
    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "typed before split");
    await user.click(screen.getByRole("button", { name: "Journal separately" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Journal separately" })).toBeNull());
    expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("Found 2 similar positions");
    expect(new Set(db.rows.map((r) => r.journal_group_id)).size).toBe(3);
    expect(screen.getByPlaceholderText(/Describe the strategy/)).toHaveValue("typed before split");
    expect(screen.getByTestId("journal-trade-summary")).toHaveTextContent("+$5.00");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());
    await waitUntilCount("3");
  });

  it("hides Journal separately once a group is complete and keeps edits applying to every row", async () => {
    db.rows = [0, 1].map((i) =>
      mk({
        id: `g${i}`,
        journal_group_id: "G1",
        journal_status: "complete",
        strategy: "old",
        emotions: ["Calm"],
        confidence_level: 5,
        plan_adherence: "mostly_followed",
        execution_rating: 5,
        opened_at: `2026-11-03T10:00:0${i}Z`,
      }),
    );
    const { JournalFlow } = await import("@/components/journal/JournalFlow");
    const user = userEvent.setup();
    render(<JournalFlow tradeId="g0" open onOpenChange={() => {}} />);
    await screen.findByTestId("journal-step-1");
    expect(screen.getByTestId("journal-group-banner")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Journal separately" })).toBeNull();
    const box = screen.getByPlaceholderText(/Describe the strategy/);
    await user.clear(box);
    await user.type(box, "edited");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    expect(db.rows.map((r) => r.strategy)).toEqual(["edited", "edited"]);
  });

  it("lets you combine positions again after Journal separately", async () => {
    db.rows = [0, 1, 2].map((i) =>
      mk({
        id: `g${i}`,
        journal_group_id: "G1",
        asset: "EURUSD",
        position_size: 0.01,
        pnl: 5,
        entry: 1.085,
        opened_at: `2026-11-03T10:00:0${i}Z`,
      }),
    );
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("1");
    await openFirst(user);
    expect(screen.queryByRole("button", { name: "Combine positions" })).toBeNull();

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Same idea, 3 entries");
    await user.click(screen.getByRole("button", { name: "Journal separately" }));
    await waitFor(() => expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("Found 2 similar positions"));
    expect(new Set(db.rows.map((r) => r.journal_group_id)).size).toBe(3);

    await user.click(screen.getByRole("button", { name: "Combine positions" }));
    const list = await screen.findByTestId("merge-candidate-list");
    const options = within(list).getAllByTestId("merge-candidate");
    expect(options).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Combine" })).toBeDisabled();
    await user.click(options[0]);
    expect(options[0]).toHaveAttribute("aria-checked", "true");
    await user.click(options[0]);
    expect(options[0]).toHaveAttribute("aria-checked", "false");
    await user.click(options[0]);
    await user.click(options[1]);
    await user.click(screen.getByRole("button", { name: "Combine 2" }));

    await waitFor(() => expect(screen.queryByTestId("merge-candidate-list")).toBeNull());
    await waitFor(() => expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("These 3 positions"));
    expect(new Set(db.rows.map((r) => r.journal_group_id)).size).toBe(1);
    expect(db.rows.map((r) => r.strategy)).toEqual(Array(3).fill("Same idea, 3 entries"));
    expect(screen.getByTestId("journal-progress-label")).toHaveTextContent("Step 1 of 4");
    expect(screen.getByPlaceholderText(/Describe the strategy/)).toHaveValue("Same idea, 3 entries");
    expect(screen.getByTestId("journal-trade-summary")).toHaveTextContent("+$15.00");
    expect(screen.getByRole("button", { name: "Journal separately" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());
    await waitUntilCount("1");
  });

  it("combines a laddered entry the auto rule cannot catch and completes it as one journal", async () => {
    db.rows = [
      mk({ id: "a", asset: "XAUUSD", entry: 2300, position_size: 0.01, pnl: 10, opened_at: "2026-11-03T10:00:00Z" }),
      mk({ id: "b", asset: "XAUUSD", entry: 2312, position_size: 0.02, pnl: 30, opened_at: "2026-11-03T10:25:00Z" }),
      mk({ id: "c", asset: "XAUUSD", trade_type: "short", entry: 2300, pnl: 7, opened_at: "2026-11-03T10:01:00Z" }),
      mk({ id: "d", asset: "EURUSD", entry: 1.08, pnl: 7, opened_at: "2026-11-03T10:01:00Z" }),
    ];
    const user = userEvent.setup();
    render(<NotificationBell />);
    await waitUntilCount("4");
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    const items = await screen.findAllByTestId("notification-item");
    const target = items.find((el) => el.textContent?.includes("XAUUSD") && el.textContent?.includes("Buy") && el.textContent?.includes("+$10.00"))!;
    await user.click(target);
    await screen.findByTestId("journal-step-1");
    expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("Found 1 similar position nearby");
    await user.click(screen.getByRole("button", { name: "Combine positions" }));
    const options = await screen.findAllByTestId("merge-candidate");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("entry 2312");
    expect(options[0]).toHaveTextContent("0.02 lots");
    await user.click(options[0]);
    await user.click(screen.getByRole("button", { name: "Combine 1" }));
    await waitFor(() => expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("These 2 positions"));
    expect(screen.getByTestId("journal-trade-summary")).toHaveTextContent("+$40.00");
    expect(screen.getByTestId("journal-group-banner")).toHaveTextContent("0.03 lots");
    expect(db.rows.find((r) => r.id === "c")!.journal_group_id).toBeNull();
    expect(db.rows.find((r) => r.id === "d")!.journal_group_id).toBeNull();

    await user.type(screen.getByPlaceholderText(/Describe the strategy/), "Ladder in");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(2);
    await user.click(screen.getByRole("checkbox", { name: "Calm" }));
    await user.click(screen.getByRole("radio", { name: "5" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(3);
    await user.click(screen.getByRole("radio", { name: "Mostly followed my plan" }));
    await user.click(screen.getByRole("radio", { name: "7" }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await goToStep(4);
    await user.click(screen.getByRole("button", { name: /Finish Journal/ }));
    await waitFor(() => expect(screen.queryByTestId("journal-progress-label")).toBeNull());
    expect(db.rows.find((r) => r.id === "a")!.journal_status).toBe("complete");
    expect(db.rows.find((r) => r.id === "b")!.journal_status).toBe("complete");
    expect(db.rows.find((r) => r.id === "b")!.strategy).toBe("Ladder in");
    expect(db.rows.find((r) => r.id === "c")!.journal_status).toBe("incomplete");
    expect(db.rows.find((r) => r.id === "d")!.journal_status).toBe("incomplete");
    await waitUntilCount("2");
  });

  it("closing the combine picker with Escape or Cancel leaves the journal open and nothing merged", async () => {
    db.rows = [
      mk({ id: "a", asset: "XAUUSD", entry: 2300, opened_at: "2026-11-03T10:00:00Z" }),
      mk({ id: "b", asset: "XAUUSD", entry: 2312, opened_at: "2026-11-03T10:25:00Z" }),
    ];
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await user.click(screen.getByRole("button", { name: "Combine positions" }));
    await screen.findByTestId("merge-candidate-list");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("merge-candidate-list")).toBeNull());
    expect(screen.getByTestId("journal-progress-label")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Combine positions" }));
    await screen.findByTestId("merge-candidate-list");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("merge-candidate-list")).toBeNull());
    expect(screen.getByTestId("journal-progress-label")).toBeInTheDocument();
    expect(db.rows.every((r) => r.journal_group_id === null)).toBe(true);
  });

  it("keeps everything as it was when the merge is rejected", async () => {
    db.rows = [
      mk({ id: "a", asset: "XAUUSD", entry: 2300, opened_at: "2026-11-03T10:00:00Z" }),
      mk({ id: "b", asset: "XAUUSD", entry: 2312, opened_at: "2026-11-03T10:25:00Z" }),
    ];
    const user = userEvent.setup();
    render(<NotificationBell />);
    await openFirst(user);
    await user.click(screen.getByRole("button", { name: "Combine positions" }));
    await user.click((await screen.findAllByTestId("merge-candidate"))[0]);
    db.failMerge = "merge_invalid: some trades are missing or already journaled";
    await user.click(screen.getByRole("button", { name: "Combine 1" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Combine 1" })).toBeEnabled());
    expect(screen.getByTestId("merge-candidate-list")).toBeInTheDocument();
    expect(db.rows.every((r) => r.journal_group_id === null)).toBe(true);
  });

  it("does not offer combining on a journal that is already complete", async () => {
    db.rows = [
      mk({ id: "a", journal_status: "complete", strategy: "s", emotions: ["Calm"], confidence_level: 5, plan_adherence: "mostly_followed", execution_rating: 5, entry: 2300, opened_at: "2026-11-03T10:00:00Z" }),
      mk({ id: "b", entry: 2312, opened_at: "2026-11-03T10:25:00Z" }),
    ];
    const { JournalFlow } = await import("@/components/journal/JournalFlow");
    render(<JournalFlow tradeId="a" open onOpenChange={() => {}} />);
    await screen.findByTestId("journal-step-1");
    expect(screen.queryByTestId("journal-group-banner")).toBeNull();
    expect(screen.queryByRole("button", { name: "Combine positions" })).toBeNull();
  });
});
