import { getMetaAccountDetailed, probeAccountInfo } from "./metaapi";
import { logMeta } from "./metaUsage";

export interface Probe {
  ok: boolean;
  region: string | null;
  status: number | null;
  body: string | null;
  error: string | null;
  ms: number;
}

export interface Snapshot {
  at: string;
  sinceDeploySec: number | null;
  state: string | null;
  connectionStatus: string | null;
  region: string | null;
  login: string | null;
  server: string | null;
  version: number | null;
  connections: number;
  replicas: number;
  provisioning: {
    ok: boolean;
    status: number | null;
    ms: number;
    error: string | null;
  };
  client: Probe | null;
}

export type VerdictCode =
  | "connected"
  | "broker_not_connected"
  | "not_deployed"
  | "metaapi_unreachable"
  | "client_api_unreachable"
  | "client_api_error"
  | "token_rejected"
  | "account_missing"
  | "unknown";

export interface Verdict {
  code: VerdictCode;
  summary: string;
  next: string[];
}

export interface TimelineEntry {
  t: number | null;
  state: string | null;
  connectionStatus: string | null;
  clientStatus: number | null;
  clientError: string | null;
  clientMessage: string | null;
  clientMs: number | null;
  provisioningMs: number;
}

const MILESTONES = [15, 45, 90, 180, 300, 600];
const MAX_TIMELINE = 24;
const NOT_CONNECTED =
  /not connected to (the )?broker|connecting to (the )?broker/i;

const store = (): Map<string, Snapshot[]> => {
  const holder = globalThis as any;
  if (!holder.__glintConnectTrace)
    holder.__glintConnectTrace = new Map<string, Snapshot[]>();
  return holder.__glintConnectTrace;
};

const messageOf = (body: string | null) => {
  if (!body) return null;
  try {
    const parsed = JSON.parse(body);
    if (parsed?.message) return String(parsed.message).slice(0, 160);
  } catch {}
  return body.slice(0, 160);
};

export const takeSnapshot = async (args: {
  metaId: string;
  region?: string | null;
  deployedAtMs?: number | null;
}): Promise<Snapshot> => {
  const detail = await getMetaAccountDetailed(args.metaId);
  const account = detail.account;
  const region = args.region || account?.region || undefined;
  const skipClient =
    detail.status === 401 || detail.status === 403 || detail.status === 404;
  const client = skipClient
    ? null
    : await probeAccountInfo(args.metaId, region).catch(() => null);

  return {
    at: new Date().toISOString(),
    sinceDeploySec: args.deployedAtMs
      ? Math.round((Date.now() - args.deployedAtMs) / 1000)
      : null,
    state: account?.state ?? null,
    connectionStatus: account?.connectionStatus ?? null,
    region: account?.region ?? args.region ?? null,
    login: account?.login != null ? String(account.login) : null,
    server: account?.server != null ? String(account.server) : null,
    version: typeof account?.version === "number" ? account.version : null,
    connections: Array.isArray(account?.connections)
      ? account.connections.length
      : 0,
    replicas: Array.isArray(account?.accountReplicas)
      ? account.accountReplicas.length
      : 0,
    provisioning: {
      ok: detail.ok,
      status: detail.status,
      ms: detail.ms,
      error: detail.error,
    },
    client,
  };
};

