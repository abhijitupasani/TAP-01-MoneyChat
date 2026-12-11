import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";
import { isPinUnlockedForUser } from "@/lib/server/pinCookie";
import type { LedgerSummary } from "@/lib/types";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pinState = await isPinUnlockedForUser(user.id);
  if (!pinState.unlocked) {
    return NextResponse.json({ error: "Financial data is locked." }, { status: 423 });
  }

  try {
    const summary = await callLedger<LedgerSummary>("/ledger/summary", { user });
    return NextResponse.json(summary);
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to load summary." },
      { status },
    );
  }
}
