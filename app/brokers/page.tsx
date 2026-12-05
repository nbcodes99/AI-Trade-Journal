"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Link2,
  Link2Off,
  Trash2,
  RefreshCw,
  Sparkles,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  Zap,
  Loader2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Activity,
  Clock,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { cooldownLeftMs, formatWait } from "@/lib/syncPolicy";

interface BrokerConfig {
  id: string;
  name: string;
  abbreviation: string;
  color: string;
  bgColor: string;
  description: string;
  platforms: ("mt4" | "mt5")[];
  popularServers: string[];
  serverHint?: string;
  website: string;
  comingSoon?: boolean;
  comingSoonNote?: string;
  generic?: boolean;
}

interface BrokerConnection {
  id: string;
  broker: string;
  broker_display_name: string;
  account_login: string;
  server_name: string;
  platform: string;
  sync_status: string;
  sync_error: string | null;
  last_synced_at: string | null;
  trades_synced: number;
  is_active: boolean;
  created_at: string;
  deploy_state?: string | null;
  window_ends_at?: string | null;
  last_window_ended_at?: string | null;
  reconnect_available_at?: string | null;
}

const BROKERS: BrokerConfig[] = [
  {
    id: "prop",
    name: "Prop Firm / Other",
    abbreviation: "PF",
    color: "#14B8A6",
    bgColor: "rgba(20,184,166,0.12)",
    description:
      "FTMO, FundedNext, The5ers, E8 or any other MT4 or MT5 account.",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    serverHint:
      "Copy the server name from your prop firm's credentials email or dashboard, exactly as written.",
    website: "",
    generic: true,
  },
  {
    id: "exness",
    name: "Exness",
    abbreviation: "EX",
    color: "#FF6B35",
    bgColor: "rgba(255,107,53,0.12)",
    description:
      "One of the world's largest retail forex brokers with ultra-low spreads.",
    platforms: ["mt4", "mt5"],
    popularServers: [
      "Exness-Real8",
      "Exness-Real",
      "ExnessGroup-Real8",
      "Exness-MT5Real8",
    ],
    website: "https://www.exness.com",
  },
  {
    id: "icmarkets",
    name: "IC Markets",
    abbreviation: "IC",
    color: "#00AEEF",
    bgColor: "rgba(0,174,239,0.12)",
    description: "Leading ECN/STP broker with raw spreads from 0.0 pips.",
    platforms: ["mt4", "mt5"],
    popularServers: [
      "ICMarketsSC-MT5-1",
      "ICMarketsEU-MT5",
      "ICMarkets-Demo02",
    ],
    website: "https://www.icmarkets.com",
  },
  {
    id: "pepperstone",
    name: "Pepperstone",
    abbreviation: "PP",
    color: "#00B386",
    bgColor: "rgba(0,179,134,0.12)",
    description:
      "Award-winning global CFD and forex broker with fast execution.",
    platforms: ["mt4", "mt5"],
    popularServers: [
      "Pepperstone-Live01",
      "Pepperstone-Demo01",
      "Pepperstone-EdgeLive01",
    ],
    website: "https://www.pepperstone.com",
  },
  {
    id: "xm",
    name: "XM",
    abbreviation: "XM",
    color: "#E31E25",
    bgColor: "rgba(227,30,37,0.12)",
    description:
      "Global multi-asset broker regulated in multiple jurisdictions.",
    platforms: ["mt4", "mt5"],
    popularServers: ["XMGlobal-Real", "XMGlobal-Demo", "XMGlobal-Real 3"],
    website: "https://www.xm.com",
  },
  {
    id: "hfm",
    name: "HFM",
    abbreviation: "HF",
    color: "#E4002B",
    bgColor: "rgba(228,0,43,0.12)",
    description:
      "HF Markets, widely used across Africa with local payment options.",
    platforms: ["mt4", "mt5"],
    popularServers: [
      "HFMarketsGlobal-Live",
      "HFMarketsSV-Live",
      "HFMarketsGlobal-Demo",
    ],
    website: "https://www.hfm.com",
  },
  {
    id: "fxpro",
    name: "FXPro",
    abbreviation: "FX",
    color: "#2563EB",
    bgColor: "rgba(37,99,235,0.12)",
    description:
      "Established global broker offering MT4 and MT5 with deep liquidity.",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    serverHint:
      "Find your exact server name in your FXPro portal under your MT account details.",
    website: "https://www.fxpro.com",
  },
  {
    id: "oanda",
    name: "OANDA",
    abbreviation: "OA",
    color: "#0EA5A4",
    bgColor: "rgba(14,165,164,0.12)",
    description: "Long-running forex and CFD broker with transparent pricing.",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    serverHint:
      "Open the OANDA Hub, choose your MT sub-account and copy the server from Account Details.",
    website: "https://www.oanda.com",
  },
  {
    id: "justmarkets",
    name: "JustMarkets",
    abbreviation: "JM",
    color: "#8B5CF6",
    bgColor: "rgba(139,92,246,0.12)",
    description: "Fast-growing broker popular with traders in Africa and Asia.",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    serverHint:
      "Copy the server name from your JustMarkets account details or the MT login email.",
    website: "https://justmarkets.com",
  },
  {
    id: "ninjatrader",
    name: "NinjaTrader",
    abbreviation: "NT",
    color: "#F97316",
    bgColor: "rgba(249,115,22,0.12)",
    description: "Futures-focused brokerage and trading platform.",
    platforms: [],
    popularServers: [],
    website: "https://ninjatrader.com",
    comingSoon: true,
    comingSoonNote: "Not a MetaTrader broker. Needs its own integration.",
  },
  {
    id: "interactivebrokers",
    name: "Interactive Brokers",
    abbreviation: "IB",
    color: "#DC2626",
    bgColor: "rgba(220,38,38,0.12)",
    description:
      "Global multi-asset broker covering stocks, options, futures and forex.",
    platforms: [],
    popularServers: [],
    website: "https://www.interactivebrokers.com",
    comingSoon: true,
    comingSoonNote: "Not a MetaTrader broker. Needs its own integration.",
  },
];

