import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import {
  buildAlerts,
  DEFAULT_RULES,
  evaluateRisk,
  type RiskAlert,
  type RiskRules,
} from "./riskEngine";
import { dayKeyInTz, weekStartKey, type Trade } from "./tradeCalculations";

const admin = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

const TRADE_COLUMNS =
  "id,result,pnl,roi,entry,exit,stop_loss,take_profit,position_size,commission,account_balance,trade_type,created_at,date,closed_at";

export const evaluateUserRisk = async (userId: string, tzOverride?: string) => {
  const sb = admin();
  const [profileRes, rulesRes, connRes] = await Promise.all([
    sb
      .from("profiles")
      .select("plan, timezone, risk_email_alerts, full_name")
      .eq("id", userId)
      .single(),
    sb.from("risk_rules").select("*").eq("user_id", userId).maybeSingle(),
    sb
      .from("broker_connections")
      .select("account_balance")
      .eq("user_id", userId)
      .eq("is_active", true),
  ]);

  const profile = profileRes.data;
  if (!profile || profile.plan !== "pro") return null;

  const tz = tzOverride || profile.timezone || "UTC";
  const balance = (connRes.data || []).reduce(
    (a: number, c: any) => a + (Number(c.account_balance) || 0),
    0,
  );
  const rules: RiskRules = { ...DEFAULT_RULES, ...(rulesRes.data || {}) };

  const lower = new Date(
    `${weekStartKey(dayKeyInTz(new Date(), tz))}T00:00:00Z`,
  );
  lower.setUTCDate(lower.getUTCDate() - 2);
  const from = lower.toISOString().slice(0, 10);

  const { data: trades } = await sb
    .from("trades")
    .select(TRADE_COLUMNS)
    .eq("user_id", userId)
    .or(`date.gte.${from},date.is.null`)
    .limit(2000);

  const evaluation = evaluateRisk(
    (trades || []) as Trade[],
    rules,
    balance > 0 ? balance : rules.account_balance,
    tz,
  );

  return {
    alerts: buildAlerts(evaluation, rules),
    hasRules: !!rulesRes.data,
    wantsEmail: profile.risk_email_alerts !== false,
    name: profile.full_name as string | null,
  };
};

const emailHtml = (alerts: RiskAlert[], name?: string | null) => `
<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111">
  <h2 style="margin:0 0 4px">Glint risk alert</h2>
  <p style="margin:0 0 20px;color:#555">${name ? `Hi ${name.split(" ")[0]}, ` : ""}here is what your risk manager caught.</p>
  ${alerts
    .map(
      (
        a,
      ) => `<div style="border:1px solid ${a.level === "breach" ? "#fca5a5" : "#fcd34d"};border-radius:12px;padding:14px 16px;margin-bottom:12px">
    <p style="margin:0 0 4px;font-weight:700">${a.title}</p>
    <p style="margin:0;color:#444;font-size:14px">${a.description}</p>
  </div>`,
    )
    .join("")}
  <p style="margin:20px 0 0;color:#888;font-size:12px">Sent by Glint because your risk limits were reached.</p>
</div>`;

export const emailNewAlerts = async (
  userId: string,
  alerts: RiskAlert[],
  name?: string | null,
) => {
  if (
    !alerts.length ||
    !process.env.RESEND_API_KEY ||
    !process.env.ALERT_FROM_EMAIL
  )
    return 0;

  const sb = admin();
  const fresh: RiskAlert[] = [];
  for (const a of alerts) {
    const { error } = await sb
      .from("risk_alert_log")
      .insert({ user_id: userId, alert_key: a.key, period_key: a.periodKey });
    if (!error) fresh.push(a);
  }
  if (!fresh.length) return 0;

  try {
    const { data } = await sb.auth.admin.getUserById(userId);
    const email = data.user?.email;
    if (!email) throw new Error("No email");

    const resend = new Resend(process.env.RESEND_API_KEY);
    const hasBreach = fresh.some((a) => a.level === "breach");
    await resend.emails.send({
      from: process.env.ALERT_FROM_EMAIL as string,
      to: email,
      subject: hasBreach
        ? "Glint: you hit a risk limit"
        : "Glint: you are close to a risk limit",
      html: emailHtml(fresh, name),
    });
    return fresh.length;
  } catch {
    for (const a of fresh) {
      await sb
        .from("risk_alert_log")
        .delete()
        .eq("user_id", userId)
        .eq("alert_key", a.key)
        .eq("period_key", a.periodKey);
    }
    return 0;
  }
};

export const evaluateAndEmailRisk = async (userId: string, tz?: string) => {
  const result = await evaluateUserRisk(userId, tz);
  if (!result) return { alerts: [] as RiskAlert[] };
  if (result.hasRules && result.wantsEmail) {
    await emailNewAlerts(userId, result.alerts, result.name).catch(() => 0);
  }
  return { alerts: result.alerts };
};
