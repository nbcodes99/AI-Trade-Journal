import { createClient } from "@supabase/supabase-js";
import { getSyncConfig } from "@/lib/syncPolicy";

export const dynamic = "force-dynamic";

const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getSyncConfig();
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  const [accounts, daily, active] = await Promise.all([
    supabase.from("metaapi_cost_by_account").select("*").order("est_cost_usd", { ascending: false }),
    supabase.from("metaapi_cost_daily").select("*").order("day", { ascending: false }).limit(30),
    supabase.from("broker_connections").select("id", { count: "exact", head: true }).eq("is_active", true),
  ]);

  if (accounts.error || daily.error) {
    return Response.json(
      { error: accounts.error?.message || daily.error?.message, hint: "Run sql/005_metaapi_lifecycle.sql" },
      { status: 500 },
    );
  }

  const rows = (accounts.data || []) as any[];
  const deployedHours = rows.reduce((a, r) => a + Number(r.deployed_hours || 0), 0);
  const billedHours = rows.reduce((a, r) => a + Number(r.billed_hours || 0), 0);
  const estCost = rows.reduce((a, r) => a + Number(r.est_cost_usd || 0), 0);
  const connected = active.count || 0;
  const alwaysOnHours = connected * 24 * 30;
  const alwaysOnCost = alwaysOnHours * cfg.hourlyRateUsd;

  return Response.json({
    assumptions: { hourlyRateUsd: cfg.hourlyRateUsd, minBilledHoursPerStart: cfg.minBilledHours },
    last30Days: {
      connectedAccounts: connected,
      deployedHours: round(deployedHours),
      billedHours: round(billedHours),
      estCostUsd: round(estCost, 4),
      alwaysOnHours,
      alwaysOnCostUsd: round(alwaysOnCost, 4),
      estSavingPct: alwaysOnCost > 0 ? round((1 - estCost / alwaysOnCost) * 100, 1) : null,
    },
    accounts: rows,
    daily: daily.data,
  });
}
