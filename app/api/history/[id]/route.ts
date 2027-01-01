import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  const row = await db.userSetting.findUnique({ where: { userId_key: { userId, key: "chat-history:" + id } } });
  if (!row) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  try { const data = JSON.parse(row.value); return NextResponse.json({ id, messages: Array.isArray(data.messages) ? data.messages : [], projectId: data.projectId || null, model: typeof data.model === "string" ? data.model : null }); }
  catch { return NextResponse.json({ error: "Conversation data is corrupted." }, { status: 500 }); }
}
