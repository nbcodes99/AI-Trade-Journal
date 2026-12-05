import { after } from "next/server";
import { runCronTick } from "@/lib/syncScheduler";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const tick = async () => {
  const startedAt = Date.now();
  try {
    const summary = await runCronTick();
    console.log(
      JSON.stringify({
        tag: "scheduler",
        event: "cron_tick",
        ms: Date.now() - startedAt,
        summary,
        at: new Date().toISOString(),
      }),
    );
    return { ok: true as const, summary };
  } catch (err: any) {
    console.error(
      JSON.stringify({
        tag: "scheduler",
        event: "cron_tick_failed",
        ms: Date.now() - startedAt,
        error: err?.message,
        at: new Date().toISOString(),
      }),
    );
    return { ok: false as const, error: err?.message || "Tick failed" };
  }
};

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret && process.env.VERCEL) {
    return Response.json(
      { error: "CRON_SECRET is not set on the server." },
      { status: 500 },
    );
  }
  if (
    cronSecret &&
    req.headers.get("authorization") !== `Bearer ${cronSecret}`
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (new URL(req.url).searchParams.get("wait") === "1") {
    const result = await tick();
    if (!result.ok)
      return Response.json(
        { success: false, error: result.error },
        { status: 500 },
      );
    return Response.json({ success: true, ...result.summary });
  }

  after(async () => {
    await tick();
  });
  return Response.json({ success: true, accepted: true }, { status: 202 });
}
