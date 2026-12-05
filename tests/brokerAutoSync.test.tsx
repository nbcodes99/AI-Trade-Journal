import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act } from "@testing-library/react";

const nav = {
  get path() { return (globalThis as any).__path as string; },
  set path(v: string) { (globalThis as any).__path = v; },
};

import { state } from "@/lib/session";
import { JOURNAL_CHANGED_EVENT } from "@/lib/journal";
import { BrokerAutoSync } from "./BrokerAutoSync";

const calls: { url: string; method: string; body?: any }[] = [];
let postReply: any = { working: false };
let getReplies: any[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
  window.sessionStorage.clear();
  state.userId = "u1";
  nav.path = "/dashboard";
  calls.length = 0;
  postReply = { working: false };
  getReplies = [];
  (globalThis as any).fetch = vi.fn(async (url: string, init?: any) => {
    const method = init?.method || "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body) : undefined });
    const data = method === "POST" ? postReply : getReplies.shift() ?? { syncing: false, lastSyncedAt: null };
    return { json: async () => data } as any;
  });
});
afterEach(() => vi.useRealTimers());

const posts = () => calls.filter((c) => c.method === "POST");
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };

describe("BrokerAutoSync", () => {
  it("sends one login sync when the session starts, and not again for the dashboard right after", async () => {
    render(<BrokerAutoSync />);
    await flush();
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body).toEqual({ userId: "u1", trigger: "login" });
  });

  it("does not send a second login in the same browser session", async () => {
    const first = render(<BrokerAutoSync />);
    await flush();
    first.unmount();
    render(<BrokerAutoSync />);
    await flush();
    expect(posts()).toHaveLength(1);
  });

  it("opening the journal after 5 minutes sends a journal sync, sooner is throttled", async () => {
    const view = render(<BrokerAutoSync />);
    await flush();
    nav.path = "/trades";
    view.rerender(<BrokerAutoSync />);
    await flush();
    expect(posts()).toHaveLength(1);
    await act(async () => { vi.setSystemTime(new Date(Date.now() + 6 * 60000)); });
    nav.path = "/journal";
    view.rerender(<BrokerAutoSync />);
    await flush();
    expect(posts()).toHaveLength(2);
    expect(posts()[1].body.trigger).toBe("journal");
  });

  it("pages that are not dashboard or journal never trigger", async () => {
    window.sessionStorage.setItem("glint:autosync:user", "u1");
    nav.path = "/profile";
    render(<BrokerAutoSync />);
    await flush();
    expect(calls).toHaveLength(0);
  });

  it("a signed out visitor triggers nothing", async () => {
    state.userId = null;
    render(<BrokerAutoSync />);
    await flush();
    expect(calls).toHaveLength(0);
  });

  it("coming back to the tab after 15 minutes syncs, a quick return does not", async () => {
    window.sessionStorage.setItem("glint:autosync:user", "u1");
    window.sessionStorage.setItem("glint:autosync:last", String(Date.now()));
    render(<BrokerAutoSync />);
    await flush();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => { vi.setSystemTime(new Date(Date.now() + 5 * 60000)); document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    expect(posts()).toHaveLength(0);
    await act(async () => { vi.setSystemTime(new Date(Date.now() + 11 * 60000)); document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body.trigger).toBe("dashboard");
  });

  it("while the server works it checks progress and tells the journal to refresh when a new sync lands, then stops", async () => {
    postReply = { working: true };
    getReplies = [
      { syncing: false, lastSyncedAt: "2026-11-10T09:00:00Z" },
      { syncing: true, lastSyncedAt: "2026-11-10T09:00:00Z" },
      { syncing: false, lastSyncedAt: "2026-11-10T12:01:00Z" },
    ];
    const heard = vi.fn();
    window.addEventListener(JOURNAL_CHANGED_EVENT, heard);
    render(<BrokerAutoSync />);
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(heard).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(heard).toHaveBeenCalledTimes(1);
    const before = calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(calls.length).toBe(before);
    window.removeEventListener(JOURNAL_CHANGED_EVENT, heard);
  });

  it("no polling at all when the server had nothing to do", async () => {
    render(<BrokerAutoSync />);
    await flush();
    const before = calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(calls.length).toBe(before);
  });

  it("gives up polling after 6 minutes", async () => {
    postReply = { working: true };
    getReplies = [];
    (globalThis as any).fetch = vi.fn(async (url: string, init?: any) => {
      calls.push({ url, method: init?.method || "GET" });
      return { json: async () => (init?.method === "POST" ? postReply : { syncing: true, lastSyncedAt: null }) } as any;
    });
    render(<BrokerAutoSync />);
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(7 * 60000); });
    const after = calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60000); });
    expect(calls.length).toBe(after);
  });

  it("a network failure is swallowed", async () => {
    (globalThis as any).fetch = vi.fn(async () => { throw new Error("offline"); });
    render(<BrokerAutoSync />);
    await expect(flush()).resolves.toBeUndefined();
  });
});
