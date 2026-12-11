import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackendServiceError, callLedger, callNlu } from "@/lib/server/backend";
import { isPinUnlockedForUser } from "@/lib/server/pinCookie";
import { checkRateLimit } from "@/lib/server/rateLimit";
import type { CardType, LedgerSummary } from "@/lib/types";

interface NluParseResult {
  intent:
    | "transactions"
    | "split"
    | "iou"
    | "settle"
    | "undo"
    | "edit_last"
    | "query"
    | "unknown";
  confidence: number;
  needs_confirmation: boolean;
  confirmation_prompt: string | null;
  source: "rules" | "gemini";
  transactions: Array<{
    amount: number;
    type: "income" | "expense";
    category: string;
    description: string;
    wallet?: string | null;
    occurred_at?: string | null;
  }>;
  split?: Record<string, unknown> | null;
  iou?: Record<string, unknown> | null;
  settle?: Record<string, unknown> | null;
  edit?: Record<string, unknown> | null;
  query?: Record<string, unknown> | null;
}

async function persistAssistantMessage(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  userId: string,
  content: string,
  cardType: CardType,
  cardPayload: Record<string, unknown>,
) {
  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      user_id: userId,
      sender: "assistant",
      content,
      card_type: cardType,
      card_payload: cardPayload,
    })
    .select("id, sender, content, card_type, card_payload, created_at")
    .single();

  if (error || !data) {
    console.error("Failed to persist assistant chat message:", error?.message);
    return {
      id: crypto.randomUUID(),
      sender: "assistant" as const,
      content,
      card_type: cardType,
      card_payload: cardPayload,
      created_at: new Date().toISOString(),
    };
  }
  return data;
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!checkRateLimit(`chat:${user.id}`, 45, 60_000)) {
    return NextResponse.json(
      { error: "Slow down a bit—too many messages per minute." },
      { status: 429 },
    );
  }

  try {
    const body = (await request.json()) as {
      message?: string;
      clientMessageId?: string;
      timezone?: string;
      confirmedParsed?: NluParseResult;
      skipUserMessage?: boolean;
    };

    const clientMessageId = body.clientMessageId || crypto.randomUUID();
    const rawMessage = (body.message || "").trim();
    const timezone = body.timezone || "Asia/Kolkata";

    if (!rawMessage && !body.confirmedParsed) {
      return NextResponse.json({ error: "Message cannot be empty." }, { status: 400 });
    }

    let userMessageRow = null;
    let parsed: NluParseResult;

    if (rawMessage && !body.confirmedParsed) {
      const insertUserMessage = async () => {
        if (body.skipUserMessage) return null;
        const { data: inserted, error: insertError } = await supabase
          .from("chat_messages")
          .insert({
            user_id: user.id,
            sender: "user",
            content: rawMessage,
            client_message_id: clientMessageId,
          })
          .select("id, sender, content, card_type, card_payload, created_at")
          .single();

        if (!insertError && inserted) {
          return inserted;
        }

        const { data: existingUserMsg } = await supabase
          .from("chat_messages")
          .select("id, sender, content, card_type, card_payload, created_at")
          .eq("user_id", user.id)
          .eq("client_message_id", clientMessageId)
          .maybeSingle();

        if (existingUserMsg) {
          return existingUserMsg;
        }

        console.error("Failed to persist user chat message:", insertError?.message);
        return {
          id: clientMessageId,
          sender: "user" as const,
          content: rawMessage,
          card_type: null,
          card_payload: {},
          created_at: new Date().toISOString(),
        };
      };

      const [savedUserMsg, nluResult] = await Promise.all([
        insertUserMessage(),
        callNlu<NluParseResult>(
          "/nlu/parse",
          { message: rawMessage, timezone, allow_llm_fallback: true },
          user,
        ),
      ]);
      userMessageRow = savedUserMsg;
      parsed = nluResult;
    } else {
      parsed = body.confirmedParsed!;
    }

    if (!body.confirmedParsed && parsed.needs_confirmation) {
      const hasActionableDraft =
        (parsed.intent === "transactions" && parsed.transactions.length > 0) ||
        (parsed.intent === "split" && Boolean(parsed.split)) ||
        (parsed.intent === "iou" && Boolean(parsed.iou));

      const cardType: CardType = hasActionableDraft ? "confirm_action" : "text";
      const prompt =
        parsed.confirmation_prompt ||
        "Could you clarify that? Try 'Tea 20' or 'Dinner 1200 split with Rahul'.";

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        prompt,
        cardType,
        hasActionableDraft ? { prompt, parsed } : {},
      );

      return NextResponse.json({
        userMessage: userMessageRow,
        assistantMessage,
      });
    }

    if (parsed.intent === "transactions" && parsed.transactions.length > 0) {
      const result = await callLedger<{ transactions: Array<Record<string, unknown>> }>(
        "/ledger/transactions/batch",
        {
          method: "POST",
          user,
          body: { items: parsed.transactions, idempotency_key: clientMessageId },
        },
      );

      const count = result.transactions.length;
      const content =
        count === 1
          ? `${String(result.transactions[0].type) === "income" ? "Income" : "Expense"} recorded`
          : `Recorded ${count} entries`;

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        content,
        "transactions",
        { transactions: result.transactions, source: parsed.source },
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "split" && parsed.split) {
      const split = await callLedger<Record<string, unknown>>("/ledger/splits", {
        method: "POST",
        user,
        body: { ...parsed.split, idempotency_key: clientMessageId },
      });

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        `Split recorded: ${String(split.description)}`,
        "split",
        split,
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "iou" && parsed.iou) {
      const iou = await callLedger<Record<string, unknown>>("/ledger/ious", {
        method: "POST",
        user,
        body: { ...parsed.iou, idempotency_key: clientMessageId },
      });

      const label = iou.direction === "lent" ? "Lent to" : "Borrowed from";
      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        `${label} ${String(iou.counterparty_name)}`,
        "iou",
        iou,
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "settle" && parsed.settle) {
      const settled = await callLedger<Record<string, unknown>>("/ledger/settle", {
        method: "POST",
        user,
        body: { ...parsed.settle, idempotency_key: clientMessageId },
      });

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        `Settled with ${String(settled.counterparty_name)}`,
        "settlement",
        settled,
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "undo") {
      const undone = await callLedger<{
        entity_type: string;
        description: string;
        amount_paise: number;
      }>("/ledger/undo", { method: "POST", user, body: {} });

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        `Reverted last ${undone.entity_type}: ${undone.description}`,
        "undo",
        undone,
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "edit_last" && parsed.edit) {
      const edited = await callLedger<Record<string, unknown>>("/ledger/edit-last", {
        method: "POST",
        user,
        body: parsed.edit,
      });

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        "Updated your last transaction",
        "transactions",
        { transactions: [edited] },
      );

      return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
    }

    if (parsed.intent === "query" && parsed.query) {
      const cookieState = await isPinUnlockedForUser(user.id);

      if (!cookieState.unlocked) {
        const pinStatus = await callLedger<{ has_pin: boolean }>("/security/pin/status", { user });
        const assistantMessage = await persistAssistantMessage(
          supabase,
          user.id,
          "🔒 Financial summary protected. Enter or create your PIN to view.",
          "text",
          {},
        );

        return NextResponse.json({
          userMessage: userMessageRow,
          assistantMessage,
          requiresPin: true,
          pinMode: pinStatus.has_pin ? "unlock" : "create",
          pendingQuery: rawMessage,
        });
      }

      const summary = await callLedger<LedgerSummary>("/ledger/summary", { user });
      const answer = await callNlu<{
        reply: string;
        card_type: CardType;
        card_payload: Record<string, unknown>;
      }>("/analytics/answer", { query: parsed.query, summary }, user);

      const assistantMessage = await persistAssistantMessage(
        supabase,
        user.id,
        answer.reply,
        answer.card_type,
        { ...(answer.card_payload ?? {}), protected: true },
      );

      return NextResponse.json({
        userMessage: userMessageRow,
        assistantMessage,
        summary,
      });
    }

    const assistantMessage = await persistAssistantMessage(
      supabase,
      user.id,
      parsed.confirmation_prompt ||
        "Try 'Tea 20', 'Dinner 1200 split with Rahul', 'Lent 500 to Vikram', or 'Who owes me?'.",
      "text",
      {},
    );

    return NextResponse.json({ userMessage: userMessageRow, assistantMessage });
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process message." },
      { status },
    );
  }
}
