import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";

const defaults = { theme: "dark", accent: "blue", enterToSend: true, compactMode: false, showSuggestions: true };

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const rows = await db.userSetting.findMany({ where: { userId } });
  const settings: Record<string, unknown> = { ...defaults };
  for (const row of rows) {
    try { settings[row.key] = JSON.parse(row.value); } catch { settings[row.key] = row.value; }
  }
  return NextResponse.json({ settings });
}

export async function PATCH(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid settings." }, { status: 400 });
  const allowed: Record<string, (value: unknown) => boolean> = {
    theme: v => ["dark", "light", "system"].includes(String(v)),
    accent: v => ["blue", "violet", "green"].includes(String(v)),
    enterToSend: v => typeof v === "boolean",
    compactMode: v => typeof v === "boolean",
    showSuggestions: v => typeof v === "boolean"
  };
  const entries = Object.entries(body).filter(([key, value]) => allowed[key]?.(value));
  if (!entries.length) return NextResponse.json({ error: "No supported settings supplied." }, { status: 400 });
  await db.$transaction(entries.map(([key, value]) => db.userSetting.upsert({
    where: { userId_key: { userId, key } },
    update: { value: JSON.stringify(value) },
    create: { userId, key, value: JSON.stringify(value) }
  })));
  return NextResponse.json({ ok: true });
}
