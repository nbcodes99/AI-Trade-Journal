import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { triggerUserSync } from "@/lib/syncScheduler";
import type { SyncTrigger } from "@/lib/syncPolicy";

export const maxDuration = 300;

const ALLOWED: SyncTrigger[] = ["login", "dashboard", "journal", "manual"];

export async function POST(req: Request) {
  try {
    const { userId, trigger } = await req.json();
    if (!userId) return Response.json({ success: false, error: "Missing user" }, { status: 400 });

    const kind: SyncTrigger = ALLOWED.includes(trigger) ? trigger : "dashboard";
    const plan = await triggerUserSync(userId, kind, undefined, { deferEnd: true });

    if (plan.work.length || plan.closing.length) {
      after(async () => {
        await plan.run();
      });
    }

    return Response.json({
      success: true,
      working: plan.work.length > 0 || plan.closing.length > 0,
      connections: plan.results.map((r) => ({ id: r.connectionId, action: r.action, reason: r.reason })),
    });
  } catch (err: any) {
    return Response.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const userId = new URL(req.url).searchParams.get("userId");
    if (!userId) return Response.json({ error: "Missing user" }, { status: 400 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    const { data } = await supabase
      .from("broker_connections")
      .select("sync_status, last_synced_at")
      .eq("user_id", userId)
      .eq("is_active", true);

    const rows = (data || []) as { sync_status: string; last_synced_at: string | null }[];
    const lastSyncedAt = rows.reduce<string | null>(
      (best, r) => (r.last_synced_at && (!best || r.last_synced_at > best) ? r.last_synced_at : best),
      null,
    );

    return Response.json({
      syncing: rows.some((r) => ["deploying", "syncing"].includes(r.sync_status)),
      lastSyncedAt,
    });
  } catch (err: any) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
