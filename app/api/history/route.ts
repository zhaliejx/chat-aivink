import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";

export const runtime = "nodejs";
const keyFor = (id: string) => "chat-history:" + id;
const validId = (id: string) => /^[a-zA-Z0-9_-]{8,80}$/.test(id);

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const rows = await db.userSetting.findMany({
    where: { userId, key: { startsWith: "chat-history:" } },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: { key: true, value: true, updatedAt: true }
  });
  const conversations = rows.flatMap(row => {
    try {
      const data = JSON.parse(row.value);
      return [{ id: row.key.slice("chat-history:".length), title: data.title || "New chat", projectId: data.projectId || null, updatedAt: row.updatedAt, messageCount: Array.isArray(data.messages) ? data.messages.length : 0 }];
    } catch { return []; }
  });
  return NextResponse.json({ conversations });
}

export async function POST(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json().catch(() => null) as any;
  if (!body || typeof body.id !== "string" || !validId(body.id) || !Array.isArray(body.messages) || body.messages.length > 80) return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  if (body.messages.some((m: any) => !m || !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 30000)) return NextResponse.json({ error: "Invalid messages." }, { status: 400 });
  const messages = body.messages.map((m: any) => ({ role: m.role, content: m.content, ...(typeof m.reasoning === "string" ? { reasoning: m.reasoning } : {}) }));
  const title = (messages.find((m: any) => m.role === "user")?.content || "New chat").replace(/\s+/g, " ").slice(0, 90);
  const value = JSON.stringify({ title, messages, projectId: typeof body.projectId === "string" ? body.projectId : null, model: typeof body.model === "string" ? body.model.slice(0,240) : null });
  if (value.length > 2_000_000) return NextResponse.json({ error: "Conversation is too large to save." }, { status: 413 });
  await db.userSetting.upsert({ where: { userId_key: { userId, key: keyFor(body.id) } }, update: { value }, create: { userId, key: keyFor(body.id), value } });
  return NextResponse.json({ ok: true, title });
}

export async function DELETE(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!validId(id)) return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  await db.userSetting.deleteMany({ where: { userId, key: keyFor(id) } });
  return NextResponse.json({ ok: true });
}
