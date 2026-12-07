"use client";

import { supabase } from "@/lib/supabase";
import { getBalance } from "@/src/lib/getBalance";

export type FinancialQuery =
  | "balance"
  | "monthly-expenses"
  | "food-expenses"
  | "biggest-expense"
  | "monthly-income";

interface TransactionRow {
  amount: unknown;
  type: unknown;
  category?: unknown;
  description?: unknown;
  created_at?: unknown;
}

export function detectFinancialQuery(message: string): FinancialQuery | null {
  const text = message.toLowerCase();

  if (
    /\bbiggest\b.*\b(?:expense|spending)\b|\b(?:expense|spending)\b.*\bbiggest\b/.test(
      text,
    )
  ) {
    return "biggest-expense";
  }
  if (
    /\bbalance\b/.test(text) ||
    /\b(?:how much|what)\b.*\b(?:left|available|have)\b/.test(text)
  ) {
    return "balance";
  }
  if (
    /\b(?:total|how much)\b.*\bincome\b.*\b(?:this month|month)\b/.test(
      text,
    ) ||
    /\b(?:income|salary|earnings?)\b.*\b(?:this month|month)\b/.test(text)
  ) {
    return "monthly-income";
  }
  if (
    /\b(?:food|groceries|grocery)\b/.test(text) &&
    /\b(?:spend|spent|expense|expenses|total)\b/.test(text)
  ) {
    return "food-expenses";
  }
  if (
    /\b(?:spend|spent|spending|expense|expenses)\b/.test(text) &&
    /\b(?:this month|month)\b/.test(text)
  ) {
    return "monthly-expenses";
  }

  return null;
}

function formatAmount(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function parseAmount(value: unknown): number | null {
  const amount =
    typeof value === "number" || typeof value === "string"
      ? Number(value)
      : Number.NaN;

  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function isThisMonth(createdAt: unknown, now: Date): boolean {
  if (typeof createdAt !== "string" && !(createdAt instanceof Date)) {
    return false;
  }

  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return false;

  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth()
  );
}

async function loadTransactions(): Promise<TransactionRow[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("amount, type, category, description, created_at");

  if (error) {
    throw new Error(`Unable to load transactions: ${error.message}`);
  }

  return (data ?? []) as TransactionRow[];
}

export async function answerFinancialQuery(
  message: string,
): Promise<string> {
  const query = detectFinancialQuery(message);
  if (!query) {
    throw new Error("This financial question is not supported yet.");
  }

  if (query === "balance") {
    const balance = await getBalance();
    return `Your current balance is ${formatAmount(balance)}.`;
  }

  const transactions = await loadTransactions();
  const now = new Date();

  if (query === "biggest-expense") {
    let biggest: { amount: number; category: string; description: string } | null =
      null;

    for (const transaction of transactions) {
      if (transaction.type !== "expense") continue;
      const amount = parseAmount(transaction.amount);
      if (amount === null) {
        throw new Error("A saved transaction has an invalid amount.");
      }
      if (!biggest || amount > biggest.amount) {
        biggest = {
          amount,
          category:
            typeof transaction.category === "string"
              ? transaction.category
              : "Other",
          description:
            typeof transaction.description === "string"
              ? transaction.description
              : "",
        };
      }
    }

    if (!biggest) {
      return "You do not have any expenses yet.";
    }

    const detail = biggest.description
      ? ` for ${biggest.description}`
      : biggest.category
        ? ` in ${biggest.category}`
        : "";
    return `Your biggest expense is ${formatAmount(biggest.amount)}${detail}.`;
  }

  let total = 0;

  for (const transaction of transactions) {
    if (!isThisMonth(transaction.created_at, now)) continue;

    const amount = parseAmount(transaction.amount);
    if (amount === null) {
      throw new Error("A saved transaction has an invalid amount.");
    }

    if (query === "monthly-income" && transaction.type === "income") {
      total += amount;
    }
    if (query === "monthly-expenses" && transaction.type === "expense") {
      total += amount;
    }
    if (
      query === "food-expenses" &&
      transaction.type === "expense" &&
      typeof transaction.category === "string" &&
      transaction.category.toLowerCase() === "food"
    ) {
      total += amount;
    }
  }

  if (query === "monthly-income") {
    return `Your total income this month is ${formatAmount(total)}.`;
  }
  if (query === "food-expenses") {
    return `You spent ${formatAmount(total)} on food this month.`;
  }
  return `You spent ${formatAmount(total)} this month.`;
}
