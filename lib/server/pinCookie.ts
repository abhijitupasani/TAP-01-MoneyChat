import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";

const UNLOCK_COOKIE_NAME = "mc_pin_unlock";

function getCookieSecret(): string {
  return (
    process.env.PIN_COOKIE_SECRET ||
    process.env.INTERNAL_SERVICE_SECRET ||
    "dev-pin-cookie-secret"
  );
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getCookieSecret())
    .update(payloadB64)
    .digest("base64url");
}

export async function setPinUnlockCookie(userId: string, ttlSeconds = 120) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp })).toString("base64url");
  const sig = signPayload(payload);
  const cookieStore = await cookies();
  cookieStore.set(UNLOCK_COOKIE_NAME, `${payload}.${sig}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ttlSeconds,
  });
  return exp;
}

export async function clearPinUnlockCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(UNLOCK_COOKIE_NAME);
}

export async function isPinUnlockedForUser(userId: string): Promise<{ unlocked: boolean; expiresAt: number | null }> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(UNLOCK_COOKIE_NAME)?.value;
  if (!raw) return { unlocked: false, expiresAt: null };

  const parts = raw.split(".");
  if (parts.length !== 2) return { unlocked: false, expiresAt: null };
  const [payload, sig] = parts;
  const expectedSig = signPayload(payload);

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { unlocked: false, expiresAt: null };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sub?: string;
      exp?: number;
    };
    const now = Math.floor(Date.now() / 1000);
    if (parsed.sub === userId && typeof parsed.exp === "number" && parsed.exp > now) {
      return { unlocked: true, expiresAt: parsed.exp };
    }
  } catch {
    return { unlocked: false, expiresAt: null };
  }

  return { unlocked: false, expiresAt: null };
}
