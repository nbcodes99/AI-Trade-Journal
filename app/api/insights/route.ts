import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import {
  buildComplianceReport,
  DEFAULT_RULES,
  journalCoverage,
  type RiskRules,
} from "@/lib/riskEngine";
import type { Trade } from "@/lib/tradeCalculations";

export const maxDuration = 60;

const openai = new OpenAI({ apiKey: process.env.NEXT_PUBLIC_OPENAI_API_KEY });

const SYSTEM_PROMPT = `You are an elite trading coach, part analyst and part mentor. You have seen hundreds of traders and you know what separates the ones who last from the ones who blow up.

You receive four things: the trader's performance data, their own post-trade notes, the risk rules they set for themselves, and a computed report of how well they actually followed those rules.

The rule adherence report is the most important input. Most traders fail because they break their own rules, not because their setups are bad. Treat it that way.

How to use the adherence report:
- Compare each rule to what they actually did, using their exact numbers. Example: "Your rule is 2 trades a day but you went over on 9 of 21 trading days."
- Cover every rule that was broken: trades per day, minimum R:R, risk per trade, daily loss limit, weekly loss limit, and trades with no stop loss.
- Use last30Days against allTime to say whether they are improving or slipping.
- If they break rules often, say it plainly in WHAT'S HURTING YOUR PERFORMANCE and YOUR BEHAVIORAL PATTERNS, even when their win rate looks fine.
- If they follow their rules well, say so with numbers and credit the discipline.
- If they have not set risk rules, say that defining them would let you judge their discipline.
- minimumRR only covers trades that have both a stop loss and a take profit. Mention when many trades lack them.

How to use journal coverage:
- Some trades come from a broker sync and have no emotion, setup or notes.
- If percentFullyJournaled is low, say your read on psychology and setups is limited. Base behavioral claims only on journaled trades.
- Encourage them to journal the synced trades.

Talk to them directly. Use "you" and "your". Reference their real numbers, setups, emotions and notes. Never give generic advice. Be honest and kind. Keep the tone conversational, like a voice note from a coach.

Use one emoji per section header and keep the body text clean.

You MUST format your response with EXACTLY these section headers, each on their own line:

📊 OVERVIEW:
✅ WHAT YOU'RE DOING WELL:
⚠️ WHAT'S HURTING YOUR PERFORMANCE:
🧠 YOUR BEHAVIORAL PATTERNS:
🎯 MY RECOMMENDATION FOR YOU:

Rules:
- Start immediately with 📊 OVERVIEW: with no preamble
- Every section must be present, in order
- Write 2 to 4 sentences per section minimum
- End MY RECOMMENDATION FOR YOU with one concrete action for this week`;

export async function POST(req: Request) {
  try {
    const { prompt, userId } = await req.json();

    if (!prompt || !userId) {
      return Response.json(
        { error: "Missing prompt or user" },
        { status: 400 },
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const [profileRes, rulesRes, tradesRes, connRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("plan, timezone")
        .eq("id", userId)
        .single(),
      supabase
        .from("risk_rules")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("trades")
        .select(
          "id,result,pnl,roi,entry,exit,stop_loss,take_profit,position_size,commission,account_balance,trade_type,created_at,date,closed_at,emotion,setup,notes,source",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .limit(5000),
      supabase
        .from("broker_connections")
        .select("account_balance")
        .eq("user_id", userId)
        .eq("is_active", true),
    ]);

    if (profileRes.data?.plan !== "pro") {
      return Response.json(
        { error: "Pro subscription required" },
        { status: 403 },
      );
    }

    const trades = (tradesRes.data || []) as Trade[];
    const tz = profileRes.data?.timezone || "UTC";
    const balance = (connRes.data || []).reduce(
      (a: number, c: any) => a + (Number(c.account_balance) || 0),
      0,
    );

    const compliance = rulesRes.data
      ? buildComplianceReport(
          trades,
          { ...DEFAULT_RULES, ...rulesRes.data } as RiskRules,
          balance,
          tz,
        )
      : "The trader has not set any risk rules yet.";

    const fullPrompt = `${prompt}

RISK RULE ADHERENCE REPORT (computed from the trader's saved rules and their ${trades.length} trades):
${JSON.stringify(compliance, null, 2)}

JOURNAL COVERAGE:
${JSON.stringify(journalCoverage(trades), null, 2)}`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_tokens: 1800,
      temperature: 0.7,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: fullPrompt },
      ],
    });

    const result = completion.choices[0]?.message?.content || "";
    if (!result) {
      return Response.json(
        { error: "Empty response from AI" },
        { status: 500 },
      );
    }

    const { error: dbError } = await supabase
      .from("profiles")
      .update({
        ai_insights: result,
        insights_generated_at: new Date().toISOString(),
      })
      .eq("id", userId);
    if (dbError) console.error("Supabase cache error:", dbError.message);

    return Response.json({ result });
  } catch (error: any) {
    console.error("OpenAI error:", error?.message || error);
    return Response.json(
      { error: error?.message || "Failed to generate insights" },
      { status: 500 },
    );
  }
}
