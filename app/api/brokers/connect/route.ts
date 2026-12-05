import { createClient } from "@supabase/supabase-js";
import { encrypt } from "@/lib/encryption";
import {
  createMetaAccount,
  deleteMetaAccount,
  findMetaAccountByName,
  isTimeoutError,
} from "@/lib/metaapi";
import { startWindow } from "@/lib/metaLifecycle";
import { lastCountedWindowStart } from "@/lib/metaUsage";
import { isDbDown } from "@/lib/dbRetry";
import {
  formatWait,
  getSyncConfig,
  reconnectAvailableAt,
} from "@/lib/syncPolicy";

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const {
      userId,
      broker,
      brokerDisplayName,
      accountLogin,
      accountPassword,
      serverName,
      platform,
    } = await req.json();

    if (
      !userId ||
      !broker ||
      !accountLogin ||
      !accountPassword ||
      !serverName
    ) {
      return Response.json(
        { success: false, error: "All fields required" },
        { status: 400 },
      );
    }

    const isProp = broker === "prop";
    const displayName = String(brokerDisplayName || "")
      .trim()
      .slice(0, 40);
    if (isProp && !displayName) {
      return Response.json(
        { success: false, error: "Enter the name of your prop firm" },
        { status: 400 },
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) {
      console.error("Broker connect profile lookup failed:", profileError);
      return Response.json(
        {
          success: false,
          error: isDbDown(profileError)
            ? "Glint could not reach the database. Please try again."
            : "Could not verify your subscription. Please try again.",
        },
        { status: isDbDown(profileError) ? 503 : 500 },
      );
    }

    if (profile?.plan !== "pro") {
      return Response.json(
        { success: false, error: "Pro subscription required" },
        { status: 403 },
      );
    }

    let existingQuery = supabase
      .from("broker_connections")
      .select("id")
      .eq("user_id", userId)
      .eq("broker", broker)
      .eq("is_active", true);
    if (isProp)
      existingQuery = existingQuery.eq("account_login", String(accountLogin));
    const { data: existing, error: existingError } =
      await existingQuery.maybeSingle();

    if (existingError) {
      console.error("Broker connect duplicate lookup failed:", existingError);
      return Response.json(
        {
          success: false,
          error: isDbDown(existingError)
            ? "Glint could not reach the database. Please try again."
            : "Could not check existing broker accounts. Please try again.",
        },
        { status: isDbDown(existingError) ? 503 : 500 },
      );
    }

    if (existing) {
      return Response.json(
        {
          success: false,
          error: isProp
            ? "This account is already connected"
            : "Already connected to this broker",
        },
        { status: 400 },
      );
    }

    const cfg = getSyncConfig();
    const lastWindow = await lastCountedWindowStart(
      userId,
      broker,
      String(accountLogin),
      cfg.reconnectCooldownHours,
    );
    const availableAt = lastWindow
      ? reconnectAvailableAt(lastWindow, cfg)
      : null;
    if (availableAt && availableAt.getTime() > Date.now()) {
      return Response.json(
        {
          success: false,
          error: `This account already had its window for today. You can connect it again in ${formatWait(availableAt.getTime() - Date.now())}.`,
          availableAt: availableAt.toISOString(),
        },
        { status: 429 },
      );
    }

    const metaName = `Glint_${userId.slice(0, 8)}_${broker}${isProp ? `_${accountLogin}` : ""}`;
    const createArgs = {
      login: accountLogin,
      password: accountPassword,
      server: serverName,
      platform: platform || "mt5",
      name: metaName,
    };
    const adoptExisting = () =>
      findMetaAccountByName({
        name: metaName,
        login: String(accountLogin),
        server: serverName,
      });

    let metaResult: { id: string };
    try {
      metaResult = await createMetaAccount(createArgs);
    } catch (err: any) {
      const duplicate = /already (exist|added)|duplicate/i.test(
        String(err?.message || ""),
      );
      const found =
        isTimeoutError(err) || duplicate ? await adoptExisting() : null;
      if (!found) throw err;
      metaResult = found;
    }

    const metaAccountId = metaResult.id;

    const { data: connection, error: dbErr } = await supabase
      .from("broker_connections")
      .insert({
        user_id: userId,
        broker,
        broker_display_name: isProp ? displayName : brokerDisplayName,
        account_login: accountLogin,
        account_password_enc: encrypt(accountPassword),
        server_name: serverName,
        platform: platform || "mt5",
        meta_account_id: metaAccountId,
        sync_status: "deploying",
        is_active: true,
        deploy_state: "undeployed",
        last_seen_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (dbErr || !connection) {
      await deleteMetaAccount(metaAccountId).catch(() => null);
      throw new Error(dbErr?.message || "Could not save the connection");
    }

    try {
      await startWindow(
        {
          id: connection.id,
          user_id: userId,
          meta_account_id: metaAccountId,
          broker,
          account_login: accountLogin,
        },
        "connect",
      );
    } catch (err) {
      await deleteMetaAccount(metaAccountId).catch(() => null);
      await supabase
        .from("broker_connections")
        .delete()
        .eq("id", connection.id);
      throw err;
    }

    return Response.json({
      success: true,
      connectionId: connection.id,
      metaAccountId,
    });
  } catch (err: any) {
    console.error("Broker connect error:", err);
    if (err?.code === "META_AUTH") {
      return Response.json(
        { success: false, error: err.message },
        { status: 503 },
      );
    }
    if (isTimeoutError(err)) {
      return Response.json(
        {
          success: false,
          error:
            "MetaApi took too long to answer. Wait a minute, then try connecting again.",
        },
        { status: 504 },
      );
    }
    return Response.json(
      { success: false, error: err.message || "Failed to connect broker" },
      { status: 500 },
    );
  }
}
