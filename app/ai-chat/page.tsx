"use client";

import { useEffect, useState, useRef } from "react";
import { useAuth } from "@/lib/session";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import {
  Brain,
  Send,
  Lock,
  Sparkles,
  RefreshCw,
  ArrowLeft,
  MessageCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

const MONTHLY_LIMIT = 30;

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at?: string;
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1 px-1 py-0.5">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-2 w-2 rounded-full bg-primary/60"
          animate={{ y: [0, -5, 0] }}
          transition={{
            duration: 0.6,
            repeat: Infinity,
            delay: i * 0.15,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
}

function MessageBubble({
  message,
  isTyping,
}: {
  message: Message;
  isTyping?: boolean;
}) {
  const isUser = message.role === "user";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={`flex ${isUser ? "justify-end" : "justify-start"} group`}
    >
      {!isUser && (
        <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-primary/20 border border-primary/20 shrink-0 mr-2.5 mt-0.5">
          <Brain className="h-3.5 w-3.5 text-primary" />
        </div>
      )}
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 ${
          isUser
            ? "bg-primary text-primary-foreground rounded-tr-sm"
            : "bg-muted/50 border border-border/60 text-foreground rounded-tl-sm"
        }`}
      >
        {isTyping ? (
          <TypingDots />
        ) : (
          <p
            className={`text-sm leading-relaxed whitespace-pre-wrap ${isUser ? "text-primary-foreground" : "text-foreground/90"}`}
          >
            {message.content}
          </p>
        )}
      </div>
    </motion.div>
  );
}

const SUGGESTIONS = [
  "What's my best performing setup?",
  "How's my win rate been this month?",
  "What emotion leads to my worst trades?",
  "Where am I leaking money?",
  "What should I focus on this week?",
];

export default function AiChatPage() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [isPro, setIsPro] = useState(false);
  const [checkingPro, setCheckingPro] = useState(true);
  const [creditsUsed, setCreditsUsed] = useState(0);
  const [isTyping, setIsTyping] = useState(false);
  const [typingText, setTypingText] = useState("");
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!userId) return;
    const init = async () => {
      setCheckingPro(true);
      const [profileRes, creditsRes, messagesRes] = await Promise.all([
        supabase.from("profiles").select("plan").eq("id", userId).single(),
        supabase
          .from("ai_chat_credits")
          .select("*")
          .eq("user_id", userId)
          .single(),
        supabase
          .from("ai_chat_messages")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: true })
          .limit(50),
      ]);
      setIsPro(profileRes.data?.plan === "pro");
      const currentMonthYear = new Date().toISOString().slice(0, 7);
      if (creditsRes.data && creditsRes.data.month_year === currentMonthYear) {
        setCreditsUsed(creditsRes.data.messages_used || 0);
      }
      setMessages(
        messagesRes.data?.map((m: any) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          created_at: m.created_at,
        })) || [],
      );
      setCheckingPro(false);
    };
    init();
  }, [userId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping, typingText]);

  const animateTyping = async (text: string) => {
    setIsTyping(true);
    setTypingText("");
    const speed = text.length > 300 ? 3 : text.length > 150 ? 6 : 10;
    for (let i = 0; i <= text.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, speed));
      setTypingText(text.slice(0, i));
    }
    setIsTyping(false);
    setTypingText("");
    return text;
  };

  const sendMessage = async (messageText: string = input.trim()) => {
    if (!messageText || loading || creditsUsed >= MONTHLY_LIMIT) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: "user",
      content: messageText,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    setPendingMessage(null);

    try {
      const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: messageText,
          userId,
          conversationHistory: messages.slice(-10),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 429) {
          toast.error("You've reached your 30 message monthly limit.");
          setCreditsUsed(MONTHLY_LIMIT);
        } else {
          toast.error(data.error || "Failed to get response.");
        }
        setLoading(false);
        return;
      }

      setCreditsUsed(data.creditsUsed);
      setLoading(false);

      const reply = data.reply;
      const typingMsg: Message = {
        id: "typing",
        role: "assistant",
        content: "",
      };
      setMessages((prev) => [...prev, typingMsg]);

      await animateTyping(reply);

      const finalMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: reply,
      };
      setMessages((prev) =>
        prev.filter((m) => m.id !== "typing").concat(finalMsg),
      );
    } catch (error: any) {
      toast.error("Something went wrong. Please try again.");
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const clearHistory = async () => {
    if (!userId) return;
    await supabase.from("ai_chat_messages").delete().eq("user_id", userId);
    setMessages([]);
    toast.success("Chat history cleared.");
  };

  const creditsLeft = MONTHLY_LIMIT - creditsUsed;

  if (checkingPro) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isPro) {
    return (
      <div className="min-h-[calc(100dvh-5.5rem)] bg-background flex flex-col">
        <div className="border-b border-border px-4 sm:px-6 py-4">
          <div className="max-w-2xl mx-auto flex items-center gap-3">
            <Link
              href="/insights"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <h1 className="text-xl font-bold">AI Chat</h1>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center px-4">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="text-center max-w-sm space-y-5"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 border border-primary/20 mx-auto">
              <Lock className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-foreground">
                Pro Feature
              </h2>
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                Chat directly with your AI trading coach. Ask about your
                performance, patterns, and what to improve.
              </p>
            </div>
            <Link href="/checkout">
              <Button className="w-full gap-2 font-bold h-11">
                <Sparkles className="h-4 w-4" /> Upgrade to Pro
              </Button>
            </Link>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <div className="border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-10 px-4 sm:px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/insights"
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15">
              <Brain className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h1 className="text-base font-bold text-foreground">
                AI Coach Chat
              </h1>
              <p className="text-[11px] text-muted-foreground">
                Powered by your trading data
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                creditsLeft <= 5
                  ? "border-destructive/30 bg-destructive/10 text-destructive"
                  : creditsLeft <= 10
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
                    : "border-primary/20 bg-primary/10 text-primary"
              }`}
            >
              <Zap className="h-3 w-3" />
              {creditsLeft} left
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-muted-foreground"
              onClick={clearHistory}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      <div className="flex-1 px-3 sm:px-6 py-4 sm:py-6">
        <div className="max-w-2xl mx-auto space-y-4">
          {messages.length === 0 && !loading && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center py-12 space-y-6"
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 border border-primary/20 mx-auto">
                <Brain className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  Ask me anything about your trading
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  I have full access to your journal — your trades, patterns,
                  emotions, and risk data.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 max-w-sm mx-auto">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendMessage(s)}
                    className="text-left rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 hover:border-primary/30 transition-all"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {MONTHLY_LIMIT} messages per month · {creditsLeft} remaining
              </p>
            </motion.div>
          )}

          {messages.map((msg) =>
            msg.id === "typing" ? (
              <div key="typing" className="flex justify-start">
                <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-primary/20 border border-primary/20 shrink-0 mr-2.5 mt-0.5">
                  <Brain className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="max-w-[80%] rounded-2xl rounded-tl-sm bg-muted/50 border border-border/60 px-4 py-3">
                  {typingText ? (
                    <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap">
                      {typingText}
                    </p>
                  ) : (
                    <TypingDots />
                  )}
                </div>
              </div>
            ) : (
              <MessageBubble key={msg.id} message={msg} />
            ),
          )}

          {creditsLeft === 0 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-center"
            >
              <p className="text-sm font-semibold text-destructive">
                Monthly limit reached
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Your 30 messages reset on the 1st of next month.
              </p>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      <div
        className="sticky bottom-0 z-10 border-t border-border bg-background/95 backdrop-blur-sm px-3 sm:px-6 pt-3"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.75rem)" }}
      >
        <div className="max-w-2xl mx-auto">
          <div className="flex gap-2 items-end">
            <div className="flex-1 relative">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  creditsLeft === 0
                    ? "Monthly limit reached"
                    : "Ask about your trading performance..."
                }
                disabled={creditsLeft === 0 || loading}
                rows={1}
                className="w-full resize-none rounded-2xl border border-border bg-muted/30 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50 focus:bg-muted/50 transition-all min-h-[44px] max-h-[120px] disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ height: "auto" }}
                onInput={(e) => {
                  const t = e.currentTarget;
                  t.style.height = "auto";
                  t.style.height = `${Math.min(t.scrollHeight, 120)}px`;
                }}
              />
            </div>
            <Button
              onClick={() => sendMessage()}
              disabled={!input.trim() || loading || creditsLeft === 0}
              size="icon"
              className="h-11 w-11 rounded-2xl shrink-0"
            >
              {loading ? (
                <span className="h-4 w-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground text-center mt-2">
            <span className="hidden sm:inline">
              Enter to send · Shift+Enter for a new line ·{" "}
            </span>
            {creditsLeft}/{MONTHLY_LIMIT} messages left
          </p>
        </div>
      </div>
    </div>
  );
}
