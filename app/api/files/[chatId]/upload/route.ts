import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUserId } from "@/lib/session";
export const runtime = "nodejs";
const MAX = 10 * 1024 * 1024;
const CHUNK = 1024 * 1024;
const valid = (s: string) => /^[a-zA-Z0-9_-]{8,80}$/.test(s);
const safeName = (s: string) => s.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 160) || "attachment.bin";

export async function POST(request: NextRequest, context: { params: Promise<{ chatId: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { chatId } = await context.params;
  if (!valid(chatId)) return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  const action = String(form.get("action") || "");
  const fileId = String(form.get("fileId") || "");
  if (!valid(fileId)) return NextResponse.json({ error: "Invalid upload ID." }, { status: 400 });
  if (action === "chunk") {
    const index = Number(form.get("index"));
    const total = Number(form.get("total"));
    const blob = form.get("chunk");
    if (!(blob instanceof Blob) || !Number.isInteger(index) || !Number.isInteger(total) || total < 1 || total > 10 || index < 0 || index >= total || blob.size > CHUNK) return NextResponse.json({ error: "Invalid upload chunk." }, { status: 400 });
    const bytes = Buffer.from(await blob.arrayBuffer());
    const path = "/tmp/.upload-" + fileId + "-" + index + ".part";
    await db.chatFile.upsert({ where: { userId_chatId_path: { userId, chatId, path } }, update: { content: bytes.toString("base64"), isBinary: true, mimeType: "application/octet-stream" }, create: { userId, chatId, path, content: bytes.toString("base64"), isBinary: true, mimeType: "application/octet-stream" } });
    return NextResponse.json({ ok: true, index });
  }
  if (action === "finalize") {
    const name = safeName(String(form.get("name") || "attachment.bin"));
    const mimeType = String(form.get("mimeType") || "application/octet-stream").slice(0, 120);
    const size = Number(form.get("size"));
    const total = Number(form.get("total"));
    if (!Number.isInteger(size) || size < 0 || size > MAX || !Number.isInteger(total) || total < 1 || total > 10) return NextResponse.json({ error: "Files are limited to 10 MB." }, { status: 400 });
    const parts = await db.chatFile.findMany({ where: { userId, chatId, path: { in: Array.from({ length: total }, (_, i) => "/tmp/.upload-" + fileId + "-" + i + ".part") } }, orderBy: { path: "asc" } });
    if (parts.length !== total) return NextResponse.json({ error: "Upload is incomplete. Please retry." }, { status: 409 });
    const bytes = Buffer.concat(parts.map(p => Buffer.from(p.content, "base64")));
    if (bytes.length !== size) return NextResponse.json({ error: "Upload size verification failed." }, { status: 400 });
    const textLike = /^text\//i.test(mimeType) || /\.(txt|md|csv|json|xml|yaml|yml|log|html|css|js|ts|py|sh|sql)$/i.test(name);
    const path = "/tmp/" + name;
    await db.chatFile.upsert({ where: { userId_chatId_path: { userId, chatId, path } }, update: { content: textLike ? bytes.toString("utf8") : bytes.toString("base64"), isBinary: !textLike, mimeType }, create: { userId, chatId, path, content: textLike ? bytes.toString("utf8") : bytes.toString("base64"), isBinary: !textLike, mimeType } });
    await db.chatFile.deleteMany({ where: { userId, chatId, path: { in: parts.map(p => p.path) } } });
    return NextResponse.json({ ok: true, file: { path, bytes: size, type: mimeType } });
  }
  return NextResponse.json({ error: "Unknown upload action." }, { status: 400 });
}
