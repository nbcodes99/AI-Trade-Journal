import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({ conns: [] as any[], toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }, fetchCalls: [] as any[], respond: (_u: string, _i: any): any => ({ success: true }) }));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q, eq: () => q,
        single: async () => ({ data: { plan: "pro" } }),
        order: async () => ({ data: h.conns.map((c) => ({ ...c })) }),
      };
      return q;
    },
  },
}));

import BrokersPage from "./src/brokers/page";

const conn = (o: any) => ({ id: "c1", broker: "exness", broker_display_name: "Exness", account_login: "111", server_name: "Exness-MT5Real", platform: "mt5", sync_status: "success", sync_error: null, last_synced_at: "2026-11-06T10:00:00Z", trades_synced: 12, is_active: true, created_at: "2026-11-01T10:00:00Z", ...o });

beforeEach(() => {
  h.conns = [];
  h.fetchCalls = [];
  h.toast.success.mockClear(); h.toast.error.mockClear(); h.toast.info.mockClear();
  h.respond = () => ({ success: true });
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    h.fetchCalls.push({ url, init });
    return { json: async () => h.respond(url, init) };
  });
});

const card = async (login: string) => (await screen.findByText(new RegExp(`#${login}`))).closest("div.rounded-2xl") as HTMLElement;

describe("one window per 24 hours", () => {
  const inHours = (h_: number) => new Date(Date.now() + h_ * 3600000).toISOString();

  it("Reconnect is disabled with a countdown while the wait is on, and Remove stays available", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected", reconnect_available_at: inHours(18.3) })];
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    const btn = within(c).getByRole("button", { name: /Reconnect in 18h/ });
    expect(btn).toBeDisabled();
    expect(within(c).getByRole("button", { name: /Remove/ })).toBeEnabled();
    expect(within(c).queryByRole("button", { name: /^Sync$/ })).toBeNull();
    expect(within(c).getByText(/one window every 24 hours, so you can reconnect in 18h/)).toBeInTheDocument();
    await user.click(btn);
    expect(h.fetchCalls.filter((c_) => /reconnect/.test(c_.url))).toHaveLength(0);
  });

  it("Reconnect is enabled once the wait has passed", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected", reconnect_available_at: inHours(-1) })];
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    const btn = within(c).getByRole("button", { name: /^Reconnect$/ });
    expect(btn).toBeEnabled();
    expect(within(c).getByText(/Press Reconnect to start a new window/)).toBeInTheDocument();
    await user.click(btn);
    await waitFor(() => expect(h.fetchCalls.some((c_) => c_.url === "/api/brokers/c1/reconnect")).toBe(true));
  });

  it("a server refusal during the wait shows its message", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected", reconnect_available_at: inHours(-1) })];
    h.respond = () => ({ success: false, error: "Each account gets one window every 24 hours. You can reconnect in 2h." });
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /^Reconnect$/ }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringMatching(/one window every 24 hours/)));
  });

  it("shows why it stopped when the connection ended with an error", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected", sync_error: "The broker connection stopped. Press Reconnect to start it again." })];
    render(<BrokersPage />);
    const c = await card("111");
    expect(within(c).getByText(/The broker connection stopped/)).toBeInTheDocument();
  });

  it("a connected account with an open window says when it ends and keeps Sync and Disconnect", async () => {
    h.conns = [conn({ deploy_state: "deployed", window_ends_at: inHours(3) })];
    render(<BrokersPage />);
    const c = await card("111");
    expect(within(c).getByText(/This window ends in about 3 hours/)).toBeInTheDocument();
    expect(within(c).getByRole("button", { name: /^Sync$/ })).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /Reconnect/ })).toBeNull();
  });

  it("a connected account whose window has run out is closed through the server and then shown as disconnected", async () => {
    h.conns = [conn({ deploy_state: "deployed", window_ends_at: inHours(-0.1) })];
    (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
      h.fetchCalls.push({ url, init });
      if (/status/.test(url)) h.conns = [conn({ is_active: false, sync_status: "disconnected", reconnect_available_at: inHours(18) })];
      return { json: async () => ({}) };
    });
    render(<BrokersPage />);
    await waitFor(() => expect(h.fetchCalls.some((c_) => /\/api\/brokers\/c1\/status/.test(c_.url))).toBe(true));
    await waitFor(async () => expect(within(await card("111")).getByRole("button", { name: /Reconnect in/ })).toBeDisabled());
    expect(within(await card("111")).queryByRole("button", { name: /^Sync$/ })).toBeNull();
  });

  it("Sync tells the user when the window has ended", async () => {
    h.conns = [conn({ deploy_state: "deployed", window_ends_at: inHours(2) })];
    h.respond = () => ({ success: true, ended: true });
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /^Sync$/ }));
    await waitFor(() => expect(h.toast.info).toHaveBeenCalledWith(expect.stringMatching(/window has ended/)));
  });
});

