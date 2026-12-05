import { randomUUID } from "node:crypto";

const PROVISIONING_BASE =
  "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";
const REGIONS = ["london", "new-york", "singapore", "sydney", "tokyo"];
const PROVISIONING_TIMEOUT_MS = 30000;
const CREATE_TIMEOUT_MS =
  Number(process.env.METAAPI_CREATE_TIMEOUT_MS) || 170000;
const CREATE_ATTEMPT_MS =
  Number(process.env.METAAPI_CREATE_ATTEMPT_MS) || 20000;

export class HistoryNotReadyError extends Error {
  constructor(message = "History is still synchronizing") {
    super(message);
    Object.setPrototypeOf(this, HistoryNotReadyError.prototype);
  }
}

export class MetaApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    Object.setPrototypeOf(this, MetaApiError.prototype);
  }
}

export class MetaApiAuthError extends MetaApiError {
  code = "META_AUTH";
  constructor(detail: string, status = 401) {
    super(
      "Broker connections are temporarily unavailable. Please try again later.",
      status,
    );
    Object.setPrototypeOf(this, MetaApiAuthError.prototype);
    console.error(`[metaapi] ${detail}`);
  }
}

const metaToken = () => {
  const token = (process.env.META_API_KEY || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
  if (!token) {
    throw new MetaApiAuthError(
      "META_API_KEY is empty or missing. Set it in .env.local and restart the server.",
    );
  }
  return token;
};

const provisionHeaders = () => ({
  "auth-token": metaToken(),
  "Content-Type": "application/json",
});

const clientHeaders = () => ({ "auth-token": metaToken() });

const provisioning = (
  path: string,
  init: RequestInit = {},
  timeoutMs = PROVISIONING_TIMEOUT_MS,
) =>
  fetch(`${PROVISIONING_BASE}${path}`, {
    ...init,
    headers: {
      ...provisionHeaders(),
      ...((init.headers as Record<string, string> | undefined) || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const logApi = (event: string, data: Record<string, unknown>) => {
  console.log(
    JSON.stringify({
      tag: "metaapi",
      event,
      ...data,
      at: new Date().toISOString(),
    }),
  );
};

const timeoutError = () =>
  Object.assign(new Error("The operation was aborted due to timeout"), {
    name: "TimeoutError",
    code: 23,
  });

export const isTimeoutError = (err: any) =>
  err?.name === "TimeoutError" ||
  err?.name === "AbortError" ||
  err?.code === 23;

const failure = async (res: Response, fallback: string) => {
  const body: any = await res.json().catch(() => ({}));
  if (res.status === 401) {
    return new MetaApiAuthError(
      `MetaApi rejected META_API_KEY (${body?.message || "401"}). Check the token is complete, not expired and has no quotes or spaces, then restart the server.`,
    );
  }
  return new MetaApiError(
    body?.message || `${fallback}: ${res.status}`,
    res.status,
  );
};

export const createMetaAccount = async ({
  login,
  password,
  server,
  platform,
  name,
}: {
  login: string;
  password: string;
  server: string;
  platform: "mt4" | "mt5";
  name: string;
}) => {
  const transactionId = randomUUID().replace(/-/g, "");
  const payload = JSON.stringify({
    login,
    password,
    server,
    platform,
    name,
    magic: 0,
    type:
      process.env.METAAPI_ACCOUNT_TYPE === "cloud-g1" ? "cloud-g1" : "cloud-g2",
    ...(process.env.METAAPI_RELIABILITY === "regular" ||
    process.env.METAAPI_RELIABILITY === "high"
      ? { reliability: process.env.METAAPI_RELIABILITY }
      : {}),
    keywords: ["glint"],
  });
  const deadline = Date.now() + CREATE_TIMEOUT_MS;

  for (let attempt = 1; ; attempt++) {
    const left = deadline - Date.now();
    if (left <= 0) throw timeoutError();

    const startedAt = Date.now();
    let res: Response;
    try {
      res = await provisioning(
        "/users/current/accounts",
        {
          method: "POST",
          body: payload,
          headers: { "transaction-id": transactionId },
        },
        Math.min(left, CREATE_ATTEMPT_MS),
      );
    } catch (err: any) {
      const ms = Date.now() - startedAt;
      const retryable =
        isTimeoutError(err) ||
        !!err?.cause?.code ||
        /fetch failed/i.test(String(err?.message || ""));
      logApi("create_attempt_failed", {
        attempt,
        ms,
        error: err?.message,
        cause: err?.cause?.code || err?.name,
      });
      if (!retryable || deadline - Date.now() <= 1500)
        throw isTimeoutError(err) ? timeoutError() : err;
      await sleep(1000);
      continue;
    }
    logApi("create_attempt", {
      attempt,
      ms: Date.now() - startedAt,
      status: res.status,
    });

    if (res.status === 202) {
      const body: any = await res.json().catch(() => ({}));
      const hinted = Date.parse(body?.metadata?.recommendedRetryTime || "");
      const hintedSeconds = Number.isFinite(hinted)
        ? Math.ceil((hinted - Date.now()) / 1000)
        : 0;
      const wanted =
        Number(res.headers.get("retry-after")) ||
        Number(body?.retryAfter) ||
        hintedSeconds ||
        3;
      const pause = Math.min(Math.max(wanted, 1), 60) * 1000;
      logApi("create_pending", {
        attempt,
        status: 202,
        retryAfterSeconds: pause / 1000,
        message: body?.message,
        traceId: body?.traceId,
        body,
      });
      if (deadline - Date.now() <= pause) throw timeoutError();
      await sleep(pause);
      continue;
    }

    if (!res.ok) throw await failure(res, "MetaApi error");

    const body: any = await res.json().catch(() => ({}));
    if (typeof body?.id !== "string" || !body.id || /^\d+$/.test(body.id)) {
      logApi("create_bad_response", { status: res.status, body });
      throw new MetaApiError(
        `MetaApi did not return a usable account id (status ${res.status}). The full response is in the server log.`,
        502,
      );
    }
    logApi("account_created", {
      status: res.status,
      metaAccountId: body.id,
      attempt,
    });
    return body as { id: string };
  }
};

export const findMetaAccountByName = async (match: {
  name: string;
  login: string;
  server: string;
}): Promise<{ id: string } | null> => {
  try {
    const res = await provisioning(
      `/users/current/accounts?query=${encodeURIComponent(match.name)}&limit=50`,
    );
    if (!res.ok) return null;
    const body: any = await res.json();
    const rows: any[] = Array.isArray(body)
      ? body
      : Array.isArray(body?.items)
        ? body.items
        : [];
    const hit = rows.find(
      (a) =>
        a?.name === match.name &&
        String(a.login) === String(match.login) &&
        String(a.server || "").toLowerCase() ===
          String(match.server).toLowerCase() &&
        (a.id || a._id),
    );
    return hit ? { id: String(hit.id ?? hit._id) } : null;
  } catch {
    return null;
  }
};

export const getMetaAccount = async (accountId: string) => {
  const res = await provisioning(`/users/current/accounts/${accountId}`);
  if (!res.ok) throw await failure(res, "Failed to get account");
  return res.json();
};

export const getMetaAccountDetailed = async (accountId: string) => {
  const started = Date.now();
  try {
    const res = await provisioning(
      `/users/current/accounts/${accountId}`,
      {},
      15000,
    );
    const text = await res.text().catch(() => "");
    let account: any = null;
    try {
      account = text ? JSON.parse(text) : null;
    } catch {
      account = null;
    }
    return {
      ok: res.ok,
      status: res.status as number | null,
      account: res.ok ? account : null,
      body: res.ok ? null : text.slice(0, 300),
      error: null as string | null,
      ms: Date.now() - started,
    };
  } catch (err: any) {
    const code = err?.cause?.code ? ` (${err.cause.code})` : "";
    return {
      ok: false,
      status: null as number | null,
      account: null as any,
      body: null as string | null,
      error: `${err?.message || "request failed"}${code}`,
      ms: Date.now() - started,
    };
  }
};

export const deployMetaAccount = async (accountId: string) => {
  for (let attempt = 1; ; attempt++) {
    const startedAt = Date.now();
    const res = await provisioning(
      `/users/current/accounts/${accountId}/deploy`,
      { method: "POST" },
    );
    const text = res.ok
      ? ""
      : await res
          .clone()
          .text()
          .catch(() => "");
    logApi("deploy_request", {
      metaAccountId: accountId,
      attempt,
      status: res.status,
      ms: Date.now() - startedAt,
      body: text.slice(0, 300) || undefined,
    });
    if (res.ok) return;
    if (res.status === 404 && attempt < 3) {
      await sleep(1500);
      continue;
    }
    throw await failure(res, "Failed to deploy account");
  }
};

export const undeployMetaAccount = async (accountId: string) => {
  const startedAt = Date.now();
  const res = await provisioning(
    `/users/current/accounts/${accountId}/undeploy`,
    { method: "POST" },
  );
  const text = res.ok
    ? ""
    : await res
        .clone()
        .text()
        .catch(() => "");
  logApi("undeploy_request", {
    metaAccountId: accountId,
    status: res.status,
    ms: Date.now() - startedAt,
    body: text.slice(0, 300) || undefined,
  });
  if (res.ok || res.status === 404) return;
  throw await failure(res, "Failed to undeploy account");
};

export const deleteMetaAccount = async (accountId: string) => {
  const res = await provisioning(`/users/current/accounts/${accountId}`, {
    method: "DELETE",
  });
  if (res.ok || res.status === 404) return;
  throw await failure(res, "Failed to delete account");
};

export const listDeployedMetaAccounts = async (): Promise<
  { id: string; state?: string; name?: string }[]
> => {
  const out: any[] = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const res = await provisioning(
      `/users/current/accounts?state=DEPLOYED&limit=1000&offset=${offset}`,
    );
    if (!res.ok) throw await failure(res, "Failed to list accounts");
    const body: any = await res.json();
    const rows: any[] = Array.isArray(body)
      ? body
      : Array.isArray(body?.items)
        ? body.items
        : [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out
    .map((a) => ({
      id: String(a.id ?? a._id ?? ""),
      state: a.state,
      name: a.name,
    }))
    .filter((a) => a.id && (!a.state || a.state === "DEPLOYED"));
};

type ClientReply = {
  ok: boolean;
  data: any;
  region?: string;
  status?: number;
  body?: string;
  error?: string;
};

const clientGet = async (
  accountId: string,
  path: string,
  region: string | undefined,
  timeoutMs = 30000,
): Promise<ClientReply> => {
  const list = region ? [region] : REGIONS;
  let last: Partial<ClientReply> = {};
  for (const r of list) {
    try {
      const res = await fetch(
        `https://mt-client-api-v1.${r}.agiliumtrade.ai/users/current/accounts/${accountId}${path}`,
        {
          headers: clientHeaders(),
          signal: AbortSignal.timeout(
            region ? timeoutMs : Math.min(timeoutMs, 8000),
          ),
        },
      );
      if (res.status === 200)
        return { ok: true, data: await res.json(), region: r, status: 200 };
      const text = await res.text().catch(() => "");
      last = { status: res.status, body: text.slice(0, 300), region: r };
    } catch (err: any) {
      const code = err?.cause?.code ? ` (${err.cause.code})` : "";
      last = { error: `${err?.message || "request failed"}${code}`, region: r };
    }
  }
  return { ok: false, data: null, ...last };
};

export const probeAccountInfo = async (accountId: string, region?: string) => {
  const started = Date.now();
  const res = await clientGet(accountId, "/account-information", region, 10000);
  return {
    ok: res.ok,
    region: res.region ?? region ?? null,
    status: res.status ?? null,
    body: res.body ?? null,
    error: res.error ?? null,
    ms: Date.now() - started,
  };
};

export const probeRegions = async (accountId: string) => {
  const out: Record<string, Awaited<ReturnType<typeof probeAccountInfo>>> = {};
  await Promise.all(
    REGIONS.map(async (r) => {
      out[r] = await probeAccountInfo(accountId, r);
    }),
  );
  return out;
};

export const probeRegion = async (
  accountId: string,
): Promise<string | null> => {
  const hits = await Promise.all(
    REGIONS.map(async (r) => {
      const res = await clientGet(accountId, "/account-information", r, 8000);
      return res.ok ? r : null;
    }),
  );
  return hits.find(Boolean) ?? null;
};

const fetchPaged = async (
  accountId: string,
  basePath: string,
  region?: string,
) => {
  const limit = 1000;
  const all: any[] = [];
  let offset = 0;
  let lastFirstId = "";
  for (let page = 0; page < 200; page++) {
    const res = await clientGet(
      accountId,
      `${basePath}?offset=${offset}&limit=${limit}`,
      region,
    );
    if (!res.ok) throw new HistoryNotReadyError();
    const rows: any[] = Array.isArray(res.data) ? res.data : [];
    if (!rows.length) break;
    const firstId = String(rows[0].id ?? rows[0].orderId ?? "");
    if (page > 0 && firstId && firstId === lastFirstId) break;
    lastFirstId = firstId;
    all.push(...rows);
    if (rows.length < limit) break;
    offset += limit;
  }
  return all;
};

export const getAccountInfo = async (accountId: string, region?: string) => {
  const res = await clientGet(accountId, "/account-information", region, 10000);
  return res.ok ? res.data : null;
};

export const getHistoryDeals = (
  accountId: string,
  start: string,
  end: string,
  region?: string,
) =>
  fetchPaged(
    accountId,
    `/history-deals/time/${encodeURIComponent(start)}/${encodeURIComponent(end)}`,
    region,
  );

export const getHistoryOrders = (
  accountId: string,
  start: string,
  end: string,
  region?: string,
) =>
  fetchPaged(
    accountId,
    `/history-orders/time/${encodeURIComponent(start)}/${encodeURIComponent(end)}`,
    region,
  );

export const getPositionDeals = async (
  accountId: string,
  positionId: string,
  region?: string,
) => {
  const res = await clientGet(
    accountId,
    `/history-deals/position/${positionId}`,
    region,
    15000,
  );
  return res.ok && Array.isArray(res.data) ? res.data : [];
};

export const getPositionOrders = async (
  accountId: string,
  positionId: string,
  region?: string,
) => {
  const res = await clientGet(
    accountId,
    `/history-orders/position/${positionId}`,
    region,
    15000,
  );
  return res.ok && Array.isArray(res.data) ? res.data : [];
};
