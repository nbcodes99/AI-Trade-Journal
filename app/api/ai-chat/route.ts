import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";

const openai = new OpenAI({ apiKey: process.env.NEXT_PUBLIC_OPENAI_API_KEY });
const MONTHLY_LIMIT = 30;

export async function POST(req: Request) {
  try {
    const { message, userId, conversationHistory } = await req.json();

    if (!message || !userId) {
      return Response.json(
        { error: "Missing message or userId" },
        { status: 400 },
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data: profile } = await supabase
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .single();

    if (profile?.plan !== "pro") {
      return Response.json(
        { error: "Pro subscription required" },
        { status: 403 },
      );
    }

    const currentMonthYear = new Date().toISOString().slice(0, 7);

    const { data: credits } = await supabase
      .from("ai_chat_credits")
      .select("*")
      .eq("user_id", userId)
      .single();

    let messagesUsed = 0;

    if (!credits || credits.month_year !== currentMonthYear) {
      await supabase.from("ai_chat_credits").upsert({
        user_id: userId,
        messages_used: 0,
        month_year: currentMonthYear,
        updated_at: new Date().toISOString(),
      });
    } else {
      messagesUsed = credits.messages_used || 0;
    }

    if (messagesUsed >= MONTHLY_LIMIT) {
      return Response.json(
        {
          error: "Monthly limit reached",
          creditsUsed: messagesUsed,
          limit: MONTHLY_LIMIT,
        },
        { status: 429 },
      );
    }

    const [tradesRes, riskRes] = await Promise.all([
      supabase
        .from("trades")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("risk_rules").select("*").eq("user_id", userId).single(),
    ]);

    const trades = tradesRes.data || [];
    const riskRules = riskRes.data;

    const wins = trades.filter((t: any) => t.result === "win").length;
    const losses = trades.filter((t: any) => t.result === "loss").length;
    const winRate = trades.length
      ? ((wins / trades.length) * 100).toFixed(1)
      : "0";
    const totalRoi = trades
      .reduce((a: number, t: any) => a + (parseFloat(t.roi) || 0), 0)
      .toFixed(2);
    const totalPnl = trades
      .reduce((a: number, t: any) => a + (parseFloat(t.pnl) || 0), 0)
      .toFixed(2);

    const setupMap: Record<string, { wins: number; total: number }> = {};
    trades.forEach((t: any) => {
      const s = t.setup || "Unknown";
      if (!setupMap[s]) setupMap[s] = { wins: 0, total: 0 };
      setupMap[s].total++;
      if (t.result === "win") setupMap[s].wins++;
    });
    const topSetups = Object.entries(setupMap)
      .map(([setup, v]) => ({
        setup,
        winRate: ((v.wins / v.total) * 100).toFixed(0),
        count: v.total,
      }))
      .sort((a, b) => parseInt(b.winRate) - parseInt(a.winRate))
      .slice(0, 3);

    const recentTrades = trades.slice(0, 15).map((t: any) => ({
      asset: t.asset,
      result: t.result,
      roi: t.roi,
      pnl: t.pnl,
      setup: t.setup,
      emotion: t.emotion,
      date: t.date || t.created_at,
      notes: t.notes || null,
    }));

    const systemPrompt = `You are Glint's personal AI trading coach. You have full access to this trader's complete journal data. Answer their questions directly, using their actual data. Be conversational, specific, and insightful. Reference their real numbers.

TRADER STATISTICS:
- Total Trades: ${trades.length} (${wins} wins, ${losses} losses)
- Win Rate: ${winRate}%
- Total ROI: ${totalRoi}%
- Total P&L: $${totalPnl}

TOP SETUPS:
${topSetups.map((s) => `- ${s.setup}: ${s.winRate}% win rate (${s.count} trades)`).join("\n")}

RISK RULES:
${
  riskRules
    ? `
- Max Risk/Trade: ${riskRules.max_risk_per_trade_pct}%
- Max Daily Loss: ${riskRules.max_daily_loss_pct}%
- Max Weekly Drawdown: ${riskRules.max_weekly_drawdown_pct}%
- Max Trades/Day: ${riskRules.max_trades_per_day}
- Min R:R Ratio: ${riskRules.min_rr_ratio}:1`
    : "Not set up yet"
}

MOST RECENT 15 TRADES:
${JSON.stringify(recentTrades, null, 2)}

HOW TO RESPOND:
- Be direct and specific — use their actual numbers, not vague advice
- If they ask for a calculation, do it from their data and show the result
- Keep answers to 2-4 sentences unless they ask for deep analysis
- Reference specific trades, emotions, or patterns from their data when relevant
- If they reference "my best trade" or "my worst week", find it in their data
- Don't add unnecessary disclaimers
- Talk like a coach sitting across from them, not like a report`;

    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...(conversationHistory || []).slice(-10).map((m: any) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      { role: "user" as const, content: message },
    ];

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 500,
      temperature: 0.7,
      messages,
    });

    const reply =
      completion.choices[0]?.message?.content ||
      "I couldn't generate a response. Please try again.";

    await supabase.from("ai_chat_credits").upsert({
      user_id: userId,
      messages_used: messagesUsed + 1,
      month_year: currentMonthYear,
      updated_at: new Date().toISOString(),
    });

    await supabase.from("ai_chat_messages").insert([
      { user_id: userId, role: "user", content: message },
      { user_id: userId, role: "assistant", content: reply },
    ]);

    return Response.json({
      reply,
      creditsUsed: messagesUsed + 1,
      limit: MONTHLY_LIMIT,
    });
  } catch (error: any) {
    console.error("AI chat error:", error);
    return Response.json(
      { error: error.message || "Failed to get response" },
      { status: 500 },
    );
  }
}
