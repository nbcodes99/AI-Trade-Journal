export class DbWriteError extends Error {
  code = "DB_WRITE";
  schema: boolean;
  constructor(message: string, schema = false) {
    super(message);
    this.schema = schema;
    Object.setPrototypeOf(this, DbWriteError.prototype);
  }
}

const NETWORK_PATTERN =
  /fetch failed|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR|timeout|network/i;

export const isDbDown = (error: any) =>
  Boolean(error) &&
  NETWORK_PATTERN.test(
    `${error?.message || ""} ${error?.details || ""} ${error?.cause?.code || ""}`,
  );

const SCHEMA_PATTERN =
  /Could not find the '.+' column|schema cache|column .+ does not exist|relation .+ does not exist/i;

export const isSchemaError = (error: any) =>
  Boolean(error) && SCHEMA_PATTERN.test(String(error?.message || ""));

export const schemaMessage = (error: any) => {
  const text = String(error?.message || "");
  const file = /reconnect_available_at/.test(text)
    ? "sql/008_reconnect_cooldown.sql"
    : "the newest files in the sql folder";
  return `The Glint database is missing an update. Run ${file} in the Supabase SQL editor, then try again.`;
};

export const dbDownMessage = (action: string) =>
  `Glint could not reach the database. Check your connection and press ${action} again.`;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const writeWithRetry = async (
  run: () => PromiseLike<{ error: { message?: string } | null }>,
  tries = 3,
) => {
  let last = "The database did not answer";
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const { error } = await run();
      if (!error) return;
      if (isSchemaError(error))
        throw new DbWriteError(schemaMessage(error), true);
      last = error.message || last;
    } catch (err: any) {
      if (err instanceof DbWriteError) throw err;
      last = err?.message || last;
    }
    if (attempt < tries) await pause(500 * attempt);
  }
  throw new DbWriteError(last);
};
