import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { createSession } from "@/lib/session";

export async function GET(request: NextRequest) {
  const url = new URL("/", request.url);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get("discord_oauth_state")?.value;
  jar.delete("discord_oauth_state");
  if (!code || !state || !expected || state !== expected) {
    url.searchParams.set("error", "discord_oauth_state");
    return NextResponse.redirect(url);
  }
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const redirectUri = process.env.DISCORD_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) return NextResponse.json({ error: "Discord OAuth is not configured." }, { status: 503 });

  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", code, redirect_uri: redirectUri })
  });
  if (!tokenResponse.ok) return NextResponse.redirect(new URL("/?error=discord_token", request.url));
  const token = await tokenResponse.json() as { access_token: string };
  const profileResponse = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${token.access_token}` } });
  if (!profileResponse.ok) return NextResponse.redirect(new URL("/?error=discord_profile", request.url));
  const profile = await profileResponse.json() as { id: string; username: string; avatar?: string };
  let free = await db.plan.findUnique({ where: { name: "Free" } });
  if (!free) free = await db.plan.create({ data: { name: "Free", dailyCredits: Number(process.env.FREE_DAILY_CREDITS ?? 10), description: "Aivink free access" } });
  const user = await db.user.upsert({
    where: { discordId: profile.id },
    update: { username: profile.username, avatar: profile.avatar ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png` : null },
    create: { discordId: profile.id, username: profile.username, avatar: profile.avatar ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png` : null, planId: free.id, requestUnitsRemaining: free.dailyCredits * 50, resetDatePht: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()) }
  });
  await createSession(user.id);
  return NextResponse.redirect(url);
}