describe("broker card buttons by state", () => {
  it("connected account shows Sync and Disconnect only", async () => {
    h.conns = [conn({})];
    render(<BrokersPage />);
    const c = await card("111");
    expect(within(c).getByRole("button", { name: /^Sync$/ })).toBeInTheDocument();
    expect(within(c).getByRole("button", { name: /Disconnect/ })).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /Reconnect/ })).toBeNull();
    expect(within(c).queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(within(c).getByText("30m")).toBeInTheDocument();
  });

  it("disconnected account stays on the page with Reconnect and Remove only", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    render(<BrokersPage />);
    const c = await card("111");
    expect(within(c).getByRole("button", { name: /Reconnect/ })).toBeInTheDocument();
    expect(within(c).getByRole("button", { name: /Remove/ })).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /^Sync$/ })).toBeNull();
    expect(within(c).queryByRole("button", { name: /Disconnect/ })).toBeNull();
    expect(within(c).getByText("Off")).toBeInTheDocument();
    expect(within(c).getByText("Disconnected")).toBeInTheDocument();
  });

  it("clicking Disconnect swaps the buttons to Reconnect and Remove", async () => {
    h.conns = [conn({})];
    const user = userEvent.setup();
    render(<BrokersPage />);
    let c = await card("111");
    await user.click(within(c).getByRole("button", { name: /Disconnect/ }));
    h.respond = () => {
      h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
      return { success: true };
    };
    await user.click(screen.getAllByRole("button", { name: /^Disconnect$/ }).at(-1)!);
    await waitFor(async () => {
      c = await card("111");
      expect(within(c).getByRole("button", { name: /Reconnect/ })).toBeInTheDocument();
    });
    expect(within(c).getByRole("button", { name: /Remove/ })).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /^Sync$/ })).toBeNull();
    expect(h.fetchCalls[0].url).toBe("/api/brokers/c1/disconnect");
  });
});

describe("reconnect", () => {
  it("calls the reconnect route and the card goes back to connecting", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    h.respond = (url) => {
      if (url.includes("/reconnect")) h.conns = [conn({ sync_status: "deploying" })];
      return { success: true };
    };
    await user.click(within(c).getByRole("button", { name: /Reconnect/ }));
    await waitFor(() => expect(screen.getByText("Connecting...")).toBeInTheDocument());
    const call = h.fetchCalls.find((x) => x.url === "/api/brokers/c1/reconnect");
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(call.init.body)).toEqual({ userId: "u1" });
    expect(h.toast.success).toHaveBeenCalled();
    await waitFor(async () => {
      const c2 = await card("111");
      expect(within(c2).queryByRole("button", { name: /Reconnect/ })).toBeNull();
      expect(within(c2).getByRole("button", { name: /^Sync$/ })).toBeDisabled();
    });
  });

  it("shows the server's error and keeps Reconnect and Remove when MetaApi is unreachable", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    h.respond = () => ({ success: false, error: "Can't reach MetaApi right now. Check your internet connection and try again." });
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /Reconnect/ }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Can't reach MetaApi")));
    expect(within(await card("111")).getByRole("button", { name: /Reconnect/ })).toBeEnabled();
    expect(within(await card("111")).getByRole("button", { name: /Remove/ })).toBeEnabled();
  });
});

describe("remove", () => {
  it("asks for confirmation, deletes, and frees the broker tile", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /Remove/ }));
    expect(h.fetchCalls.length).toBe(0);
    expect(await screen.findByText(/Remove Exness\?/)).toBeInTheDocument();
    h.respond = () => { h.conns = []; return { success: true }; };
    await user.click(screen.getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(screen.queryByText(/#111/)).toBeNull());
    const call = h.fetchCalls.find((x) => x.url === "/api/brokers/c1/remove");
    expect(call.init.method).toBe("DELETE");
    expect(JSON.parse(call.init.body)).toEqual({ userId: "u1" });
    const add = screen.getByText(/Add Another Broker|Supported Brokers/).parentElement!.parentElement!;
    expect(within(add).getByText("Exness")).toBeInTheDocument();
  });

  it("cancel leaves the account alone", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /Remove/ }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(h.fetchCalls.length).toBe(0);
    expect(screen.getByText(/#111/)).toBeInTheDocument();
  });
});

