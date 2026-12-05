import { createClient } from "@supabase/supabase-js";
import { deleteMetaAccount } from "@/lib/metaapi";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const { userId } = await req.json();

    if (!userId) {
      return Response.json(
        { success: false, error: "Missing user" },
        { status: 400 },
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data: connection } = await supabase
      .from("broker_connections")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (!connection) {
      return Response.json(
        { success: false, error: "Connection not found" },
        { status: 404 },
      );
    }

    if (connection.is_active) {
      return Response.json(
        {
          success: false,
          error: "Disconnect this account before removing it.",
        },
        { status: 400 },
      );
    }

    if (connection.meta_account_id) {
      try {
        await deleteMetaAccount(connection.meta_account_id);
      } catch {}
    }

    const { data: related } = await supabase
      .from("broker_connections")
      .select("id")
      .eq("user_id", userId)
      .eq("broker", connection.broker)
      .eq("account_login", connection.account_login)
      .eq("is_active", false);

    const ids = Array.from(
      new Set([id, ...(related || []).map((r: any) => r.id)]),
    );

    await supabase
      .from("broker_trade_ids")
      .update({ broker_connection_id: null })
      .eq("user_id", userId)
      .in("broker_connection_id", ids);

    const { error } = await supabase
      .from("broker_connections")
      .delete()
      .eq("user_id", userId)
      .in("id", ids);

    if (error) throw new Error(error.message);

    return Response.json({ success: true });
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "Failed to remove account" },
      { status: 500 },
    );
  }
}
