import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const [categories, projects, skills] = await Promise.all([
    db.projectCategory.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    db.project.findMany({ where: { userId }, include: { category: true, _count: { select: { messages: true } } }, orderBy: { updatedAt: "desc" } }),
    db.skill.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } })
  ]);
  return NextResponse.json({ categories, projects, skills });
}

export async function POST(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  if (body.action === "category") {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 32) : "";
    const color = typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : "#5797e8";
    if (!name) return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    try { return NextResponse.json({ category: await db.projectCategory.create({ data: { userId, name, color } }) }, { status: 201 }); }
    catch { return NextResponse.json({ error: "A category with that name already exists." }, { status: 409 }); }
  }

  if (body.action === "project") {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 500) : "";
    const categoryId = typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null;
    if (!title) return NextResponse.json({ error: "Project title is required." }, { status: 400 });
    if (categoryId && !await db.projectCategory.findFirst({ where: { id: categoryId, userId } })) return NextResponse.json({ error: "Category not found." }, { status: 404 });
    const project = await db.project.create({ data: { userId, title, description, categoryId }, include: { category: true, _count: { select: { messages: true } } } });
    return NextResponse.json({ project }, { status: 201 });
  }

  if (body.action === "skill") {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 48) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 240) : "";
    const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, 12000) : "";
    if (!name || !instructions) return NextResponse.json({ error: "Skill name and instructions are required." }, { status: 400 });
    try { return NextResponse.json({ skill: await db.skill.create({ data: { userId, name, description, instructions } }) }, { status: 201 }); }
    catch { return NextResponse.json({ error: "A skill with that name already exists." }, { status: 409 }); }
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

export async function PATCH(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.id !== "string" || typeof body.type !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  if (body.type === "category") {
    const data: { name?: string; color?: string } = {};
    if (typeof body.name === "string") data.name = body.name.trim().slice(0, 32);
    if (typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color)) data.color = body.color;
    try { return NextResponse.json({ category: await db.projectCategory.update({ where: { id: body.id, userId }, data }) }); }
    catch { return NextResponse.json({ error: "Category not found or name already used." }, { status: 404 }); }
  }
  if (body.type === "project") {
    if (typeof body.categoryId === "string" && body.categoryId && !await db.projectCategory.findFirst({ where: { id: body.categoryId, userId } })) return NextResponse.json({ error: "Category not found." }, { status: 404 });
    const data: { title?: string; description?: string; categoryId?: string | null } = {};
    if (typeof body.title === "string") data.title = body.title.trim().slice(0, 80);
    if (typeof body.description === "string") data.description = body.description.trim().slice(0, 500);
    if (body.categoryId === null || typeof body.categoryId === "string") data.categoryId = body.categoryId as string | null;
    try { return NextResponse.json({ project: await db.project.update({ where: { id: body.id, userId }, data, include: { category: true } }) }); }
    catch { return NextResponse.json({ error: "Project not found." }, { status: 404 }); }
  }
  if (body.type === "skill") {
    const data: { name?: string; description?: string; instructions?: string; enabled?: boolean } = {};
    if (typeof body.name === "string") data.name = body.name.trim().slice(0, 48);
    if (typeof body.description === "string") data.description = body.description.trim().slice(0, 240);
    if (typeof body.instructions === "string") data.instructions = body.instructions.trim().slice(0, 12000);
    if (typeof body.enabled === "boolean") data.enabled = body.enabled;
    try { return NextResponse.json({ skill: await db.skill.update({ where: { id: body.id, userId }, data }) }); }
    catch { return NextResponse.json({ error: "Skill not found or name already used." }, { status: 404 }); }
  }
  return NextResponse.json({ error: "Unknown resource type." }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const type = searchParams.get("type");
  if (!id || !type) return NextResponse.json({ error: "Missing resource id or type." }, { status: 400 });
  try {
    if (type === "category") await db.projectCategory.delete({ where: { id, userId } });
    else if (type === "project") await db.project.delete({ where: { id, userId } });
    else if (type === "skill") await db.skill.delete({ where: { id, userId } });
    else return NextResponse.json({ error: "Unknown resource type." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "Resource not found." }, { status: 404 }); }
}
