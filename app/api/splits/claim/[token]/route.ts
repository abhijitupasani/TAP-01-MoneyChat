import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Sign in to claim your share." }, { status: 401 });
  }

  const { token } = await context.params;
  try {
    const body = (await request.json().catch(() => ({}))) as {
      participantId?: string;
      displayName?: string;
    };

    const split = await callLedger<Record<string, unknown>>(
      `/ledger/splits/claim/${encodeURIComponent(token)}`,
      {
        method: "POST",
        user,
        body: {
          participant_id: body.participantId,
          display_name: body.displayName,
        },
      },
    );
    return NextResponse.json(split);
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to claim split." },
      { status },
    );
  }
}
