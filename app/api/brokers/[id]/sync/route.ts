import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { triggerUserSync } from "@/lib/syncScheduler";

export const maxDuration = 300;

const SKIP_MESSAGES: Record<string, string> = {
  inactive_connection: "This account is disconnected.",
  starting: "Still connecting. Try again in a minute.",
};

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { userId } = await req.json();

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data: connection } = await supabase
      .from("broker_connections")
      .select("user_id")
      .eq("id", id)
      .single();

    if (!connection || connection.user_id !== userId) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const plan = await triggerUserSync(userId, "manual", id);
    const item = plan.results[0];

    if (item?.action === "undeploy") {
      return Response.json({ success: true, ended: true });
    }

    if (!item || item.action === "skip") {
      const reason = item?.reason || "none";
      if (reason === "fresh") return Response.json({ success: true, synced: 0, skipped: 0, fresh: true });
      return Response.json(
        { success: false, error: item?.error || SKIP_MESSAGES[reason] || "Nothing to sync right now." },
        { status: 200 },
      );
    }

    if (item.action === "sync") {
      const result = (await plan.run()).get(id);
      return Response.json({ success: !result?.error, ...result });
    }

    after(async () => {
      await plan.run();
    });
    return Response.json({ success: true, synced: 0, skipped: 0, started: true });
  } catch (err: any) {
    return Response.json({ success: false, error: err.message }, { status: 500 });
  }
}
