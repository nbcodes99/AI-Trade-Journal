import { createClient } from "@supabase/supabase-js";
import { decrypt } from "@/lib/encryption";
import {
  createMetaAccount,
  findMetaAccountByName,
  getMetaAccount,
  isTimeoutError,
} from "@/lib/metaapi";
import { startWindow } from "@/lib/metaLifecycle";
import { cooldownLeftMs, formatWait } from "@/lib/syncPolicy";
import { isDbDown } from "@/lib/dbRetry";

export const maxDuration = 300;

const NETWORK_PATTERN =
  /fetch failed|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR/i;

const isNetworkError = (err: any) =>
  isTimeoutError(err) ||
  err instanceof TypeError ||
  NETWORK_PATTERN.test(`${err?.message || ""} ${err?.cause?.code || ""}`);

const isMissing = (err: any) => err?.status === 404;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withRetry = async <T>(
  task: () => Promise<T>,
  attempts = 3,
  retryTimeouts = true,
): Promise<T> => {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await task();
    } catch (err) {
      lastError = err;
      if (!isNetworkError(err) || i === attempts) break;
      if (!retryTimeouts && isTimeoutError(err)) break;
      await wait(1500 * i);
    }
  }
  throw lastError;
};

export async function POST(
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

    const { data: connection, error: readError } = await supabase
      .from("broker_connections")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      console.error("Broker reconnect lookup failed:", readError);
      const databaseDown = isDbDown(readError);
      return Response.json(
        {
          success: false,
          error: databaseDown
            ? "Glint could not reach the database. Please try again."
            : "Glint could not verify this broker account. Please try again.",
        },
        { status: databaseDown ? 503 : 500 },
      );
    }

    if (!connection) {
      return Response.json(
        { success: false, error: "Connection not found" },
        { status: 404 },
      );
    }

    if (connection.is_active) {
      return Response.json(
        { success: false, error: "This account is already connected" },
        { status: 400 },
      );
    }

    const left = cooldownLeftMs(connection.reconnect_available_at, Date.now());
    if (left > 0) {
      return Response.json(
        {
          success: false,
          error: `Each account gets one window every 24 hours. You can reconnect in ${formatWait(left)}.`,
          availableAt: connection.reconnect_available_at,
        },
        { status: 429 },
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .single();
    if (profile?.plan !== "pro") {
      return Response.json(
        { success: false, error: "Pro subscription required" },
        { status: 403 },
      );
    }

    const isProp = connection.broker === "prop";
    let clashQuery = supabase
      .from("broker_connections")
      .select("id")
      .eq("user_id", userId)
      .eq("broker", connection.broker)
      .eq("is_active", true)
      .neq("id", id);
    if (isProp)
      clashQuery = clashQuery.eq("account_login", connection.account_login);
    const { data: clash } = await clashQuery.maybeSingle();

    if (clash) {
      return Response.json(
        {
          success: false,
          error: isProp
            ? "This account is already connected."
            : "Another account for this broker is already connected. Disconnect it first.",
        },
        { status: 400 },
      );
    }

    let password: string;
    try {
      password = decrypt(connection.account_password_enc);
    } catch {
      return Response.json(
        {
          success: false,
          error:
            "Saved credentials could not be read. Remove this account and connect it again.",
        },
        { status: 422 },
      );
    }

    let metaAccountId: string | null = null;

    if (connection.meta_account_id) {
      try {
        await withRetry(() => getMetaAccount(connection.meta_account_id));
        metaAccountId = connection.meta_account_id;
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
    }

    if (!metaAccountId) {
      const name = `Glint_${userId.slice(0, 8)}_${connection.broker}${isProp ? `_${connection.account_login}` : ""}`;
      const platform = connection.platform || "mt5";
      const existing = await findMetaAccountByName({
        name,
        login: connection.account_login,
        server: connection.server_name,
      });
      if (existing) {
        metaAccountId = existing.id;
      } else {
        const lookup = {
          name,
          login: connection.account_login,
          server: connection.server_name,
        };
        try {
          const created = await withRetry(
            () =>
              createMetaAccount({
                login: connection.account_login,
                password,
                server: connection.server_name,
                platform,
                name,
              }),
            3,
            false,
          );
          metaAccountId = created.id;
        } catch (err) {
          const late = isTimeoutError(err)
            ? await findMetaAccountByName(lookup)
            : null;
          if (!late) throw err;
          metaAccountId = late.id;
        }
      }
    }

    const readyId: string = metaAccountId;

    const { error: updateError } = await supabase
      .from("broker_connections")
      .update({
        meta_account_id: readyId,
        is_active: true,
        sync_status: "deploying",
        sync_error: null,
        sync_started_at: null,
        history_synced: false,
        account_balance: 0,
        deploy_state: "undeployed",
        deployed_at: null,
        window_ends_at: null,
        last_window_ended_at: null,
        reconnect_available_at: null,
        current_usage_id: null,
        sync_cursor: null,
        sync_lock_until: null,
        consecutive_failures: 0,
        next_attempt_at: null,
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (updateError) throw new Error(updateError.message);

    try {
      await withRetry(() =>
        startWindow(
          {
            id,
            user_id: userId,
            meta_account_id: readyId,
            broker: connection.broker,
            account_login: connection.account_login,
          },
          "reconnect",
        ),
      );
    } catch (err: any) {
      await supabase
        .from("broker_connections")
        .update({
          is_active: false,
          sync_status: "disconnected",
          sync_error: isTimeoutError(err)
            ? "MetaApi took too long to answer. Press Reconnect to try again."
            : err?.message || "Could not start the broker connection",
          deploy_state: "undeployed",
          deployed_at: null,
          window_ends_at: null,
          current_usage_id: null,
        })
        .eq("id", id);
      throw err;
    }

    return Response.json({
      success: true,
      connectionId: id,
      metaAccountId: readyId,
    });
  } catch (err: any) {
    console.error("Broker reconnect error:", err);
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
            "MetaApi took too long to answer. Wait a minute, then press Reconnect again.",
        },
        { status: 504 },
      );
    }
    if (isNetworkError(err)) {
      return Response.json(
        {
          success: false,
          error:
            "Can't reach MetaApi right now. Check your internet connection and try again.",
        },
        { status: 503 },
      );
    }
    return Response.json(
      { success: false, error: err?.message || "Failed to reconnect broker" },
      { status: 500 },
    );
  }
}
