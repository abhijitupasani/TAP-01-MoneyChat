import { supabase } from "@/lib/supabase";

export interface TransactionInput {
  amount: number;
  type: string;
  category: string;
  description: string;
}

export type SaveTransactionResult =
  | { success: true }
  | { success: false; error: string };

export async function saveTransaction(
  transaction: TransactionInput,
): Promise<SaveTransactionResult> {
  try {
    const { error } = await supabase.from("transactions").insert({
      amount: transaction.amount,
      type: transaction.type,
      category: transaction.category,
      description: transaction.description,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
