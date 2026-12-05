const NETWORK_PATTERN =
  /fetch failed|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR|aborted due to timeout|socket hang up/i;

export const isTransientError = (err: any) =>
  err?.name === "TimeoutError" ||
  err?.name === "AbortError" ||
  err?.code === 23 ||
  NETWORK_PATTERN.test(
    `${err?.message || ""} ${err?.cause?.code || ""} ${err?.cause?.message || ""}`,
  );