const LEGACY_BROKERS: BrokerConfig[] = [
  {
    id: "fxtm",
    name: "FXTM",
    abbreviation: "FT",
    color: "#00A3E0",
    bgColor: "rgba(0,163,224,0.12)",
    description: "",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    website: "https://www.forextime.com",
  },
  {
    id: "fpmarkets",
    name: "FP Markets",
    abbreviation: "FP",
    color: "#1A56DB",
    bgColor: "rgba(26,86,219,0.12)",
    description: "",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    website: "https://www.fpmarkets.com",
  },
  {
    id: "assetsmarkets",
    name: "AssetsMarkets",
    abbreviation: "AM",
    color: "#7C3AED",
    bgColor: "rgba(124,58,237,0.12)",
    description: "",
    platforms: ["mt4", "mt5"],
    popularServers: [],
    website: "https://www.assetsmarkets.com",
  },
];

const visibleConnections = (rows: BrokerConnection[]) => {
  const activeKeys = new Set(
    rows
      .filter((r) => r.is_active)
      .map((r) => `${r.broker}:${r.account_login}`),
  );
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (r.is_active) return true;
    const key = `${r.broker}:${r.account_login}`;
    if (activeKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const findBroker = (id: string) =>
  BROKERS.find((b) => b.id === id) || LEGACY_BROKERS.find((b) => b.id === id);

const initialsOf = (name: string) => {
  const letters = name.replace(/[^A-Za-z0-9 ]/g, "").trim();
  const words = letters.split(/\s+/).filter(Boolean);
  const out =
    words.length > 1 ? words[0][0] + words[1][0] : letters.slice(0, 2);
  return (out || "PF").toUpperCase();
};

const STATUS_CONFIG = {
  deploying: {
    label: "Connecting...",
    color: "text-amber-500",
    bg: "bg-amber-500/15 border-amber-500/30",
    dot: "bg-amber-500",
    pulse: true,
  },
  syncing: {
    label: "Syncing",
    color: "text-blue-400",
    bg: "bg-blue-500/15 border-blue-500/30",
    dot: "bg-blue-400",
    pulse: true,
  },
  success: {
    label: "Connected",
    color: "text-primary",
    bg: "bg-primary/15 border-primary/30",
    dot: "bg-primary",
    pulse: false,
  },
  error: {
    label: "Error",
    color: "text-destructive",
    bg: "bg-destructive/15 border-destructive/30",
    dot: "bg-destructive",
    pulse: false,
  },
  disconnected: {
    label: "Disconnected",
    color: "text-muted-foreground",
    bg: "bg-muted/30 border-border",
    dot: "bg-muted-foreground",
    pulse: false,
  },
  pending: {
    label: "Pending",
    color: "text-amber-500",
    bg: "bg-amber-500/15 border-amber-500/30",
    dot: "bg-amber-500",
    pulse: false,
  },
};

function BrokerAvatar({
  broker,
  size = "md",
}: {
  broker: BrokerConfig;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={`flex items-center justify-center rounded-2xl font-extrabold shrink-0 ${
        size === "sm" ? "h-10 w-10 text-xs" : "h-12 w-12 text-sm"
      }`}
      style={{
        backgroundColor: broker.bgColor,
        color: broker.color,
        border: `1px solid ${broker.color}30`,
      }}
    >
      {broker.abbreviation}
    </div>
  );
}

function ConnectModal({
  broker,
  onClose,
  onSuccess,
}: {
  broker: BrokerConfig;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { session } = useAuth();
  const userId = session?.user?.id;

  const [firm, setFirm] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState("");
  const [platform, setPlatform] = useState<"mt4" | "mt5">(
    broker.platforms[broker.platforms.length - 1] || "mt5",
  );
  const [showPass, setShowPass] = useState(false);
  const [showServers, setShowServers] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleConnect = async () => {
    if (!login || !password || !server || (broker.generic && !firm.trim())) {
      toast.error("Please fill in all fields.");
      return;
    }
    const displayName = broker.generic ? firm.trim() : broker.name;

    setLoading(true);
    try {
      const res = await fetch("/api/brokers/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          broker: broker.id,
          brokerDisplayName: displayName,
          accountLogin: login,
          accountPassword: password,
          serverName: server,
          platform,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to connect broker.");
        setLoading(false);
        return;
      }

      toast.success(`${displayName} is connecting. This takes 1–3 minutes.`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Connection failed.");
    }
    setLoading(false);
  };

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3 text-left">
          <BrokerAvatar broker={broker} />
          <div className="min-w-0">
            <p className="text-base font-bold">
              {broker.generic
                ? "Connect a prop firm account"
                : `Connect ${broker.name}`}
            </p>
            <p className="text-xs text-muted-foreground font-normal">
              Your credentials are encrypted and stored securely
            </p>
          </div>
        </DialogTitle>
      </DialogHeader>

      <div className="space-y-4 mt-2">
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-xs text-amber-600 leading-relaxed">
            {broker.generic
              ? "Use your investor (read-only) password if your firm gives you one. Glint only reads your history, it never trades. Only MetaTrader 4 and 5 accounts work. cTrader, DXtrade, Match-Trader and TradeLocker are not supported yet."
              : "Use read-only API credentials where possible. Never share your main trading password. We recommend creating a separate MetaTrader account password for Glint."}
          </p>
        </div>

        {broker.generic && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Prop Firm Name
            </label>
            <Input
              value={firm}
              onChange={(e) => setFirm(e.target.value)}
              placeholder="e.g. FTMO"
              maxLength={40}
              className="h-11"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {broker.platforms.map((p) => (
            <button
              key={p}
              onClick={() => setPlatform(p)}
              className={`py-2 rounded-xl text-sm font-bold border transition-all ${
                platform === p
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40"
              }`}
            >
              {p.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            MT Account Number
          </label>
          <Input
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="e.g. 40123456"
            inputMode="numeric"
            className="h-11 font-mono"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            {broker.generic ? "Investor Password" : "MT Account Password"}
          </label>
          <div className="relative">
            <Input
              type={showPass ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                broker.generic
                  ? "Investor or account password"
                  : "Your MetaTrader password"
              }
              className="h-11 pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showPass ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            Server Name
          </label>
          <Input
            value={server}
            onChange={(e) => setServer(e.target.value)}
            placeholder={
              broker.popularServers[0]
                ? `e.g. ${broker.popularServers[0]}`
                : "Exact server name from your broker"
            }
            className="h-11 font-mono"
          />
          {broker.serverHint && (
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {broker.serverHint}
            </p>
          )}
          {broker.popularServers.length > 0 && (
            <>
              <button
                onClick={() => setShowServers((v) => !v)}
                className="flex items-center gap-1 text-[11px] text-primary hover:underline"
              >
                {showServers ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
                {showServers ? "Hide" : "Show"} popular {broker.name} servers
              </button>
              {showServers && (
                <div className="space-y-1 mt-1">
                  {broker.popularServers.map((s) => (
                    <button
                      key={s}
                      onClick={() => setServer(s)}
                      className={`w-full text-left rounded-lg px-3 py-2 text-xs font-mono transition-all break-all ${
                        server === s
                          ? "bg-primary/10 text-primary border border-primary/20"
                          : "bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted/60"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex gap-3 pt-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="flex-1 gap-2"
            onClick={handleConnect}
            disabled={
              loading ||
              !login ||
              !password ||
              !server ||
              (!!broker.generic && !firm.trim())
            }
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                Connecting...
              </span>
            ) : (
              <>
                <Link2 className="h-4 w-4" /> Connect
              </>
            )}
          </Button>
        </div>

        <div className="flex items-center gap-2 text-[10px] text-muted-foreground justify-center text-center">
          <Lock className="h-3 w-3 shrink-0" />
          Credentials encrypted with AES-256 · Read-only access · Disconnect
          anytime
        </div>
      </div>
    </DialogContent>
  );
}

function ConnectionCard({
  broker,
  connection,
  onSync,
  onDisconnect,
  onReconnect,
  onRemove,
  syncing,
  busyAction,
  now,
}: {
  broker: BrokerConfig;
  connection: BrokerConnection;
  onSync: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  onRemove: () => void;
  syncing: boolean;
  busyAction: "disconnect" | "reconnect" | "remove" | null;
  now: number;
}) {
  const disconnected = !connection.is_active;
  const waitMs = disconnected
    ? cooldownLeftMs(connection.reconnect_available_at, now)
    : 0;
  const cooling = waitMs > 0;
  const windowEnd = Date.parse(connection.window_ends_at || "");
  const windowOpen =
    !disconnected && Number.isFinite(windowEnd) && windowEnd > now;
  const statusKey = (
    disconnected ? "disconnected" : connection.sync_status || "pending"
  ) as keyof typeof STATUS_CONFIG;
  const status = STATUS_CONFIG[statusKey] || STATUS_CONFIG.pending;
  const busyNow = busyAction !== null;
  const name = connection.broker_display_name || broker.name;
  const avatar = broker.generic
    ? { ...broker, abbreviation: initialsOf(name) }
    : broker;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.2 } }}
      className="rounded-2xl border border-border bg-card overflow-hidden"
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 border-b border-border/50">
        <div className="flex items-center gap-3 min-w-0">
          <BrokerAvatar broker={avatar} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-bold text-foreground">{name}</p>
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${status.bg} ${status.color}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${status.dot} ${status.pulse ? "animate-pulse" : ""}`}
                />
                {status.label}
              </div>
            </div>
            <p className="text-xs text-muted-foreground font-mono mt-0.5 break-all">
              #{connection.account_login} · {connection.platform?.toUpperCase()}{" "}
              · {connection.server_name}
            </p>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {disconnected ? (
            <motion.div
              key="disconnected"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-2 gap-2 sm:flex sm:items-center shrink-0"
            >
              <Button
                size="sm"
                className="gap-1.5 h-9 sm:h-8"
                onClick={onReconnect}
                disabled={busyNow || cooling}
              >
                {busyAction === "reconnect" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : cooling ? (
                  <Clock className="h-3 w-3" />
                ) : (
                  <Link2 className="h-3 w-3" />
                )}
                {busyAction === "reconnect"
                  ? "Reconnecting..."
                  : cooling
                    ? `Reconnect in ${formatWait(waitMs)}`
                    : "Reconnect"}
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyNow}
                    className="gap-1.5 h-9 sm:h-8 border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  >
                    {busyAction === "remove" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                    Remove
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This deletes the saved account and its encrypted password
                      from Glint. Trades already synced stay in your journal,
                      and they will not sync twice if you add this account again
                      later.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={onRemove}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Remove account
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </motion.div>
          ) : (
            <motion.div
              key="connected"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-2 gap-2 sm:flex sm:items-center shrink-0"
            >
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 h-9 sm:h-8"
                onClick={onSync}
                disabled={
                  syncing || busyNow || connection.sync_status === "deploying"
                }
              >
                <RefreshCw
                  className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
                />
                Sync
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyNow}
                    className="gap-1.5 h-9 sm:h-8 border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  >
                    {busyAction === "disconnect" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Link2Off className="h-3 w-3" />
                    )}
                    Disconnect
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Disconnect {name}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This stops syncing now. Your already-synced trades remain
                      in Glint. Each account gets one window every 24 hours, so
                      you can reconnect 24 hours after this window started.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={onDisconnect}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Disconnect
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="grid grid-cols-3 divide-x divide-border/50">
        <div className="p-3 text-center min-w-0">
          <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1 truncate">
            Synced
          </p>
          <p className="text-lg font-extrabold text-primary">
            {connection.trades_synced || 0}
          </p>
        </div>
        <div className="p-3 text-center min-w-0">
          <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1 truncate">
            Last Sync
          </p>
          <p className="text-xs font-semibold text-foreground leading-snug">
            {connection.last_synced_at
              ? formatDistanceToNow(new Date(connection.last_synced_at), {
                  addSuffix: true,
                })
              : "Never"}
          </p>
        </div>
        <div className="p-3 text-center min-w-0">
          <p className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1 truncate">
            Auto-Sync
          </p>
          <div className="flex items-center justify-center gap-1">
            <Zap
              className={`h-3 w-3 shrink-0 ${disconnected ? "text-muted-foreground" : "text-primary"}`}
            />
            <p
              className={`text-xs font-semibold ${disconnected ? "text-muted-foreground" : "text-primary"}`}
            >
              {disconnected ? "Off" : "30m"}
            </p>
          </div>
        </div>
      </div>

      {disconnected && connection.sync_error && (
        <div className="flex items-start gap-2 px-4 py-2.5 bg-destructive/5 border-t border-destructive/20">
          <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
          <p className="text-xs text-destructive break-words min-w-0">
            {connection.sync_error}
          </p>
        </div>
      )}

      {disconnected && (
        <div className="flex items-start gap-2 px-4 py-2.5 bg-muted/20 border-t border-border/50">
          {cooling ? (
            <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
          ) : (
            <Link2Off className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
          )}
          <p className="text-xs text-muted-foreground break-words min-w-0">
            {cooling
              ? `Syncing stopped because the window ended. Each account gets one window every 24 hours, so you can reconnect in ${formatWait(waitMs)}. Your synced trades stay in Glint.`
              : "Syncing is off. Press Reconnect to start a new window. Your synced trades stay in Glint."}
          </p>
        </div>
      )}

      {windowOpen && connection.sync_status !== "deploying" && (
        <div className="flex items-start gap-2 px-4 py-2.5 bg-muted/20 border-t border-border/50">
          <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground break-words min-w-0">
            Syncing every 30 minutes. This window ends{" "}
            {formatDistanceToNow(new Date(windowEnd), { addSuffix: true })},
            then the account disconnects and can be reconnected after 24 hours.
          </p>
        </div>
      )}

      {!disconnected &&
        connection.sync_status === "error" &&
        connection.sync_error && (
          <div className="flex items-start gap-2 px-4 py-2.5 bg-destructive/5 border-t border-destructive/20">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-destructive break-words min-w-0">
              {connection.sync_error}
            </p>
          </div>
        )}

      {!disconnected && connection.sync_status === "deploying" && (
        <div className="flex items-start gap-2 px-4 py-2.5 bg-amber-500/5 border-t border-amber-500/20">
          <Loader2 className="h-3.5 w-3.5 text-amber-500 animate-spin shrink-0 mt-0.5" />
          <p className="text-xs text-amber-600">
            Connecting to MetaTrader... this takes 1–3 minutes. Page will
            auto-update.
          </p>
        </div>
      )}
    </motion.div>
  );
}

function BrokerCard({
  broker,
  onConnect,
  index,
}: {
  broker: BrokerConfig;
  onConnect: () => void;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.3) }}
      whileHover={{ y: -2 }}
      className={`flex h-full flex-col rounded-2xl border border-border bg-card p-3.5 sm:p-4 transition-colors duration-200 hover:border-primary/30 ${
        broker.comingSoon ? "opacity-90" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <BrokerAvatar broker={broker} size="sm" />
        {broker.website ? (
          <a
            href={broker.website}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${broker.name} website`}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          broker.generic && (
            <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">
              ANY MT4/MT5
            </span>
          )
        )}
      </div>

      <div className="mt-3 min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-foreground">
          {broker.name}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {broker.comingSoon ? (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-500">
              COMING SOON
            </span>
          ) : (
            broker.platforms.map((p) => (
              <span
                key={p}
                className="rounded-full border border-border bg-muted/30 px-1.5 py-0.5 text-[9px] font-bold text-muted-foreground"
              >
                {p.toUpperCase()}
              </span>
            ))
          )}
        </div>
        <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground sm:text-xs">
          {broker.comingSoon ? broker.comingSoonNote : broker.description}
        </p>
      </div>

      <Button
        size="sm"
        className="mt-3 h-9 w-full gap-1.5 text-xs font-semibold"
        onClick={onConnect}
        disabled={broker.comingSoon}
        variant={broker.comingSoon ? "outline" : "default"}
      >
        {broker.comingSoon ? (
          "Coming soon"
        ) : (
          <>
            <Link2 className="h-3.5 w-3.5" /> Connect
          </>
        )}
      </Button>
    </motion.div>
  );
}

const LockedState = () => (
  <div className="min-h-screen bg-background flex flex-col">
    <div className="border-b border-border bg-background/80 backdrop-blur-sm px-4 sm:px-6 py-4">
      <div className="max-w-4xl mx-auto text-center">
        <h1 className="text-xl font-bold">Broker Integration</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Auto-sync trades from your broker
        </p>
      </div>
    </div>
    <div className="flex-1 flex items-center justify-center px-4 py-16">
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-background/95 border border-border rounded-3xl p-6 sm:p-8 shadow-2xl text-center max-w-sm w-full"
      >
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 border border-primary/20 mx-auto mb-4">
          <Lock className="h-8 w-8 text-primary" />
        </div>
        <h2 className="text-xl font-extrabold mb-2">Pro Feature</h2>
        <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
          Connect your MT4/MT5 broker account and have every closed trade
          automatically synced to Glint.
        </p>
        <Link href="/checkout">
          <Button className="w-full gap-2 font-bold h-11">
            <Sparkles className="h-4 w-4" /> Upgrade to Pro
          </Button>
        </Link>
        <p className="text-xs text-muted-foreground mt-3">
          14-day money back · Cancel anytime
        </p>
      </motion.div>
    </div>
  </div>
);

export default function BrokersPage() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;

  const [isPro, setIsPro] = useState(false);
  const [checkingPro, setCheckingPro] = useState(true);
  const [connections, setConnections] = useState<BrokerConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectingBroker, setConnectingBroker] = useState<BrokerConfig | null>(
    null,
  );
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<{
    id: string;
    action: "disconnect" | "reconnect" | "remove";
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const expiryTries = useRef<Record<string, number>>({});
  const localChanges = useRef(0);

  const loadConnections = async () => {
    if (!userId) return;
    const ticket = localChanges.current;
    const { data, error } = await supabase
      .from("broker_connections")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    setLoading(false);
    if (error || !data || ticket !== localChanges.current) return false;
    setConnections(visibleConnections(data));
    return true;
  };

  useEffect(() => {
    if (!userId) return;
    const check = async () => {
      setCheckingPro(true);
      const { data } = await supabase
        .from("profiles")
        .select("plan")
        .eq("id", userId)
        .single();
      setIsPro(data?.plan === "pro");
      setCheckingPro(false);
    };
    check();
  }, [userId]);

  useEffect(() => {
    if (!userId || !isPro) return;
    loadConnections();
  }, [userId, isPro]);

  const pendingKey = connections
    .filter((c) => ["deploying", "syncing", "pending"].includes(c.sync_status))
    .map((c) => c.id)
    .join(",");

  useEffect(() => {
    if (!pendingKey || !userId) return;
    const ids = pendingKey.split(",");
    const tick = async () => {
      await Promise.all(
        ids.map((id) =>
          fetch(`/api/brokers/${id}/status?userId=${userId}`).catch(() => null),
        ),
      );
      await loadConnections();
    };
    tick();
    const interval = setInterval(tick, 15000);
    return () => clearInterval(interval);
  }, [pendingKey, userId]);

  useEffect(() => {
    if (!connections.length) return;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [connections.length]);

  const expiredKey = connections
    .filter((c) => {
      if (!c.is_active) return false;
      if ((c.deploy_state || "undeployed") === "undeployed")
        return Boolean(c.last_window_ended_at);
      const end = Date.parse(c.window_ends_at || "");
      return !Number.isFinite(end) || end <= now;
    })
    .map((c) => c.id)
    .join(",");

  useEffect(() => {
    const current = expiredKey ? expiredKey.split(",") : [];
    Object.keys(expiryTries.current).forEach((id) => {
      if (!current.includes(id)) delete expiryTries.current[id];
    });
    if (!current.length || !userId) return;
    const ids = current.filter((id) => (expiryTries.current[id] || 0) < 3);
    if (!ids.length) return;
    ids.forEach((id) => {
      expiryTries.current[id] = (expiryTries.current[id] || 0) + 1;
    });
    (async () => {
      const replies = await Promise.all(
        ids.map((id) =>
          fetch(`/api/brokers/${id}/status?userId=${userId}`).catch(() => null),
        ),
      );
      ids.forEach((id, i) => {
        if (!replies[i] || replies[i]!.status >= 500)
          expiryTries.current[id] = Math.max(
            0,
            (expiryTries.current[id] || 1) - 1,
          );
      });
      await loadConnections();
    })();
  }, [expiredKey, userId, now]);

  const handleSync = async (connectionId: string) => {
    setSyncingId(connectionId);
    try {
      const res = await fetch(`/api/brokers/${connectionId}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (data.success && data.ended) {
        toast.info(
          "This window has ended, so the account is now disconnected. You can reconnect after the 24 hour wait.",
        );
        await loadConnections();
      } else if (data.success && data.undeployed) {
        toast.info(
          `Synced ${data.synced} new trade${data.synced !== 1 ? "s" : ""}. The window has ended, so the account is now disconnected.`,
        );
        await loadConnections();
      } else if (data.success && data.idle) {
        toast.info("Nothing to sync. This account is not running right now.");
        await loadConnections();
      } else if (data.success && data.started) {
        toast.info(
          "Connecting to your broker. New trades will appear in a minute or two.",
        );
        await loadConnections();
      } else if (data.success && data.fresh) {
        toast.success("Already up to date.");
      } else if (data.success && data.pending) {
        toast.info("Sync is already running.");
        await loadConnections();
      } else if (data.success) {
        toast.success(
          `Synced ${data.synced} new trade${data.synced !== 1 ? "s" : ""}.`,
        );
        await loadConnections();
      } else {
        toast.error(data.error || "Sync failed.");
      }
    } catch {
      toast.error("Sync failed.");
    }
    setSyncingId(null);
  };

  const handleDisconnect = async (connectionId: string) => {
    setBusy({ id: connectionId, action: "disconnect" });
    try {
      const res = await fetch(`/api/brokers/${connectionId}/disconnect`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Broker disconnected.");
        localChanges.current += 1;
        setConnections((prev) =>
          prev.map((c) =>
            c.id === connectionId
              ? {
                  ...c,
                  is_active: false,
                  sync_status: "disconnected",
                  deploy_state: "undeployed",
                  window_ends_at: null,
                  reconnect_available_at: data.reconnectAvailableAt ?? null,
                }
              : c,
          ),
        );
        await loadConnections();
      } else {
        toast.error(data.error || "Disconnect failed.");
      }
    } catch {
      toast.error("Disconnect failed.");
    }
    setBusy(null);
  };

  const handleReconnect = async (connectionId: string) => {
    setBusy({ id: connectionId, action: "reconnect" });
    try {
      const res = await fetch(`/api/brokers/${connectionId}/reconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        toast.success("Reconnecting. This takes 1–3 minutes.");
        await loadConnections();
      } else {
        toast.error(data.error || "Reconnect failed.");
        await loadConnections();
      }
    } catch {
      toast.error(
        "Can't reach the server. Check your connection and try again.",
      );
    }
    setBusy(null);
  };

  const handleRemove = async (connectionId: string) => {
    setBusy({ id: connectionId, action: "remove" });
    try {
      const res = await fetch(`/api/brokers/${connectionId}/remove`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        localChanges.current += 1;
        setConnections((prev) => prev.filter((c) => c.id !== connectionId));
        toast.success("Account removed. Your synced trades stay in Glint.");
        await loadConnections();
      } else {
        toast.error(data.error || "Remove failed.");
      }
    } catch {
      toast.error("Remove failed.");
    }
    setBusy(null);
  };

  const listedIds = new Set(connections.map((c) => c.broker));
  const connectedIds = new Set(
    connections.filter((c) => c.is_active).map((c) => c.broker),
  );
  const activeConnections = connections.filter((c) => c.is_active);
  const available = BROKERS.filter((b) => b.generic || !listedIds.has(b.id));
  const addable = [
    ...available.filter((b) => !b.comingSoon),
    ...available.filter((b) => b.comingSoon),
  ];
  const namedBrokers = BROKERS.filter((b) => !b.generic);
  const connectableCount = namedBrokers.filter((b) => !b.comingSoon).length;
  const allConnected = namedBrokers
    .filter((b) => !b.comingSoon)
    .every((b) => connectedIds.has(b.id));

  const connectedCount = activeConnections.filter(
    (c) => c.sync_status === "success",
  ).length;
  const totalSynced = connections.reduce(
    (a, c) => a + (c.trades_synced || 0),
    0,
  );

  if (checkingPro) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isPro) return <LockedState />;

  return (
    <section className="min-h-screen bg-background">
      <div className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-10 px-4 sm:px-6 py-3 sm:py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15">
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-foreground leading-tight">
                Broker Integration
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {connections.length > 0
                  ? `${connectedCount} connected · ${totalSynced} trades synced`
                  : "Connect your broker to auto-sync trades"}
              </p>
            </div>
          </div>
          {activeConnections.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2 shrink-0 h-9"
              onClick={() => activeConnections.forEach((c) => handleSync(c.id))}
              disabled={!!syncingId}
              aria-label="Sync all"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingId ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Sync All</span>
            </Button>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/20 shrink-0">
                <Zap className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground">
                  Automatic Trade Sync
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Connect your MT4/MT5 broker or prop firm account and every
                  closed trade syncs to Glint automatically.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:gap-3 sm:shrink-0">
              {[
                {
                  label: "Brokers",
                  value: String(BROKERS.filter((b) => !b.generic).length),
                },
                { label: "Sync Freq", value: "30m" },
                { label: "History", value: "All" },
              ].map((s) => (
                <div
                  key={s.label}
                  className="text-center rounded-xl bg-primary/10 px-2 sm:px-3 py-2"
                >
                  <p className="text-base font-extrabold text-primary">
                    {s.value}
                  </p>
                  <p className="text-[9px] font-bold uppercase tracking-widest text-primary/70">
                    {s.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </motion.div>

        {connections.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Your Accounts
            </p>
            <AnimatePresence initial={false}>
              {connections.map((conn) => {
                const broker = findBroker(conn.broker);
                if (!broker) return null;
                return (
                  <ConnectionCard
                    key={conn.id}
                    broker={broker}
                    connection={conn}
                    onSync={() => handleSync(conn.id)}
                    onDisconnect={() => handleDisconnect(conn.id)}
                    onReconnect={() => handleReconnect(conn.id)}
                    onRemove={() => handleRemove(conn.id)}
                    syncing={syncingId === conn.id}
                    busyAction={busy?.id === conn.id ? busy.action : null}
                    now={now}
                  />
                );
              })}
            </AnimatePresence>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              {connections.length > 0
                ? "Add Another Broker"
                : "Supported Brokers"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {addable.length} available
            </p>
          </div>

          {loading ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-44 rounded-2xl bg-muted/30 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {addable.length > 0 && (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {addable.map((broker, i) => (
                    <BrokerCard
                      key={broker.id}
                      broker={broker}
                      index={i}
                      onConnect={() => setConnectingBroker(broker)}
                    />
                  ))}
                </div>
              )}
              {allConnected && activeConnections.length > 0 && (
                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6 text-center">
                  <CheckCircle2 className="h-8 w-8 text-primary mx-auto mb-2" />
                  <p className="text-sm font-bold text-foreground">
                    All supported brokers connected
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {`All ${connectableCount} available brokers are syncing to Glint.`}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">
            How It Works
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                step: "1",
                title: "Connect",
                desc: "Enter your MT4/MT5 account number, password, and server name. Prop firm accounts work too.",
              },
              {
                step: "2",
                title: "Deploy",
                desc: "Glint securely connects to your broker via MetaApi. Takes 1–3 minutes.",
              },
              {
                step: "3",
                title: "Auto-Sync",
                desc: "Your closed trades sync every 30 minutes for about 6 hours. Then the account disconnects, and you can reconnect after 24 hours.",
              },
            ].map((s) => (
              <div
                key={s.step}
                className="rounded-2xl border border-border bg-card p-4 flex sm:block items-start gap-3"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-extrabold sm:mb-3">
                  {s.step}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground mb-1">
                    {s.title}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {s.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        <div className="rounded-2xl border border-border bg-muted/20 p-4">
          <div className="flex items-start gap-3">
            <Lock className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-semibold text-foreground">
                Your credentials are safe
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Passwords are encrypted with AES-256 before being stored. Glint
                only reads your trade history. No withdrawals, no trades, no
                account modifications. You can disconnect at any time.
              </p>
            </div>
          </div>
        </div>
      </div>

      <Dialog
        open={!!connectingBroker}
        onOpenChange={(open) => !open && setConnectingBroker(null)}
      >
        {connectingBroker && (
          <ConnectModal
            broker={connectingBroker}
            onClose={() => setConnectingBroker(null)}
            onSuccess={() => {
              loadConnections();
              setConnectingBroker(null);
            }}
          />
        )}
      </Dialog>
    </section>
  );
}
