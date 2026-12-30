import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";

const phtDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function POST(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in with Discord to continue." }, { status: 401 });
  const body = await request.json().catch(() => null) as { messages?: Array<{ role: string; content: string }>; model?: string; skillIds?: string[]; projectId?: string | null } | null;
  if (!body?.messages?.length || body.messages.length > 80) return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  if (body.messages.some(m => !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 30000)) return NextResponse.json({ error: "Invalid message format." }, { status: 400 });

  const user = await db.user.findUnique({ where: { id: userId }, include: { plan: true } });
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 401 });
  const today = phtDate();
  if (user.resetDatePht !== today) {
    await db.user.update({ where: { id: userId }, data: { resetDatePht: today, requestUnitsRemaining: user.plan.dailyCredits * 50 } });
  }
  const debit = await db.user.updateMany({ where: { id: userId, requestUnitsRemaining: { gt: 0 }, resetDatePht: today }, data: { requestUnitsRemaining: { decrement: 1 } } });
  if (debit.count !== 1) return NextResponse.json({ error: "Daily request allowance exhausted. Your credits reset at midnight PHT." }, { status: 429 });

  const base = (process.env.AI_BASE_URL ?? "").replace(/\/$/, "");
  const key = process.env.AI_API_KEY;
  const model = body.model || process.env.AI_MODEL;
  if (!base || !key || !model) {
    await db.user.update({ where: { id: userId }, data: { requestUnitsRemaining: { increment: 1 } } });
    return NextResponse.json({ error: "AI provider is not configured by the administrator." }, { status: 503 });
  }
  const [setting, selectedSkills, project] = await Promise.all([
    db.setting.findUnique({ where: { key: "system_prompt" } }),
    db.skill.findMany({ where: { userId, enabled: true, id: { in: Array.isArray(body.skillIds) ? body.skillIds.slice(0, 30) : [] } } }),
    body.projectId ? db.project.findFirst({ where: { id: body.projectId, userId }, select: { title: true, description: true } }) : Promise.resolve(null)
  ]);
  if (body.projectId && !project) {
    await db.user.update({ where: { id: userId }, data: { requestUnitsRemaining: { increment: 1 } } });
    return NextResponse.json({ error: "Project not found. Your request credit was refunded." }, { status: 404 });
  }
  const context = [
    project ? "Current project: " + project.title + (project.description ? "\nProject description: " + project.description : "") : "",
    selectedSkills.length ? "User-enabled skills (follow these instructions when relevant):\n" + selectedSkills.map(s => "## " + s.name + "\n" + s.instructions).join("\n\n") : ""
  ].filter(Boolean).join("\n\n");
  const systemPrompt = [setting?.value || "You are Aivink, a helpful AI assistant.", context].filter(Boolean).join("\n\n");
  let upstream: Response;
  try {
    upstream = await fetch(`${base}/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: systemPrompt }, ...body.messages] }),
      signal: AbortSignal.timeout(120000)
    });
  } catch {
    await db.user.update({ where: { id: userId }, data: { requestUnitsRemaining: { increment: 1 } } });
    return NextResponse.json({ error: "AI provider could not be reached. Your request credit was refunded." }, { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    await db.user.update({ where: { id: userId }, data: { requestUnitsRemaining: { increment: 1 } } });
    const detail = await upstream.text().catch(() => "");
    return NextResponse.json({ error: `AI provider error (${upstream.status}). Your request credit was refunded.`, detail: detail.slice(0, 500) }, { status: 502 });
  }
  await db.usage.create({ data: { userId, model } });
  return new Response(upstream.body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
