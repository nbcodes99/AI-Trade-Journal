import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createMetaAccount, deployMetaAccount, MetaApiError, isTimeoutError } from "@/lib/metaapi";

const reply = (status: number, body: any, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const args = { login: "1", password: "p", server: "S", platform: "mt5" as const, name: "n" };

describe("MetaApi account creation", () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    process.env.META_API_KEY = "tok";
    log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns the id MetaApi gives back and sends a transaction id", async () => {
    const f = vi.fn().mockResolvedValue(reply(201, { id: "9f1b2c3d-aaaa-bbbb-cccc-1234567890ab", state: "UNDEPLOYED" }));
    vi.stubGlobal("fetch", f);
    const out = await createMetaAccount(args);
    expect(out.id).toBe("9f1b2c3d-aaaa-bbbb-cccc-1234567890ab");
    expect(f.mock.calls[0][1].headers["transaction-id"]).toMatch(/^[0-9a-f]{32}$/);
    expect(f.mock.calls[0][1].headers["auth-token"]).toBe("tok");
  });

  it("a 202 means MetaApi is still working: waits and asks again with the same transaction id", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(reply(202, { message: "in progress" }, { "retry-after": "4" }))
      .mockResolvedValueOnce(reply(202, { message: "in progress" }))
      .mockResolvedValueOnce(reply(201, { id: "real-account-id-0001" }));
    vi.stubGlobal("fetch", f);
    const out = await createMetaAccount(args);
    expect(out.id).toBe("real-account-id-0001");
    expect(f).toHaveBeenCalledTimes(3);
    const ids = f.mock.calls.map((c) => c[1].headers["transaction-id"]);
    expect(new Set(ids).size).toBe(1);
    expect(f.mock.calls[0][1].body).toBe(f.mock.calls[2][1].body);
  });

  it("a numeric id is not an account id: it fails here with a clear message and logs the response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { id: 3473 })));
    const err: any = await createMetaAccount(args).catch((e) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect(err.message).toMatch(/did not return a usable account id/);
    expect(log.mock.calls.flat().join(" ")).toMatch(/create_bad_response.*3473/);
  });

  it("a response with no id at all is refused too", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(201, {})));
    await expect(createMetaAccount(args)).rejects.toThrow(/usable account id/);
  });

  it("keeps waiting on 202 only until the time budget is gone, then reports a timeout", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply(202, {}, { "retry-after": "15" })));
    const real = Date.now;
    let t = real();
    vi.spyOn(Date, "now").mockImplementation(() => (t += 20000));
    const err: any = await createMetaAccount(args).catch((e) => e);
    expect(isTimeoutError(err)).toBe(true);
  });

  it("real errors still come through with MetaApi's own message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(400, { message: "Invalid server" })));
    await expect(createMetaAccount(args)).rejects.toThrow("Invalid server");
  });
});

describe("MetaApi deploy", () => {
  beforeEach(() => {
    process.env.META_API_KEY = "tok";
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: any) => { fn(); return 0 as any; }) as any);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("a brand new account that is not readable for a moment is tried again", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(reply(404, { message: "Trading account with id x not found" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", f);
    await deployMetaAccount("x");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("an account that really is missing fails after 3 tries with MetaApi's message and status 404", async () => {
    const f = vi.fn().mockImplementation(async () => reply(404, { message: "Trading account with id x not found" }));
    vi.stubGlobal("fetch", f);
    const err: any = await deployMetaAccount("x").catch((e) => e);
    expect(err.status).toBe(404);
    expect(err.message).toMatch(/not found/);
    expect(f).toHaveBeenCalledTimes(3);
  });
});
