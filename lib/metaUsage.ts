import { admin } from "./supabaseAdmin";
import { getSyncConfig, type SyncTrigger } from "./syncPolicy";

export const logMeta = (event: string, data: Record<string, unknown> = {}) => {
  console.log(JSON.stringify({ tag: "metaapi", event, ...data, at: new Date().toISOString() }));
};

interface UsageTarget {
  id: string;
  user_id?: string | null;
  meta_account_id?: string | null;
  broker?: string | null;
  account_login?: string | null;
}

export const openUsage = async (conn: UsageTarget, trigger: SyncTrigger, windowEndsAt: Date): Promise<string | null> => {
  try {
    const { data, error } = await admin
      .from("metaapi_usage")
      .insert({
        connection_id: conn.id,
        user_id: conn.user_id ?? null,
        meta_account_id: conn.meta_account_id ?? null,
        broker: conn.broker ?? null,
        account_login: conn.account_login ?? null,
        trigger,
        deployed_at: new Date().toISOString(),
        window_ends_at: windowEndsAt.toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return (data as any)?.id ?? null;
  } catch (err: any) {
    logMeta("usage_open_failed", { connectionId: conn.id, error: err?.message });
    return null;
  }
};

export const closeUsage = async (usageId: string | null | undefined, reason: string) => {
  if (!usageId) return null;
  const cfg = getSyncConfig();
  try {
    const { error } = await admin.rpc("close_usage", {
      p_usage_id: usageId,
      p_reason: reason,
      p_min_billed_hours: cfg.minBilledHours,
      p_hourly_rate: cfg.hourlyRateUsd,
    });
    if (error) throw new Error(error.message);
    const { data } = await admin
      .from("metaapi_usage")
      .select("deployed_seconds, billed_hours, est_cost_usd, syncs, trades_imported")
      .eq("id", usageId)
      .single();
    return data as any;
  } catch (err: any) {
    logMeta("usage_close_failed", { usageId, error: err?.message });
    return null;
  }
};

export const bumpUsage = async (usageId: string | null | undefined, syncs: number, trades: number, ready: boolean) => {
  if (!usageId) return;
  try {
    await admin.rpc("bump_usage", { p_usage_id: usageId, p_syncs: syncs, p_trades: trades, p_ready: ready });
  } catch {}
};

export const FREE_CLOSE_REASONS = ["deploy_failed", "connect_failed", "external"];

export const lastCountedWindowStart = async (
  userId: string,
  broker: string,
  accountLogin: string,
  hours: number,
  now = new Date(),
): Promise<Date | null> => {
  if (hours <= 0) return null;
  try {
    const since = new Date(now.getTime() - hours * 3600 * 1000).toISOString();
    const { data, error } = await admin
      .from("metaapi_usage")
      .select("deployed_at, close_reason")
      .eq("user_id", userId)
      .eq("broker", broker)
      .eq("account_login", String(accountLogin))
      .gte("deployed_at", since);
    if (error) throw new Error(error.message);
    const times = ((data || []) as { deployed_at: string; close_reason: string | null }[])
      .filter((r) => !FREE_CLOSE_REASONS.includes(r.close_reason || ""))
      .map((r) => Date.parse(r.deployed_at))
      .filter((t) => Number.isFinite(t));
    return times.length ? new Date(Math.max(...times)) : null;
  } catch {
    return null;
  }
};
