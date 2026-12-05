import { createClient } from "@supabase/supabase-js";
import { evaluateAndEmailRisk } from "@/lib/riskAlerts";

export const maxDuration = 60;

const validTz = (tz: unknown): tz is string => {
  if (typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export async function POST(req: Request) {
  try {
    const token = req.headers.get("authorization")?.replace("Bearer ", "");
    if (!token) return Response.json({ alerts: [] }, { status: 401 });

    const sb = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    const { data } = await sb.auth.getUser(token);
    if (!data.user) return Response.json({ alerts: [] }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const tz = validTz(body.timezone) ? body.timezone : undefined;
    if (tz)
      await sb.from("profiles").update({ timezone: tz }).eq("id", data.user.id);

    const result = await evaluateAndEmailRisk(data.user.id, tz);
    return Response.json(result);
  } catch {
    return Response.json({ alerts: [] }, { status: 500 });
  }
}
