import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";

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
      counterpartyName: string;
      amount?: number;
      direction?: "received" | "paid";
      idempotencyKey?: string;
    };

    const settled = await callLedger<Record<string, unknown>>("/ledger/settle", {
      method: "POST",
      user,
      body: {
        counterparty_name: body.counterpartyName,
        amount: body.amount,
        direction: body.direction,
        idempotency_key: body.idempotencyKey,
      },
    });

    const content = `Recorded settlement with ${String(settled.counterparty_name)}.`;
    const { data: msg, error: msgError } = await supabase
      .from("chat_messages")
      .insert({
        user_id: user.id,
        sender: "assistant",
        content,
        card_type: "settlement",
        card_payload: settled,
      })
      .select("id, sender, content, card_type, card_payload, created_at")
      .single();

    return NextResponse.json({
      settled,
      message:
        msgError || !msg
          ? {
              id: crypto.randomUUID(),
              sender: "assistant",
              content,
              card_type: "settlement",
              card_payload: settled,
              created_at: new Date().toISOString(),
            }
          : msg,
    });
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Settlement failed." },
      { status },
    );
  }
}
