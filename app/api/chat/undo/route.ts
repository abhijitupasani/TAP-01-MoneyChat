import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const undone = await callLedger<{
      entity_type: string;
      description: string;
      amount_paise: number;
    }>("/ledger/undo", { method: "POST", user, body: {} });

    const content = `Reverted last ${undone.entity_type}: ${undone.description}.`;
    const { data: msg, error: msgError } = await supabase
      .from("chat_messages")
      .insert({
        user_id: user.id,
        sender: "assistant",
        content,
        card_type: "undo",
        card_payload: undone,
      })
      .select("id, sender, content, card_type, card_payload, created_at")
      .single();

    return NextResponse.json({
      undone,
      message:
        msgError || !msg
          ? {
              id: crypto.randomUUID(),
              sender: "assistant",
              content,
              card_type: "undo",
              card_payload: undone,
              created_at: new Date().toISOString(),
            }
          : msg,
    });
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 400;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Nothing to undo." },
      { status },
    );
  }
}
