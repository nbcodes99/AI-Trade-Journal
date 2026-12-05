import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { planConnection } from "@/lib/syncScheduler";
import { syncBrokerTrades } from "@/lib/brokerSync";
import { isDbDown } from "@/lib/dbRetry";
import { isExpired } from "@/lib/syncPolicy";

export const maxDuration = 300;

const PENDING = ["deploying", "syncing", "pending"];

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = new URL(req.url).searchParams.get("userId");

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data: connection, error: readError } = await supabase
      .from("broker_connections")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      console.error("Broker status lookup failed:", readError);
      if (isDbDown(readError))
        return Response.json(
          { error: "Database unreachable" },
          { status: 503 },
        );
      return Response.json(
        { error: "Could not verify the broker connection" },
        { status: 500 },
      );
    }

    if (!connection) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (!connection.meta_account_id) {
      return Response.json({ status: "pending", connection });
    }

    const lockActive =
      connection.sync_lock_until &&
      Date.parse(connection.sync_lock_until) > Date.now();

    const expired = isExpired(connection, new Date());

    if (
      connection.is_active &&
      (PENDING.includes(connection.sync_status) || expired) &&
      !lockActive
    ) {
      if (connection.sync_status === "syncing") {
        connection.sync_status = connection.history_synced
          ? "success"
          : "pending";
        await supabase
          .from("broker_connections")
          .update({ sync_status: connection.sync_status })
          .eq("id", id);
      }
      const { run } = await planConnection(connection, "status");
      if (run) {
        after(async () => {
          await syncBrokerTrades(id, { trigger: "status" });
        });
      }
    }

    const { data: latest } = expired
      ? await supabase
          .from("broker_connections")
          .select("*")
          .eq("id", id)
          .single()
      : { data: null };
    const current = latest || connection;

    return Response.json({
      status:
        current.deploy_state === "undeployed" ? "idle" : current.deploy_state,
      connection: current,
    });
  } catch (err: any) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
