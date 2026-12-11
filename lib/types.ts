export type CardType =
  | "text"
  | "transactions"
  | "split"
  | "iou"
  | "settlement"
  | "undo"
  | "confirm_action"
  | "summary_balance"
  | "category_breakdown"
  | "friend_balances"
  | "simplify_debts"
  | "protected_locked";

export interface ChatMessageDTO {
  id: string;
  sender: "user" | "assistant" | "system";
  content: string;
  card_type: CardType | null;
  card_payload: Record<string, unknown>;
  created_at: string;
}

export interface ProfileSummary {
  user_id: string;
  display_name: string;
  currency: string;
  currency_symbol: string;
  timezone: string;
  opening_balance_paise: number;
  onboarded: boolean;
}

export interface LedgerSummary {
  currency: string;
  currency_symbol: string;
  timezone: string;
  onboarded: boolean;
  opening_balance_paise: number;
  cash_balance_paise: number;
  receivable_paise: number;
  payable_paise: number;
  net_worth_paise: number;
  monthly_income_paise: number;
  monthly_expense_paise: number;
  category_breakdown_paise: Record<string, number>;
  friend_balances: Array<{ name: string; net_paise: number }>;
  biggest_expense: {
    amount_paise: number;
    category: string;
    description: string;
    occurred_at: string;
  } | null;
}
