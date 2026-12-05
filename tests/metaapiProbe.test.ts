import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  process.env.META_API_KEY = "tok";
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

const load = async () => (await import("./metaapi")).probeAccountInfo;
const reply = (status: number, body: any) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("probeAccountInfo", () => {
  it("reports a good answer with the region it came from", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { balance: 5 })));
    const probe = await load();
    expect(await probe("acc", "london")).toMatchObject({ ok: true, region: "london", status: 200, error: null });
  });

  it("keeps the status and the text MetaApi sent when the terminal is not ready", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(202, "The account is connecting to the broker")));
    const probe = await load();
    expect(await probe("acc", "london")).toMatchObject({ ok: false, status: 202, body: "The account is connecting to the broker" });
  });

  it("keeps the status for a refused call, such as a bad token", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, "Unauthorized")));
    const probe = await load();
    expect(await probe("acc", "london")).toMatchObject({ ok: false, status: 401, body: "Unauthorized" });
  });

  it("keeps the network error and its code when nothing answers", async () => {
    const err = Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(err));
    const probe = await load();
    const out = await probe("acc", "london");
    expect(out).toMatchObject({ ok: false, status: null });
    expect(out.error).toMatch(/fetch failed \(UND_ERR_CONNECT_TIMEOUT\)/);
  });

  it("cuts a long answer down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(500, "x".repeat(2000))));
    const probe = await load();
    expect((await probe("acc", "london")).body).toHaveLength(300);
  });
});
