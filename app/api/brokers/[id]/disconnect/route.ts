import { createClient } from "@supabase/supabase-js";
import { undeployMetaAccount } from "@/lib/metaapi";
import { DbWriteError, isDbDown, writeWithRetry } from "@/lib/dbRetry";
import { dropWindowRecord } from "@/lib/metaLifecycle";
import { getSyncConfig, reconnectAvailableAt } from "@/lib/syncPolicy";

export const maxDuration = 60;

const DB_DOWN_MESSAGE =
  "Glint could not reach the database. Check your connection and press Disconnect again.";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const { userId } = await req.json();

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
      console.error("Broker disconnect lookup failed:", readError);
      if (isDbDown(readError))
        return Response.json(
          { success: false, error: DB_DOWN_MESSAGE },
          { status: 503 },
        );
      return Response.json(
        {
          success: false,
          error:
            "Glint could not verify this broker account. Please try again.",
        },
        { status: 500 },
      );
    }

    if (!connection) {
      return Response.json(
        { success: false, error: "Connection not found" },
        { status: 404 },
      );
    }

    if (connection.meta_account_id) {
      try {
        await undeployMetaAccount(connection.meta_account_id);
      } catch {}
    }

    let availableAt: Date | null = null;
    if (connection.deploy_state && connection.deploy_state !== "undeployed") {
      const startedMs = Date.parse(connection.deployed_at || "");
      availableAt = reconnectAvailableAt(
        new Date(Number.isFinite(startedMs) ? startedMs : Date.now()),
        getSyncConfig(),
      );
      await dropWindowRecord(connection, "disconnect");
    }

    await writeWithRetry(() =>
      supabase
        .from("broker_connections")
        .update({
          is_active: false,
          sync_status: "disconnected",
          account_balance: 0,
          sync_lock_until: null,
          reconnect_available_at: availableAt
            ? availableAt.toISOString()
            : null,
        })
        .eq("id", id),
    );

    return Response.json({
      success: true,
      reconnectAvailableAt: availableAt ? availableAt.toISOString() : null,
    });
  } catch (err: any) {
    if (err instanceof DbWriteError) {
      return Response.json(
        {
          success: false,
          error:
            "The broker was stopped, but Glint could not save it because the database did not answer. Press Disconnect again.",
        },
        { status: 503 },
      );
    }
    return Response.json(
      { success: false, error: err.message },
      { status: 500 },
    );
  }
}