export const classify = (s: Snapshot): Verdict => {
  const p = s.provisioning;
  const c = s.client;
  const minutes =
    s.sinceDeploySec === null ? null : Math.round(s.sinceDeploySec / 60);

  if (
    p.status === 401 ||
    p.status === 403 ||
    c?.status === 401 ||
    c?.status === 403
  ) {
    return {
      code: "token_rejected",
      summary: "MetaApi rejected the API token.",
      next: [
        "Check META_API_KEY in .env.local is complete, not expired and has no quotes or spaces.",
        "Restart the dev server after changing it.",
      ],
    };
  }

  if (p.status === 404) {
    return {
      code: "account_missing",
      summary:
        "MetaApi has no account with this id. It was deleted or never finished being created.",
      next: ["Press Remove on the card and add the account again."],
    };
  }

  if (!p.ok && p.status === null && (!c || c.status === null)) {
    return {
      code: "metaapi_unreachable",
      summary: `Glint could not reach MetaApi at all (${p.error || c?.error || "no answer"}). This is the network between this computer and MetaApi, not the broker.`,
      next: [
        "Check the internet connection on the machine running the dev server.",
        "Try again from another network, such as a phone hotspot.",
      ],
    };
  }

  if (s.state && s.state !== "DEPLOYED") {
    return {
      code: "not_deployed",
      summary: `MetaApi says the account is ${s.state}, so no terminal is running for it.`,
      next:
        s.state === "DEPLOYING"
          ? [
              "MetaApi is still starting it. Check again in a minute.",
              "If it stays DEPLOYING for over 10 minutes, send the account id to MetaApi support.",
            ]
          : ["Press Reconnect, then check again while it shows as deployed."],
    };
  }

  if (s.connectionStatus === "CONNECTED") {
    if (c?.ok) {
      return {
        code: "connected",
        summary:
          "MetaApi is connected to the broker and Glint can read the account.",
        next: [],
      };
    }
    if (c && c.status === null) {
      return {
        code: "client_api_unreachable",
        summary: `MetaApi is connected to the broker, but Glint could not reach the MetaApi client API (${c.error || "no answer"}).`,
        next: [
          "This is the network between this computer and MetaApi.",
          "Try again from another network.",
        ],
      };
    }
    return {
      code: "client_api_error",
      summary: `MetaApi is connected to the broker, but the client API answered ${c?.status ?? "nothing"}.`,
      next: [
        "Check the region matches the account region.",
        "Send the status and message to MetaApi support if it keeps happening.",
      ],
    };
  }

  if (
    c &&
    (c.status === 504 || c.status === 202 || NOT_CONNECTED.test(c.body || ""))
  ) {
    if (minutes !== null && minutes < 5) {
      return {
        code: "broker_not_connected",
        summary: `MetaApi started the account ${minutes} minute${minutes === 1 ? "" : "s"} ago and its terminal is still trying to log in to the broker. Under 5 minutes can be normal.`,
        next: ["Check again in a few minutes before closing the window."],
      };
    }
    return {
      code: "broker_not_connected",
      summary: `MetaApi is running the account and answering, but its terminal has not been able to log in to the broker${minutes === null ? "" : ` after ${minutes} minutes`}. So this is between MetaApi and the broker.`,
      next: [
        "Log into the same login, password and server by hand in the MT5 desktop app.",
        "Check the password is the trading password, not the investor password and not the broker website password.",
        "Check the server name matches the one the broker shows for this account, letter for letter.",
        "If all of that is right, send MetaApi support the account id, the server and the login, and say it is DEPLOYED but DISCONNECTED.",
      ],
    };
  }

  if (c && c.status === null && c.error) {
    return {
      code: "client_api_unreachable",
      summary: `MetaApi says the account is running, but Glint could not reach the client API (${c.error}).`,
      next: [
        "This is the network between this computer and MetaApi.",
        "Try again from another network.",
      ],
    };
  }

  if (c?.ok) {
    return {
      code: "connected",
      summary: "The client API answers, so the account is connected.",
      next: [],
    };
  }

  if (c?.status) {
    return {
      code: "client_api_error",
      summary: `The MetaApi client API answered ${c.status}${c.body ? `: ${messageOf(c.body)}` : ""}.`,
      next: [
        "Send this status and message to MetaApi support with the account id.",
      ],
    };
  }

  return {
    code: "unknown",
    summary: "Glint could not tell what is wrong from the answers it got.",
    next: [
      "Open the diagnose page while the account is deployed and send me the result.",
    ],
  };
};

export const failureMessage = (
  code: VerdictCode | null | undefined,
  server?: string | null,
) => {
  switch (code) {
    case "broker_not_connected":
      return `MetaApi started the account but could not log in to ${server || "the broker"}. Check the login, the trading password and the exact server name. If they are right, ask MetaApi support.`;
    case "metaapi_unreachable":
    case "client_api_unreachable":
      return "Glint could not reach MetaApi to confirm the connection. This looks like a network problem. Press Reconnect when your connection is stable.";
    case "token_rejected":
      return "MetaApi rejected the API token. Check META_API_KEY and restart the server.";
    default:
      return "Could not connect to the broker. Check the login, password and server, then press Reconnect.";
  }
};

const brief = (s: Snapshot): TimelineEntry => ({
  t: s.sinceDeploySec,
  state: s.state,
  connectionStatus: s.connectionStatus,
  clientStatus: s.client?.status ?? null,
  clientError: s.client?.error ?? null,
  clientMessage: messageOf(s.client?.body ?? null),
  clientMs: s.client?.ms ?? null,
  provisioningMs: s.provisioning.ms,
});

export const remember = (connectionId: string, snapshot: Snapshot) => {
  const list = store().get(connectionId) || [];
  list.push(snapshot);
  if (list.length > MAX_TIMELINE) list.shift();
  store().set(connectionId, list);
};

export const timelineFor = (connectionId: string): TimelineEntry[] =>
  (store().get(connectionId) || []).map(brief);

export const clearTrace = (connectionId: string) => {
  store().delete(connectionId);
};

export const shouldProbe = (
  connectionId: string,
  sinceDeploySec: number | null,
) => {
  const seen = store().get(connectionId) || [];
  if (sinceDeploySec === null) return seen.length === 0;
  const last = seen.length ? (seen[seen.length - 1].sinceDeploySec ?? -1) : -1;
  return MILESTONES.some((m) => m > last && sinceDeploySec >= m);
};

export const traceConnect = async (
  conn: { id: string; meta_account_id: string },
  deployedAtMs: number | null,
  region?: string | null,
): Promise<Snapshot | null> => {
  const since = deployedAtMs
    ? Math.round((Date.now() - deployedAtMs) / 1000)
    : null;
  if (!shouldProbe(conn.id, since)) return null;

  const snapshot = await takeSnapshot({
    metaId: conn.meta_account_id,
    region,
    deployedAtMs,
  });
  remember(conn.id, snapshot);
  const verdict = classify(snapshot);
  logMeta("connect_probe", {
    connectionId: conn.id,
    metaAccountId: conn.meta_account_id,
    sinceDeploySec: snapshot.sinceDeploySec,
    state: snapshot.state,
    connectionStatus: snapshot.connectionStatus,
    region: snapshot.region,
    provisioning: snapshot.provisioning,
    client: snapshot.client,
    verdict: verdict.code,
    summary: verdict.summary,
  });
  return snapshot;
};
