"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";
import { localTz } from "@/lib/tradeCalculations";

const COOLDOWN_MS = 30 * 60 * 1000;

export function useRiskMonitor(userId: string | null) {
  const shown = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!userId) return;

    const check = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;

        const res = await fetch("/api/risk/check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ timezone: localTz() }),
        });
        if (!res.ok) return;

        const json = await res.json();
        for (const a of json.alerts ?? []) {
          const id = `${a.key}:${a.periodKey}`;
          if (Date.now() - (shown.current[id] ?? 0) < COOLDOWN_MS) continue;
          shown.current[id] = Date.now();
          if (a.level === "breach") {
            toast.error(a.title, {
              description: a.description,
              duration: 10000,
            });
          } else {
            toast.warning(a.title, {
              description: a.description,
              duration: 8000,
            });
          }
        }
      } catch {}
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    check();
    const interval = setInterval(check, 3 * 60 * 1000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("glint:trades-changed", check);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("glint:trades-changed", check);
    };
  }, [userId]);
}
