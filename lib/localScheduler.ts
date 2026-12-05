import { runCronTick } from "./syncScheduler";

const DEFAULT_MINUTES = 10;
const FIRST_TICK_MS = 20000;

export const shouldRunLocally = (env: Record<string, string | undefined>) =>
  env.NEXT_RUNTIME === "nodejs" && !env.VERCEL && env.SYNC_LOCAL_CRON !== "0";

export const localIntervalMinutes = (
  env: Record<string, string | undefined>,
) => {
  const wanted = Number(env.SYNC_LOCAL_CRON_MINUTES);
  return Number.isFinite(wanted) && wanted >= 1 ? wanted : DEFAULT_MINUTES;
};

const holder = globalThis as any;

export const startLocalScheduler = (
  env: Record<string, string | undefined> = process.env,
) => {
  if (holder.__glintLocalScheduler) return holder.__glintLocalScheduler;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    const startedAt = Date.now();
    try {
      const summary = await runCronTick();
      console.log(
        JSON.stringify({
          tag: "scheduler",
          event: "tick",
          ms: Date.now() - startedAt,
          summary,
          at: new Date().toISOString(),
        }),
      );
    } catch (err: any) {
      console.error("Local scheduler tick failed:", err?.message || err);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_TICK_MS);
  const timer = setInterval(tick, localIntervalMinutes(env) * 60000);
  first.unref?.();
  timer.unref?.();

  holder.__glintLocalScheduler = { first, timer, tick };
  console.log(
    JSON.stringify({
      tag: "scheduler",
      event: "started",
      everyMinutes: localIntervalMinutes(env),
      firstTickSeconds: FIRST_TICK_MS / 1000,
      at: new Date().toISOString(),
    }),
  );
  return holder.__glintLocalScheduler;
};

export const stopLocalScheduler = () => {
  const current = holder.__glintLocalScheduler;
  if (!current) return;
  clearTimeout(current.first);
  clearInterval(current.timer);
  delete holder.__glintLocalScheduler;
};
