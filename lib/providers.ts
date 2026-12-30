import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";

export type ProviderRecord = { id: string; name: string; baseUrl: string; encryptedKey: string; models: string[]; active: boolean };
const settingKey = "provider_registry";
function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Provider encryption is unavailable: AUTH_SECRET is not configured.");
  return createHash("sha256").update(secret).digest();
}
export function encryptProviderKey(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(".");
}
export function decryptProviderKey(value: string) {
  const [iv, tag, data] = value.split(".");
  if (!iv || !tag || !data) throw new Error("Stored provider credential is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}
export async function getProviders(): Promise<ProviderRecord[]> {
  const row = await db.setting.findUnique({ where: { key: settingKey } });
  try {
    const parsed = JSON.parse(row?.value || "[]");
    return Array.isArray(parsed) ? parsed.filter((p: any) => p && typeof p.id === "string" && typeof p.baseUrl === "string" && typeof p.encryptedKey === "string" && Array.isArray(p.models)) : [];
  } catch { return []; }
}
export async function saveProviders(providers: ProviderRecord[]) {
  await db.setting.upsert({ where: { key: settingKey }, update: { value: JSON.stringify(providers) }, create: { key: settingKey, value: JSON.stringify(providers) } });
}
export function providerModelKey(providerId: string, modelId: string) { return providerId + "::" + modelId; }
export function parseProviderModelKey(value: string) {
  const index = value.indexOf("::");
  return index > 0 ? { providerId: value.slice(0, index), modelId: value.slice(index + 2) } : null;
}
