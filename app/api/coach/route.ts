import OpenAI from "openai";
import { admin } from "@/lib/supabaseAdmin";
import { COACH_SYSTEM_PROMPT } from "@/lib/coachReport";

export const maxDuration = 60;

const MAX_PROMPT_CHARS = 14000;

const openai = new OpenAI({ apiKey: process.env.NEXT_PUBLIC_OPENAI_API_KEY });

export async function POST(req: Request) {
  try {
    const token = (req.headers.get("authorization") || "")
      .replace(/^Bearer\s+/i, "")
      .trim();
    if (!token)
      return Response.json(
        { error: "Sign in again to continue." },
        { status: 401 },
      );

    const { data: auth } = await admin.auth.getUser(token);
    const userId = auth?.user?.id;
    if (!userId)
      return Response.json(
        { error: "Sign in again to continue." },
        { status: 401 },
      );

    const { data: profile } = await admin
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .single();
    if (profile?.plan !== "pro")
      return Response.json(
        { error: "Pro subscription required" },
        { status: 403 },
      );

    const { prompt } = await req.json();
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      return Response.json({ error: "No prompt provided" }, { status: 400 });
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return Response.json({ error: "Prompt too long" }, { status: 413 });
    }

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.4,
      max_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: COACH_SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    });

    return Response.json({
      result: completion.choices[0]?.message?.content ?? "",
    });
  } catch (error: any) {
    return Response.json(
      { error: error?.message || "Could not write your coaching right now." },
      { status: 500 },
    );
  }
}
