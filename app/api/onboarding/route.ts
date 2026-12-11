import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";
import type { ProfileSummary } from "@/lib/types";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const profile = await callLedger<ProfileSummary>("/ledger/profile", { user });
    return NextResponse.json(profile);
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load profile." },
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

  try {
    const body = (await request.json()) as {
      openingBalance?: number | string;
      currency?: string;
      currencySymbol?: string;
      timezone?: string;
      displayName?: string;
      pin?: string;
    };

    const profile = await callLedger<ProfileSummary>("/ledger/profile", {
      method: "POST",
      user,
      body: {
        opening_balance: body.openingBalance ?? 0,
        currency: body.currency ?? "INR",
        currency_symbol: body.currencySymbol ?? "₹",
        timezone: body.timezone ?? "Asia/Kolkata",
        display_name: body.displayName,
      },
    });

    if (body.pin && /^\d{4,6}$/.test(body.pin)) {
      await callLedger("/security/pin/create", {
        method: "POST",
        user,
        body: { pin: body.pin },
      }).catch(() => null);
    }

    return NextResponse.json(profile);
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Onboarding failed." },
      { status },
    );
  }
}
