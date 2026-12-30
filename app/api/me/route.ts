import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId, isAdmin } from "@/lib/session";

const phtDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function GET() {
  const id = await getSessionUserId();
  if (!id) return NextResponse.json({ user: null });
  let user = await db.user.findUnique({ where: { id }, include: { plan: true } });
  if (!user) return NextResponse.json({ user: null });
  const today = phtDate();
  if (user.resetDatePht !== today) {
    user = await db.user.update({ where: { id }, data: { resetDatePht: today, requestUnitsRemaining: user.plan.dailyCredits * 50 }, include: { plan: true } });
  }
  return NextResponse.json({ user: { id: user.id, username: user.username, avatar: user.avatar, plan: user.plan.name, credits: user.requestUnitsRemaining / 50, dailyCredits: user.plan.dailyCredits, requestsRemaining: user.requestUnitsRemaining, isAdmin: isAdmin(user.discordId) } });
}
