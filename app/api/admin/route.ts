import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId, isAdmin } from "@/lib/session";

async function guard() {
  const id = await getSessionUserId();
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id }, select: { discordId: true } });
  return user && isAdmin(user.discordId) ? user : null;
}
const parseModels = (value: string | null) => {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === "string").slice(0, 200) : []; }
  catch { return []; }
};
export async function GET() {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [plans, prompt, users, requests, catalog] = await Promise.all([
    db.plan.findMany({ orderBy: { createdAt: "asc" } }),
    db.setting.findUnique({ where: { key: "system_prompt" } }),
    db.user.count(), db.usage.count(),
    db.setting.findUnique({ where: { key: "model_catalog" } })
  ]);
  const models = parseModels(catalog?.value || null);
  const defaultModel = process.env.AI_MODEL;
  const normalizedPlans = plans.map(plan => {
    const configured = (plan.features as any)?.models;
    return { ...plan, features: Array.isArray(configured) ? plan.features : { models: defaultModel ? [defaultModel] : [] } };
  });
  return NextResponse.json({ plans: normalizedPlans, models: models.length ? models : [defaultModel || "default"], systemPrompt: prompt?.value ?? "You are Aivink, a helpful AI assistant.", users, requests });
}
export async function PATCH(request: NextRequest) {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  if (body.action === "prompt" && typeof body.value === "string") {
    await db.setting.upsert({ where: { key: "system_prompt" }, update: { value: body.value.slice(0, 12000) }, create: { key: "system_prompt", value: body.value.slice(0, 12000) } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "models" && Array.isArray(body.models)) {
    const models = [...new Set(body.models.filter((m): m is string => typeof m === "string").map(m => m.trim()).filter(m => m.length > 0 && m.length <= 160))].slice(0, 200);
    if (!models.length) return NextResponse.json({ error: "Add at least one model." }, { status: 400 });
    await db.setting.upsert({ where: { key: "model_catalog" }, update: { value: JSON.stringify(models) }, create: { key: "model_catalog", value: JSON.stringify(models) } });
    return NextResponse.json({ ok: true, models });
  }
  if (body.action === "plan-models" && typeof body.id === "string" && Array.isArray(body.models)) {
    const models = [...new Set(body.models.filter((m): m is string => typeof m === "string").slice(0, 200))];
    const plan = await db.plan.findUnique({ where: { id: body.id } });
    if (!plan) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    await db.plan.update({ where: { id: plan.id }, data: { features: { models } } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "save-plan" && typeof body.name === "string" && Number.isInteger(body.dailyCredits) && (body.dailyCredits as number) >= 0 && (body.dailyCredits as number) <= 100000) {
    const name = body.name.trim().slice(0, 40);
    if (!name) return NextResponse.json({ error: "Plan name is required." }, { status: 400 });
    const plan = body.id
      ? await db.plan.update({ where: { id: String(body.id) }, data: { name, dailyCredits: body.dailyCredits as number, description: typeof body.description === "string" ? body.description.slice(0, 300) : "", active: body.active !== false } })
      : await db.plan.create({ data: { name, dailyCredits: body.dailyCredits as number, description: typeof body.description === "string" ? body.description.slice(0, 300) : "", active: body.active !== false, features: { models: [] } } });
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
