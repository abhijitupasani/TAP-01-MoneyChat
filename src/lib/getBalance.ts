import { supabase } from "@/lib/supabase";
import { getOpeningBalance } from "@/src/lib/profile";

export async function getBalance(): Promise<number> {
  const openingBalance = await getOpeningBalance();
  if (openingBalance === null) {
    throw new Error("Opening balance has not been configured.");
  }

  const { data, error } = await supabase
    .from("transactions")
    .select("amount, type");

  if (error) {
    throw new Error(`Unable to load balance: ${error.message}`);
  }

  let balance = openingBalance;
  for (const transaction of data ?? []) {
    if (
      typeof transaction !== "object" ||
      transaction === null ||
      !("amount" in transaction) ||
      !("type" in transaction)
    ) {
      throw new Error("A saved transaction has invalid balance data.");
    }

    const amount =
      typeof transaction.amount === "number" ||
      typeof transaction.amount === "string"
        ? Number(transaction.amount)
        : Number.NaN;

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("A saved transaction has an invalid amount.");
    }

    if (transaction.type === "income") {
      balance += amount;
    } else if (transaction.type === "expense") {
      balance -= amount;
    } else {
      throw new Error("A saved transaction has an invalid type.");
    }
  }

  return balance;
}
