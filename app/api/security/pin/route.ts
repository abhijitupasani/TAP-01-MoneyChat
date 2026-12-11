import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";
import {
  clearPinUnlockCookie,
  isPinUnlockedForUser,
  setPinUnlockCookie,
} from "@/lib/server/pinCookie";
import { checkRateLimit } from "@/lib/server/rateLimit";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const status = await callLedger<{
      has_pin: boolean;
      locked_until: string | null;
      unlock_duration_seconds: number;
    }>("/security/pin/status", { user });
    const cookieState = await isPinUnlockedForUser(user.id);

    return NextResponse.json({
      hasPin: status.has_pin,
      lockedUntil: status.locked_until,
      unlocked: cookieState.unlocked,
      expiresAt: cookieState.expiresAt,
      unlockDurationSeconds: status.unlock_duration_seconds,
    });
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to check PIN status." },
      { status },
    );
  }
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!checkRateLimit(`pin:${user.id}`, 12, 60_000)) {
    return NextResponse.json(
      { error: "Too many PIN requests. Please wait a minute." },
      { status: 429 },
    );
  }

  try {
    const body = (await request.json()) as {
      action?: "create" | "verify" | "lock";
      pin?: string;
    };

    if (body.action === "lock") {
      await clearPinUnlockCookie();
      return NextResponse.json({ unlocked: false });
    }

    const endpoint = body.action === "create" ? "/security/pin/create" : "/security/pin/verify";
    const result = await callLedger<{
      unlock_duration_seconds?: number;
      expires_at?: number;
    }>(endpoint, {
      method: "POST",
      user,
      body: { pin: body.pin ?? "" },
    });

    const ttl = result.unlock_duration_seconds ?? 120;
    const expiresAt = await setPinUnlockCookie(user.id, ttl);
    return NextResponse.json({ unlocked: true, expiresAt });
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "PIN request failed." },
      { status },
    );
  }
}
