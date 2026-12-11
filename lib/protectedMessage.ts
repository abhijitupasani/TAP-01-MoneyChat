import type { ChatMessageDTO } from "@/lib/types";

const PROTECTED_CARD_TYPES = new Set([
  "summary_balance",
  "category_breakdown",
  "friend_balances",
  "simplify_debts",
  "protected_locked",
]);

export function isProtectedChatMessage(msg: ChatMessageDTO): boolean {
  if (msg.sender !== "assistant") return false;
  if (msg.card_payload && msg.card_payload.protected === true) return true;
  if (msg.card_type && PROTECTED_CARD_TYPES.has(msg.card_type)) return true;

  // Catch legacy/plain-text financial query answers containing currency amounts
  if (
    msg.card_type === "text" &&
    /[₹$€£]\s*\d/.test(msg.content) &&
    !msg.content.startsWith("You can log expenses")
  ) {
    return true;
  }

  return false;
}

export function redactChatMessage(msg: ChatMessageDTO): ChatMessageDTO {
  if (!isProtectedChatMessage(msg)) return msg;
  return {
    ...msg,
    content: "🔒 Financial response hidden while locked.",
    card_type: "protected_locked",
    card_payload: { protected: true, locked: true },
  };
}
