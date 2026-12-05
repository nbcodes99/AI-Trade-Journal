import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ runCronTick: vi.fn() }));
vi.mock("./syncScheduler", () => ({ runCronTick: h.runCronTick }));

import { localIntervalMinutes, shouldRunLocally, startLocalScheduler, stopLocalScheduler } from "./localScheduler";

beforeEach(() => {
  vi.useFakeTimers();
  h.runCronTick.mockReset().mockResolvedValue({});
});
afterEach(() => {
  stopLocalScheduler();
  vi.useRealTimers();
});

describe("when it runs", () => {
  it("runs on a normal server and on a dev machine", () => {
    expect(shouldRunLocally({ NEXT_RUNTIME: "nodejs" })).toBe(true);
  });
  it("never runs on Vercel, where the cron in vercel.json does the job", () => {
    expect(shouldRunLocally({ NEXT_RUNTIME: "nodejs", VERCEL: "1" })).toBe(false);
  });
  it("never runs outside the Node runtime", () => {
    expect(shouldRunLocally({ NEXT_RUNTIME: "edge" })).toBe(false);
    expect(shouldRunLocally({})).toBe(false);
  });
  it("can be switched off", () => {
    expect(shouldRunLocally({ NEXT_RUNTIME: "nodejs", SYNC_LOCAL_CRON: "0" })).toBe(false);
  });
  it("every 10 minutes unless told otherwise, and junk values are ignored", () => {
    expect(localIntervalMinutes({})).toBe(10);
    expect(localIntervalMinutes({ SYNC_LOCAL_CRON_MINUTES: "3" })).toBe(3);
    expect(localIntervalMinutes({ SYNC_LOCAL_CRON_MINUTES: "abc" })).toBe(10);
    expect(localIntervalMinutes({ SYNC_LOCAL_CRON_MINUTES: "0" })).toBe(10);
  });
});

describe("the timer", () => {
  it("does a first tick 20 seconds after start, so a window left open while the server was off is closed straight away", async () => {
    startLocalScheduler({});
    expect(h.runCronTick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20000);
    expect(h.runCronTick).toHaveBeenCalledTimes(1);
  });

  it("then ticks every 10 minutes", async () => {
    startLocalScheduler({});
    await vi.advanceTimersByTimeAsync(20000 + 30 * 60000);
    expect(h.runCronTick).toHaveBeenCalledTimes(4);
  });

  it("starting twice does not double the ticks", async () => {
    startLocalScheduler({});
    startLocalScheduler({});
    await vi.advanceTimersByTimeAsync(20000 + 10 * 60000);
    expect(h.runCronTick).toHaveBeenCalledTimes(2);
  });

  it("a tick that is still running is not started again on top of itself", async () => {
    let release!: () => void;
    h.runCronTick.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    startLocalScheduler({});
    await vi.advanceTimersByTimeAsync(20000 + 10 * 60000);
    expect(h.runCronTick).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(h.runCronTick).toHaveBeenCalledTimes(2);
  });

  it("a failing tick is logged and the timer keeps going", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    h.runCronTick.mockRejectedValueOnce(new Error("boom"));
    startLocalScheduler({});
    await vi.advanceTimersByTimeAsync(20000 + 10 * 60000);
    expect(err).toHaveBeenCalled();
    expect(h.runCronTick).toHaveBeenCalledTimes(2);
  });
});
