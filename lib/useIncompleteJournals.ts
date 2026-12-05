"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { JOURNAL_CHANGED_EVENT } from "@/lib/journal";

export interface IncompleteJournalItem {
  group_id: string;
  lead_id: string;
  asset: string | null;
  trade_type: string | null;
  positions: number;
  total_volume: number | string | null;
  total_pnl: number | string | null;
  opened_at: string | null;
  closed_at: string | null;
  total_groups: number | string;
}

const LIST_LIMIT = 30;
const POLL_MS = 45000;

export function useIncompleteJournals(userId: string | null) {
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<IncompleteJournalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const requestId = ++requestRef.current;
    const { data, error } = await supabase.rpc("incomplete_journals", { p_limit: LIST_LIMIT });
    if (requestId !== requestRef.current) return;
    if (!error) {
      const rows = (data || []) as IncompleteJournalItem[];
      setItems(rows);
      setCount(rows.length > 0 ? Number(rows[0].total_groups) || rows.length : 0);
    }
    setLoading(false);
  }, [userId]);

  const removeLocal = useCallback((tradeId: string) => {
    setItems((prev) => {
      const next = prev.filter((t) => t.lead_id !== tradeId && t.group_id !== tradeId);
      if (next.length !== prev.length) setCount((c) => Math.max(0, c - 1));
      return next;
    });
  }, []);

  useEffect(() => {
    if (!userId) {
      setCount(0);
      setItems([]);
      return;
    }
    refresh();
    const onChange = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener(JOURNAL_CHANGED_EVENT, onChange);
    window.addEventListener("focus", onChange);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(refresh, POLL_MS);
    return () => {
      window.removeEventListener(JOURNAL_CHANGED_EVENT, onChange);
      window.removeEventListener("focus", onChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [userId, refresh]);

  return { count, items, loading, refresh, removeLocal };
}
