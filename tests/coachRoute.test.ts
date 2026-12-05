import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "u1" } as any,
  plan: "pro" as string | null,
  create: vi.fn(),
}));

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: (...a: any[]) => h.create(...a) } };
  },
}));
vi.mock("@/lib/supabaseAdmin", () => ({
  admin: {
    auth: { getUser: async (token: string) => ({ data: { user: token === "good" ? h.user : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { plan: h.plan } }) }) }) }),
  },
}));

import { POST } from "./src/api/coach/route";

const call = (body: any, token: string | null = "good") =>
  POST(
    new Request("http://x/api/coach", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  h.plan = "pro";
  h.create.mockReset();
  h.create.mockResolvedValue({ choices: [{ message: { content: '{"behaviour":{}}' } }] });
});

describe("coach route", () => {
  it("refuses a request with no token or a bad token", async () => {
    expect((await call({ prompt: "x" }, null)).status).toBe(401);
    expect((await call({ prompt: "x" }, "nope")).status).toBe(401);
    expect(h.create).not.toHaveBeenCalled();
  });
  it("refuses free accounts", async () => {
    h.plan = "free";
    const res = await call({ prompt: "x" });
    expect(res.status).toBe(403);
    expect(h.create).not.toHaveBeenCalled();
  });
  it("rejects a missing or oversized prompt", async () => {
    expect((await call({})).status).toBe(400);
    expect((await call({ prompt: "   " })).status).toBe(400);
    expect((await call({ prompt: "x".repeat(14001) })).status).toBe(413);
  });
  it("asks for JSON and returns the model's text", async () => {
    const res = await call({ prompt: "findings" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: '{"behaviour":{}}' });
    const args = h.create.mock.calls[0][0];
    expect(args.model).toBe("gpt-4o-mini");
    expect(args.response_format).toEqual({ type: "json_object" });
    expect(args.messages[0].role).toBe("system");
    expect(args.messages[1]).toEqual({ role: "user", content: "findings" });
  });
  it("returns a readable error when OpenAI fails", async () => {
    h.create.mockRejectedValue(new Error("rate limited"));
    const res = await call({ prompt: "x" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("rate limited");
  });
});