describe("list rules", () => {
  it("hides the broker from Add Another Broker while its card is listed", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    render(<BrokersPage />);
    await card("111");
    const add = screen.getByText("Add Another Broker").parentElement!.parentElement!;
    expect(within(add).queryByText("Exness")).toBeNull();
    expect(within(add).getByText("IC Markets")).toBeInTheDocument();
  });

  it("shows only the latest disconnected row per account and hides it when the account is active again", async () => {
    h.conns = [
      conn({ id: "new", is_active: false, sync_status: "disconnected", created_at: "2026-11-05T10:00:00Z" }),
      conn({ id: "old", is_active: false, sync_status: "disconnected", created_at: "2026-10-01T10:00:00Z" }),
      conn({ id: "x", broker: "xm", broker_display_name: "XM", account_login: "222", is_active: false, sync_status: "disconnected", created_at: "2026-10-02T10:00:00Z" }),
      conn({ id: "live", broker: "xm", broker_display_name: "XM", account_login: "222", created_at: "2026-11-06T10:00:00Z" }),
    ];
    render(<BrokersPage />);
    await card("111");
    expect(screen.getAllByText(/#111/).length).toBe(1);
    expect(screen.getAllByText(/#222/).length).toBe(1);
    const xm = await card("222");
    expect(within(xm).getByRole("button", { name: /Disconnect/ })).toBeInTheDocument();
  });

  it("Sync All only syncs connected accounts", async () => {
    h.conns = [
      conn({ id: "a" }),
      conn({ id: "b", broker: "xm", broker_display_name: "XM", account_login: "222", is_active: false, sync_status: "disconnected" }),
    ];
    const user = userEvent.setup();
    render(<BrokersPage />);
    await card("111");
    await user.click(screen.getByRole("button", { name: "Sync all" }));
    await waitFor(() => expect(h.fetchCalls.some((x) => x.url === "/api/brokers/a/sync")).toBe(true));
    expect(h.fetchCalls.some((x) => x.url === "/api/brokers/b/sync")).toBe(false);
  });
});

describe("prop firm option", () => {
  it("stays in the list even after a prop account is connected, and cards use the firm name", async () => {
    h.conns = [conn({ id: "p", broker: "prop", broker_display_name: "FTMO", account_login: "5001", server_name: "FTMO-Server3" })];
    render(<BrokersPage />);
    const c = await card("5001");
    expect(within(c).getByText("FTMO")).toBeInTheDocument();
    expect(within(c).getByText("FT")).toBeInTheDocument();
    const add = screen.getByText("Add Another Broker").parentElement!.parentElement!;
    expect(within(add).getByText("Prop Firm / Other")).toBeInTheDocument();
  });

  it("asks for the firm name and sends it with the connection", async () => {
    const user = userEvent.setup();
    render(<BrokersPage />);
    const add = (await screen.findByText("Supported Brokers")).parentElement!.parentElement!;
    const propCard = within(add).getByText("Prop Firm / Other").closest("div.rounded-2xl") as HTMLElement;
    await user.click(within(propCard).getByRole("button", { name: /Connect/ }));
    expect(await screen.findByText("Connect a prop firm account")).toBeInTheDocument();
    expect(screen.getByText(/investor \(read-only\) password/i)).toBeInTheDocument();
    const connectBtn = within(screen.getByRole("dialog")).getByRole("button", { name: /Connect/ });
    expect(connectBtn).toBeDisabled();
    await user.type(screen.getByPlaceholderText("e.g. FTMO"), "FundedNext");
    await user.type(screen.getByPlaceholderText("e.g. 40123456"), "7001");
    await user.type(screen.getByPlaceholderText("Investor or account password"), "pw");
    await user.type(screen.getByPlaceholderText(/Exact server name/), "FundedNext-Server");
    expect(connectBtn).toBeEnabled();
    await user.click(connectBtn);
    await waitFor(() => expect(h.fetchCalls.some((x) => x.url === "/api/brokers/connect")).toBe(true));
    const sent = JSON.parse(h.fetchCalls.find((x) => x.url === "/api/brokers/connect").init.body);
    expect(sent).toMatchObject({ userId: "u1", broker: "prop", brokerDisplayName: "FundedNext", accountLogin: "7001", serverName: "FundedNext-Server" });
  });

  it("does not count the prop option in the broker totals or the all-connected message", async () => {
    render(<BrokersPage />);
    await screen.findByText("Supported Brokers");
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.queryByText(/All supported brokers connected/)).toBeNull();
  });
});
