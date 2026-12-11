import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isPinUnlockedForUser } from "@/lib/server/pinCookie";
import { redactChatMessage } from "@/lib/protectedMessage";
import type { ChatMessageDTO } from "@/lib/types";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [{ data, error }, pinState] = await Promise.all([
    supabase
      .from("chat_messages")
      .select("id, sender, content, card_type, card_payload, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(100),
    isPinUnlockedForUser(user.id),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as ChatMessageDTO[];
  const messages = pinState.unlocked ? rows : rows.map(redactChatMessage);

  return NextResponse.json({ messages });
}
