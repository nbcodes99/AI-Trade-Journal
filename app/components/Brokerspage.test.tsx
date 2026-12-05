import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  conns: [] as any[],
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  fetchCalls: [] as any[],
  respond: (_u: string, _i: any): any => ({ success: true }),
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        single: async () => ({ data: { plan: "pro" } }),
        order: async () => ({ data: h.conns.map((c) => ({ ...c })) }),
      };
      return q;
    },
  },
}));

import BrokersPage from "./src/brokers/page";

const conn = (o: any) => ({
  id: "c1",
  broker: "exness",
  broker_display_name: "Exness",
  account_login: "111",
  server_name: "Exness-MT5Real",
  platform: "mt5",
  sync_status: "success",
  sync_error: null,
  last_synced_at: "2026-11-06T10:00:00Z",
  trades_synced: 12,
  is_active: true,
  created_at: "2026-11-01T10:00:00Z",
  ...o,
});

beforeEach(() => {
  h.conns = [];
  h.fetchCalls = [];
  h.toast.success.mockClear();
  h.toast.error.mockClear();
  h.toast.info.mockClear();
  h.respond = () => ({ success: true });
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    h.fetchCalls.push({ url, init });
    return { json: async () => h.respond(url, init) };
  });
});

const card = async (login: string) =>
  (await screen.findByText(new RegExp(`#${login}`))).closest(
    "div.rounded-2xl",
  ) as HTMLElement;

describe("broker card buttons by state", () => {
  it("connected account shows Sync and Disconnect only", async () => {
    h.conns = [conn({})];
    render(<BrokersPage />);
    const c = await card("111");
    expect(
      within(c).getByRole("button", { name: /^Sync$/ }),
    ).toBeInTheDocument();
    expect(
      within(c).getByRole("button", { name: /Disconnect/ }),
    ).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /Reconnect/ })).toBeNull();
    expect(within(c).queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(within(c).getByText("10m")).toBeInTheDocument();
  });

  it("disconnected account stays on the page with Reconnect and Remove only", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    render(<BrokersPage />);
    const c = await card("111");
    expect(
      within(c).getByRole("button", { name: /Reconnect/ }),
    ).toBeInTheDocument();
    expect(
      within(c).getByRole("button", { name: /Remove/ }),
    ).toBeInTheDocument();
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
    await user.click(
      await screen
        .findByRole("button", { name: /^Disconnect$/, hidden: false })
        .then(
          () => screen.getAllByRole("button", { name: /^Disconnect$/ }).at(-1)!,
        ),
    );
    await waitFor(async () => {
      c = await card("111");
      expect(
        within(c).getByRole("button", { name: /Reconnect/ }),
      ).toBeInTheDocument();
    });
    expect(
      within(c).getByRole("button", { name: /Remove/ }),
    ).toBeInTheDocument();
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
      if (url.includes("/reconnect"))
        h.conns = [conn({ sync_status: "deploying" })];
      return { success: true };
    };
    await user.click(within(c).getByRole("button", { name: /Reconnect/ }));
    await waitFor(() =>
      expect(screen.getByText("Connecting...")).toBeInTheDocument(),
    );
    const call = h.fetchCalls.find(
      (x) => x.url === "/api/brokers/c1/reconnect",
    );
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(call.init.body)).toEqual({ userId: "u1" });
    expect(h.toast.success).toHaveBeenCalled();
    await waitFor(async () => {
      const c2 = await card("111");
      expect(
        within(c2).queryByRole("button", { name: /Reconnect/ }),
      ).toBeNull();
      expect(within(c2).getByRole("button", { name: /^Sync$/ })).toBeDisabled();
    });
  });

  it("shows the server's error and keeps Reconnect and Remove when MetaApi is unreachable", async () => {
    h.conns = [conn({ is_active: false, sync_status: "disconnected" })];
    h.respond = () => ({
      success: false,
      error:
        "Can't reach MetaApi right now. Check your internet connection and try again.",
    });
    const user = userEvent.setup();
    render(<BrokersPage />);
    const c = await card("111");
    await user.click(within(c).getByRole("button", { name: /Reconnect/ }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        expect.stringContaining("Can't reach MetaApi"),
      ),
    );
    expect(
      within(await card("111")).getByRole("button", { name: /Reconnect/ }),
    ).toBeEnabled();
    expect(
      within(await card("111")).getByRole("button", { name: /Remove/ }),
    ).toBeEnabled();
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
    h.respond = () => {
      h.conns = [];
      return { success: true };
    };
    await user.click(screen.getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(screen.queryByText(/#111/)).toBeNull());
    const call = h.fetchCalls.find((x) => x.url === "/api/brokers/c1/remove");
    expect(call.init.method).toBe("DELETE");
    expect(JSON.parse(call.init.body)).toEqual({ userId: "u1" });
    const add = screen.getByText(/Add Another Broker|Supported Brokers/)
      .parentElement!.parentElement!;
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
    const add =
      screen.getByText("Add Another Broker").parentElement!.parentElement!;
    expect(within(add).queryByText("Exness")).toBeNull();
    expect(within(add).getByText("IC Markets")).toBeInTheDocument();
  });

  it("shows only the latest disconnected row per account and hides it when the account is active again", async () => {
    h.conns = [
      conn({
        id: "new",
        is_active: false,
        sync_status: "disconnected",
        created_at: "2026-11-05T10:00:00Z",
      }),
      conn({
        id: "old",
        is_active: false,
        sync_status: "disconnected",
        created_at: "2026-10-01T10:00:00Z",
      }),
      conn({
        id: "x",
        broker: "xm",
        broker_display_name: "XM",
        account_login: "222",
        is_active: false,
        sync_status: "disconnected",
        created_at: "2026-10-02T10:00:00Z",
      }),
      conn({
        id: "live",
        broker: "xm",
        broker_display_name: "XM",
        account_login: "222",
        created_at: "2026-11-06T10:00:00Z",
      }),
    ];
    render(<BrokersPage />);
    await card("111");
    expect(screen.getAllByText(/#111/).length).toBe(1);
    expect(screen.getAllByText(/#222/).length).toBe(1);
    const xm = await card("222");
    expect(
      within(xm).getByRole("button", { name: /Disconnect/ }),
    ).toBeInTheDocument();
  });

  it("Sync All only syncs connected accounts", async () => {
    h.conns = [
      conn({ id: "a" }),
      conn({
        id: "b",
        broker: "xm",
        broker_display_name: "XM",
        account_login: "222",
        is_active: false,
        sync_status: "disconnected",
      }),
    ];
    const user = userEvent.setup();
    render(<BrokersPage />);
    await card("111");
    await user.click(screen.getByRole("button", { name: "Sync all" }));
    await waitFor(() =>
      expect(h.fetchCalls.some((x) => x.url === "/api/brokers/a/sync")).toBe(
        true,
      ),
    );
    expect(h.fetchCalls.some((x) => x.url === "/api/brokers/b/sync")).toBe(
      false,
    );
  });
});
