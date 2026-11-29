import { supabase } from "@/lib/supabase";

export async function getOpeningBalance(): Promise<number | null> {
  const { data, error } = await supabase
    .from("profile")
    .select("opening_balance")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load your profile: ${error.message}`);
  }
  if (!data) return null;

  const openingBalance = Number(data.opening_balance);
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    throw new Error("The saved opening balance is invalid.");
  }

  return openingBalance;
}

export async function saveOpeningBalance(openingBalance: number): Promise<void> {
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    throw new Error("Opening balance must be a non-negative number.");
  }

  const { error } = await supabase.from("profile").upsert({
    id: 1,
    opening_balance: openingBalance,
  });

  if (error) {
    throw new Error(`Unable to save your opening balance: ${error.message}`);
  }
}
