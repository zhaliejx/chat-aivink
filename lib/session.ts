import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const cookieName = "aivink_session";
const secret = () => {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be set to a random value of at least 32 characters.");
  return new TextEncoder().encode(value);
};

export async function createSession(userId: string) {
  const token = await new SignJWT({ userId }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime("30d").sign(secret());
  (await cookies()).set(cookieName, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30
  });
}

export async function getSessionUserId() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return typeof payload.userId === "string" ? payload.userId : null;
  } catch { return null; }
}

export async function clearSession() {
  (await cookies()).delete(cookieName);
}

export function isAdmin(discordId: string) {
  return (process.env.ADMIN_DISCORD_IDS ?? "").split(",").map(x => x.trim()).filter(Boolean).includes(discordId);
}
