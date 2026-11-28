export type TransactionType = "income" | "expense";

export type TransactionCategory =
  | "Food"
  | "Fuel"
  | "Education"
  | "Salary"
  | "Other";

export interface ParsedTransaction {
  amount: number;
  type: TransactionType;
  category: TransactionCategory;
  description: string;
}

export function parseTransaction(input: string): ParsedTransaction {
  const amountPattern = /\d+(?:,\d{3})*(?:\.\d+)?/g;
  let match: RegExpExecArray | null;
  let lastAmountMatch: RegExpExecArray | null = null;

  while ((match = amountPattern.exec(input)) !== null) {
    lastAmountMatch = match;
  }

  if (!lastAmountMatch) {
    throw new Error("No amount found in transaction text.");
  }

  const amount = Number(lastAmountMatch[0].replace(/,/g, ""));
  if (!Number.isFinite(amount)) {
    throw new Error("Transaction amount must be a finite number.");
  }

  const description = (
    input.slice(0, lastAmountMatch.index) +
    input.slice(lastAmountMatch.index + lastAmountMatch[0].length)
  )
    .replace(/\s+/g, " ")
    .trim();
  const normalizedDescription = description.toLowerCase();

  const type: TransactionType =
    /\b(?:salary|received|income|credited)\b/i.test(description)
      ? "income"
      : "expense";

  let category: TransactionCategory = "Other";
  if (/\bsalary\b/i.test(normalizedDescription)) {
    category = "Salary";
  } else if (
    /\b(?:tea|coffee|food|breakfast|lunch|dinner|snack|groceries?)\b/i.test(
      normalizedDescription,
    )
  ) {
    category = "Food";
  } else if (/\b(?:petrol|diesel|fuel)\b/i.test(normalizedDescription)) {
    category = "Fuel";
  } else if (
    /\b(?:school|college|tuition|education|fees?)\b/i.test(
      normalizedDescription,
    )
  ) {
    category = "Education";
  }

  return { amount, type, category, description };
}
