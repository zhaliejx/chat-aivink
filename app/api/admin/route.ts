import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId, isAdmin } from "@/lib/session";
import { getProviders, saveProviders, encryptProviderKey, decryptProviderKey } from "@/lib/providers";
import { randomUUID } from "node:crypto";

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
export async function GET(request: NextRequest) {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [plans, prompt, users, requests, catalog, providers] = await Promise.all([
    db.plan.findMany({ orderBy: { createdAt: "asc" } }),
    db.setting.findUnique({ where: { key: "system_prompt" } }),
    db.user.count(), db.usage.count(),
    db.setting.findUnique({ where: { key: "model_catalog" } }), getProviders()
  ]);
  const userSearch = (new URL(request.url).searchParams.get("userSearch") || "").trim().slice(0, 100);
  const userRows = userSearch ? await db.user.findMany({ where: { OR: [{ username: { contains: userSearch, mode: "insensitive" } }, { discordId: { contains: userSearch } }, { id: { contains: userSearch } }] }, orderBy: { createdAt: "desc" }, take: 25, select: { id: true, username: true, discordId: true, avatar: true, planId: true, requestUnitsRemaining: true, createdAt: true, plan: { select: { id: true, name: true, dailyCredits: true } } } }) : [];
  const models = parseModels(catalog?.value || null);
  const defaultModel = process.env.AI_MODEL;
  const normalizeModel = (model: string) => {
    const split = model.indexOf("::");
    if (split < 0) return model;
    const providerId = model.slice(0, split);
    return providers.some(p => p.id === providerId) ? model.slice(split + 2) : model;
  };
  const normalizedPlans = plans.map(plan => {
    const configured = (plan.features as any)?.models;
    return { ...plan, features: { ...(plan.features as any), models: Array.isArray(configured) ? [...new Set(configured.map(normalizeModel))] : (defaultModel ? [defaultModel] : []) } };
  });
  const providerModels = providers.flatMap(p => p.active ? p.models : []);
  const safeProviders = providers.map(({ id, name, baseUrl, models, active }) => ({ id, name, baseUrl, models, active, hasKey: true }));
  return NextResponse.json({ plans: normalizedPlans, userRows, models: [...new Set([...providerModels, ...models.map(normalizeModel)])].filter(Boolean), providers: safeProviders, systemPrompt: prompt?.value ?? "You are Aivink, a helpful AI assistant.", users, requests });
}
export async function PATCH(request: NextRequest) {
  if (!await guard()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  if (body.action === "provider-save" && typeof body.name === "string" && typeof body.baseUrl === "string") {
    const name = body.name.trim().slice(0, 60);
    let parsed: URL; try { parsed = new URL(body.baseUrl.trim()); } catch { return NextResponse.json({ error: "Enter a valid provider API URL." }, { status: 400 }); }
    if (!["https:", "http:"].includes(parsed.protocol) || (parsed.protocol === "http:" && !["localhost", "127.0.0.1"].includes(parsed.hostname)) || parsed.username || parsed.password || !name) return NextResponse.json({ error: "Use a provider name and HTTPS API URL (HTTP is allowed only for localhost)." }, { status: 400 });
    const providers = await getProviders(); const existing = typeof body.id === "string" ? providers.find(p => p.id === body.id) : undefined;
    const rawKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!existing && !rawKey) return NextResponse.json({ error: "API key is required for a new provider." }, { status: 400 });
    const provider = { id: existing?.id || randomUUID(), name, baseUrl: parsed.toString().replace(/\/$/, ""), encryptedKey: rawKey ? encryptProviderKey(rawKey) : existing!.encryptedKey, models: existing?.models || [], active: true };
    await saveProviders(existing ? providers.map(p => p.id === existing.id ? provider : p) : [...providers, provider]);
    return NextResponse.json({ ok: true, provider: { id: provider.id, name, baseUrl: provider.baseUrl, models: provider.models, active: true } });
  }
  if (body.action === "provider-refresh" && typeof body.id === "string") {
    const providers = await getProviders(); const provider = providers.find(p => p.id === body.id);
    if (!provider) return NextResponse.json({ error: "Provider not found." }, { status: 404 });
    try {
      const response = await fetch(provider.baseUrl + "/models", { headers: { Authorization: "Bearer " + decryptProviderKey(provider.encryptedKey) }, signal: AbortSignal.timeout(20000), cache: "no-store" });
      if (!response.ok) return NextResponse.json({ error: "Provider model discovery failed (" + response.status + "). Check the API URL and key." }, { status: 502 });
      const data = await response.json() as { data?: Array<{ id?: string }> };
      const models = [...new Set((data.data || []).map(m => m.id).filter((m): m is string => typeof m === "string" && m.length > 0 && m.length <= 160))].slice(0, 300);
      if (!models.length) return NextResponse.json({ error: "The provider returned no compatible model IDs." }, { status: 422 });
      await saveProviders(providers.map(p => p.id === provider.id ? { ...p, models, active: true } : p));
      const row = await db.setting.findUnique({ where: { key: "model_catalog" } });
      let old: string[] = []; try { old = JSON.parse(row?.value || "[]"); } catch {}
      const legacy = old.map(m => m.startsWith(provider.id + "::") ? m.slice(provider.id.length + 2) : m);
      await db.setting.upsert({ where: { key: "model_catalog" }, update: { value: JSON.stringify([...new Set([...legacy, ...models])]) }, create: { key: "model_catalog", value: JSON.stringify([...new Set([...legacy, ...models])]) } });
      return NextResponse.json({ ok: true, models });
    } catch { return NextResponse.json({ error: "Could not reach the provider. Verify its URL and network access." }, { status: 502 }); }
  }
  if (body.action === "provider-delete" && typeof body.id === "string") {
    const providers = await getProviders(); const next = providers.filter(p => p.id !== body.id);
    if (next.length === providers.length) return NextResponse.json({ error: "Provider not found." }, { status: 404 });
    await saveProviders(next); const row = await db.setting.findUnique({ where: { key: "model_catalog" } }); let models: string[] = []; try { models = JSON.parse(row?.value || "[]"); } catch {}
    const removedProvider = providers.find(p => p.id === body.id);
    const stillProvided = new Set(next.filter(p => p.active).flatMap(p => p.models));
    const filtered = models.filter(m => !m.startsWith(body.id + "::") && !(removedProvider?.models.includes(m) && !stillProvided.has(m)));
    await db.setting.upsert({ where: { key: "model_catalog" }, update: { value: JSON.stringify(filtered) }, create: { key: "model_catalog", value: JSON.stringify(filtered) } });
    return NextResponse.json({ ok: true });
  }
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
    const currentFeatures = (plan.features && typeof plan.features === "object" && !Array.isArray(plan.features)) ? plan.features as Record<string, unknown> : {};
    await db.plan.update({ where: { id: plan.id }, data: { features: { ...currentFeatures, models } } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "save-plan" && typeof body.name === "string") {
    const name = body.name.trim().slice(0, 40);
    const dailyCredits = Number(body.dailyCredits);
    const sandboxConcurrency = Number(body.sandboxConcurrency ?? 0);
    if (!Number.isInteger(dailyCredits) || dailyCredits < 0 || dailyCredits > 100000) return NextResponse.json({ error: "Daily credits must be a whole number between 0 and 100000." }, { status: 400 });
    if (!name) return NextResponse.json({ error: "Plan name is required." }, { status: 400 });
    if (!Number.isInteger(sandboxConcurrency) || sandboxConcurrency < 0 || sandboxConcurrency > 20) return NextResponse.json({ error: "Sandbox concurrency must be between 0 and 20." }, { status: 400 });
    const existing = body.id ? await db.plan.findUnique({ where: { id: String(body.id) } }) : null;
    if (body.id && !existing) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    const features = { ...((existing?.features as Record<string, unknown> | null) || {}), sandboxConcurrency, ...(Array.isArray(body.models) ? { models: [...new Set(body.models.filter((model): model is string => typeof model === "string").slice(0, 200))] } : {}) };
    const plan = existing
      ? await db.plan.update({ where: { id: existing.id }, data: { name, dailyCredits, description: typeof body.description === "string" ? body.description.slice(0, 300) : existing.description, active: body.active !== false, features } })
      : await db.plan.create({ data: { name, dailyCredits, description: typeof body.description === "string" ? body.description.slice(0, 300) : "", active: body.active !== false, features: { models: [], sandboxConcurrency } } });
    return NextResponse.json({ ok: true, plan });
  }
  if (body.action === "assign-plan" && typeof body.userId === "string" && typeof body.planId === "string") {
    const plan = await db.plan.findUnique({ where: { id: body.planId } });
    if (!plan) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    const target = await db.user.findUnique({ where: { id: body.userId }, select: { id: true } });
    if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const updated = await db.user.update({ where: { id: target.id }, data: { planId: plan.id, requestUnitsRemaining: plan.dailyCredits * 50 }, select: { id: true, planId: true, requestUnitsRemaining: true, plan: { select: { name: true, dailyCredits: true } } } });
    return NextResponse.json({ ok: true, user: updated });
  }
  return NextResponse.json({ error: "Unsupported admin action." }, { status: 400 });
}
