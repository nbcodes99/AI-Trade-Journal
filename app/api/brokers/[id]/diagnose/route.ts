import { createClient } from "@supabase/supabase-js";
import {
  classify,
  takeSnapshot,
  timelineFor,
  type Snapshot,
  type TimelineEntry,
} from "@/lib/connectDiagnostic";
import { dbDownMessage, isDbDown } from "@/lib/dbRetry";
import { probeRegions } from "@/lib/metaapi";
import { getSyncConfig } from "@/lib/syncPolicy";
import { resilientFetch } from "@/lib/resilientFetch";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const WATCH_STEP_MS = 5000;
const WATCH_MAX_SECONDS = 45;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const entryOf = (s: Snapshot): TimelineEntry => ({
  t: s.sinceDeploySec,
  state: s.state,
  connectionStatus: s.connectionStatus,
  clientStatus: s.client?.status ?? null,
  clientError: s.client?.error ?? null,
  clientMessage: s.client?.body ? s.client.body.slice(0, 160) : null,
  clientMs: s.client?.ms ?? null,
  provisioningMs: s.provisioning.ms,
});

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const url = new URL(req.url);
    const userId = url.searchParams.get("userId");
    if (!userId)
      return Response.json({ error: "Missing user" }, { status: 400 });

    const watchSeconds = Math.min(
      WATCH_MAX_SECONDS,
      Math.max(0, Number(url.searchParams.get("watch")) || 0),
    );
    const wantRegions = url.searchParams.get("regions") === "1";

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { global: { fetch: resilientFetch } },
    );

    const { data: connection, error: readError } = await supabase
      .from("broker_connections")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (!connection) {
      if (isDbDown(readError))
        return Response.json(
          { error: dbDownMessage("Check") },
          { status: 503 },
        );
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    if (!connection.meta_account_id) {
      return Response.json(
        { error: "This connection has no MetaApi account yet." },
        { status: 400 },
      );
    }

    const deployedAtMs = Date.parse(connection.deployed_at || "") || null;
    const region = connection.meta_region || undefined;
    const metaId: string = connection.meta_account_id;

    let snapshot = await takeSnapshot({ metaId, region, deployedAtMs });
    const samples: TimelineEntry[] = [entryOf(snapshot)];

    if (
      watchSeconds > 0 &&
      snapshot.state === "DEPLOYED" &&
      snapshot.connectionStatus !== "CONNECTED"
    ) {
      const endAt = Date.now() + watchSeconds * 1000;
      while (Date.now() + WATCH_STEP_MS <= endAt) {
        await sleep(WATCH_STEP_MS);
        snapshot = await takeSnapshot({ metaId, region, deployedAtMs });
        samples.push(entryOf(snapshot));
        if (snapshot.connectionStatus === "CONNECTED" && snapshot.client?.ok)
          break;
      }
    }

    const verdict = classify(snapshot);
    const regions = wantRegions
      ? await probeRegions(metaId).catch(() => null)
      : null;

    const sync = getSyncConfig();
    const accountLogin = String(connection.account_login ?? "").trim();
    const accountServer = String(connection.server_name ?? "").trim();

    return Response.json({
      verdict: verdict.code,
      explanation: verdict.summary,
      next: verdict.next,
      connection: {
        id: connection.id,
        broker: connection.broker,
        login: connection.account_login,
        server: connection.server_name,
        platform: connection.platform,
        is_active: connection.is_active,
        deploy_state: connection.deploy_state,
        sync_status: connection.sync_status,
        sync_error: connection.sync_error ?? null,
        deployed_at: connection.deployed_at,
        window_ends_at: connection.window_ends_at,
        meta_account_id: metaId,
        meta_region: connection.meta_region ?? null,
      },
      metaApi: {
        state: snapshot.state,
        connectionStatus: snapshot.connectionStatus,
        region: snapshot.region,
        version: snapshot.version,
        connections: snapshot.connections,
        replicas: snapshot.replicas,
        login: snapshot.login,
        server: snapshot.server,
        provisioning: snapshot.provisioning,
      },
      matches:
        snapshot.login === null && snapshot.server === null
          ? null
          : {
              login: snapshot.login === accountLogin,
              server: snapshot.server === accountServer,
            },
      clientApi: snapshot.client,
      checks: {
        loginHasSpaces: accountLogin !== String(connection.account_login ?? ""),
        serverHasSpaces: accountServer !== String(connection.server_name ?? ""),
        loginIsNumeric: /^\d+$/.test(accountLogin),
        sinceDeploySeconds: snapshot.sinceDeploySec,
      },
      config: {
        limitMinutes: sync.connectFailMin,
        tokenPresent: Boolean(process.env.META_API_KEY),
        accountType: process.env.METAAPI_ACCOUNT_TYPE || null,
        reliability: process.env.METAAPI_RELIABILITY || null,
      },
      snapshot,
      timeline: samples.length > 1 ? samples : timelineFor(connection.id),
      regions,
    });
  } catch (err: any) {
    return Response.json(
      { error: err?.message || "Check failed" },
      { status: 500 },
    );
  }
}
