"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/session";
import { JOURNAL_CHANGED_EVENT } from "@/lib/journal";

const THROTTLE_MS = 5 * 60 * 1000;
const FOCUS_GAP_MS = 15 * 60 * 1000;
const POLL_MS = 20000;
const POLL_LIMIT_MS = 6 * 60 * 1000;

type Trigger = "login" | "dashboard" | "journal";

const readStore = (key: string) => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStore = (key: string, value: string) => {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
};

const routeTrigger = (path: string | null): Trigger | null => {
  if (!path) return null;
  if (path.startsWith("/dashboard")) return "dashboard";
  if (path.startsWith("/trades") || path.startsWith("/journal")) return "journal";
  return null;
};

export function BrokerAutoSync() {
  const { session } = useAuth();
  const userId: string | null = session?.user?.id ?? null;
  const pathname = usePathname();
  const pollRef = useRef<number | null>(null);
  const lastSyncedRef = useRef<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const startPolling = useCallback(
    (uid: string) => {
      stopPolling();
      const began = Date.now();
      pollRef.current = window.setInterval(async () => {
        if (Date.now() - began > POLL_LIMIT_MS) return stopPolling();
        try {
          const res = await fetch(`/api/brokers/sync-all?userId=${uid}`);
          const data = await res.json();
          if (data.lastSyncedAt && data.lastSyncedAt !== lastSyncedRef.current) {
            if (lastSyncedRef.current !== null) window.dispatchEvent(new CustomEvent(JOURNAL_CHANGED_EVENT));
            lastSyncedRef.current = data.lastSyncedAt;
          }
          if (!data.syncing) stopPolling();
        } catch {}
      }, POLL_MS);
    },
    [stopPolling],
  );

  const fire = useCallback(
    async (trigger: Trigger) => {
      if (!userId) return;
      writeStore("glint:autosync:last", String(Date.now()));
      try {
        const before = await fetch(`/api/brokers/sync-all?userId=${userId}`)
          .then((r) => r.json())
          .catch(() => null);
        if (before?.lastSyncedAt) lastSyncedRef.current = before.lastSyncedAt;

        const res = await fetch("/api/brokers/sync-all", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, trigger }),
        });
        const data = await res.json();
        if (data?.working) startPolling(userId);
      } catch {}
    },
    [userId, startPolling],
  );

  useEffect(() => {
    if (!userId) return;
    const marker = readStore("glint:autosync:user");
    if (marker !== userId) {
      writeStore("glint:autosync:user", userId);
      fire("login");
    }
  }, [userId, fire]);

  useEffect(() => {
    if (!userId) return;
    const trigger = routeTrigger(pathname);
    if (!trigger) return;
    const last = Number(readStore("glint:autosync:last")) || 0;
    if (Date.now() - last < THROTTLE_MS) return;
    fire(trigger);
  }, [pathname, userId, fire]);

  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const last = Number(readStore("glint:autosync:last")) || 0;
      if (Date.now() - last < FOCUS_GAP_MS) return;
      fire(routeTrigger(window.location.pathname) || "dashboard");
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, fire]);

  useEffect(() => stopPolling, [stopPolling]);

  return null;
}
