const BEFORE_SENDING =
  /UND_ERR_CONNECT_TIMEOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED/;
const TRIES = 3;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const resilientFetch: typeof fetch = async (input, init) => {
  let last: unknown;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    try {
      return await fetch(input, init);
    } catch (err: any) {
      last = err;
      const cause = `${err?.cause?.code || ""} ${err?.cause?.message || ""}`;
      if (
        !BEFORE_SENDING.test(cause) ||
        init?.signal?.aborted ||
        attempt === TRIES
      )
        throw err;
      await pause(300 * attempt);
    }
  }
  throw last;
};
