import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId, isAdmin } from "@/lib/session";

async function guard() {
  const id = await getSessionUserId();
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id }, select: { discordId: true } });
  return user && isAdmin(user.discordId) ? user : null;
}

export async function GET() {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [plans, prompt, users, requests] = await Promise.all([
    db.plan.findMany({ orderBy: { createdAt: "asc" } }),
    db.setting.findUnique({ where: { key: "system_prompt" } }),
    db.user.count(),
    db.usage.count()
  ]);
  return NextResponse.json({ plans, systemPrompt: prompt?.value ?? "You are Aivink, a helpful AI assistant.", users, requests });
}

export async function PATCH(request: NextRequest) {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  if (body.action === "prompt" && typeof body.value === "string") {
    await db.setting.upsert({ where: { key: "system_prompt" }, update: { value: body.value }, create: { key: "system_prompt", value: body.value } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "save-plan" && typeof body.name === "string" && Number.isInteger(body.dailyCredits) && (body.dailyCredits as number) >= 0 && (body.dailyCredits as number) <= 100000) {
    const name = body.name.trim().slice(0, 40);
    if (!name) return NextResponse.json({ error: "Plan name is required." }, { status: 400 });
    const plan = body.id
      ? await db.plan.update({ where: { id: String(body.id) }, data: { name, dailyCredits: body.dailyCredits as number, description: typeof body.description === "string" ? body.description.slice(0, 300) : "", active: body.active !== false } })
      : await db.plan.create({ data: { name, dailyCredits: body.dailyCredits as number, description: typeof body.description === "string" ? body.description.slice(0, 300) : "", active: body.active !== false } });
    return NextResponse.json({ ok: true, plan });
  }
  if (body.action === "assign-plan" && typeof body.userId === "string" && typeof body.planId === "string") {
    const plan = await db.plan.findUnique({ where: { id: body.planId } });
    if (!plan) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    await db.user.update({ where: { id: body.userId }, data: { planId: plan.id, requestUnitsRemaining: plan.dailyCredits * 50 } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unsupported admin action." }, { status: 400 });
}
