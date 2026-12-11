from typing import Literal
from pydantic import BaseModel, Field


IntentType = Literal[
    "transactions",
    "split",
    "iou",
    "settle",
    "undo",
    "edit_last",
    "query",
    "unknown",
]


class ParsedItem(BaseModel):
    amount: float = Field(gt=0)
    type: Literal["income", "expense"] = "expense"
    category: str = "Other"
    description: str = ""
    wallet: str | None = None
    occurred_at: str | None = None


class SplitParticipantInput(BaseModel):
    name: str
    is_self: bool = False
    percent: float | None = None
    amount: float | None = None


class SplitPayload(BaseModel):
    description: str = "Shared expense"
    total_amount: float = Field(gt=0)
    category: str = "Other"
    split_mode: Literal["equal", "exact", "percent"] = "equal"
    payer_name: str = "self"
    participants: list[SplitParticipantInput] = Field(default_factory=list)
    wallet: str | None = None
    occurred_at: str | None = None


class IouPayload(BaseModel):
    counterparty_name: str
    direction: Literal["lent", "borrowed"]
    amount: float = Field(gt=0)
    note: str = ""


class SettlePayload(BaseModel):
    counterparty_name: str
    amount: float | None = Field(default=None, gt=0)
    direction: Literal["received", "paid"] | None = None


class EditPayload(BaseModel):
    amount: float | None = Field(default=None, gt=0)
    category: str | None = None
    description: str | None = None


class QueryPayload(BaseModel):
    query_type: Literal[
        "balance",
        "net_worth",
        "monthly_expense",
        "monthly_income",
        "category_expense",
        "compare_categories",
        "biggest_expense",
        "friend_balances",
        "simplify_debts",
        "insights",
        "assistant_qa",
    ]
    category: str | None = None
    compare_categories: list[str] = Field(default_factory=list)
    target_person: str | None = None
    question: str | None = None


class NluParseRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    timezone: str = "Asia/Kolkata"
    allow_llm_fallback: bool = True


class NluParseResponse(BaseModel):
    intent: IntentType
    confidence: float = Field(ge=0.0, le=1.0)
    needs_confirmation: bool = False
    confirmation_prompt: str | None = None
    source: Literal["rules", "gemini"] = "rules"
    transactions: list[ParsedItem] = Field(default_factory=list)
    split: SplitPayload | None = None
    iou: IouPayload | None = None
    settle: SettlePayload | None = None
    edit: EditPayload | None = None
    query: QueryPayload | None = None
