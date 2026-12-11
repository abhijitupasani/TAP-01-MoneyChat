from datetime import datetime, timedelta
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .schemas import (
    EditPayload,
    IouPayload,
    NluParseResponse,
    ParsedItem,
    QueryPayload,
    SettlePayload,
    SplitParticipantInput,
    SplitPayload,
)

CATEGORY_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Salary", re.compile(r"\b(?:salary|payroll|stipend|bonus|freelance)\b", re.I)),
    (
        "Food",
        re.compile(
            r"\b(?:tea|chai|coffee|food|breakfast|lunch|dinner|snack|snacks|grocer(?:y|ies)|pizza|burger|biryani|swiggy|zomato|cafe|restaurant|drink|drinks)\b",
            re.I,
        ),
    ),
    ("Fuel", re.compile(r"\b(?:petrol|diesel|fuel|cng|ev\s*charge)\b", re.I)),
    (
        "Travel",
        re.compile(
            r"\b(?:uber|ola|rapido|auto|rickshaw|cab|taxi|metro|bus|train|flight|ticket|trip|toll|parking|travel)\b",
            re.I,
        ),
    ),
    ("Rent", re.compile(r"\b(?:rent|flat|pg|hostel|maintenance|deposit)\b", re.I)),
    ("Bills", re.compile(r"\b(?:electricity|water|wifi|internet|broadband|recharge|mobile|gas|bill|bills|emi)\b", re.I)),
    ("Education", re.compile(r"\b(?:school|college|tuition|education|course|books?|fees?)\b", re.I)),
    ("Shopping", re.compile(r"\b(?:amazon|flipkart|myntra|shopping|clothes|shoes|shirt|jeans|electronics)\b", re.I)),
    ("Health", re.compile(r"\b(?:medicine|pharmacy|doctor|hospital|clinic|gym|health|medical)\b", re.I)),
    ("Entertainment", re.compile(r"\b(?:movie|netflix|spotify|concert|game|gaming|party|outing)\b", re.I)),
]

INCOME_PATTERN = re.compile(r"\b(?:salary|received|income|credited|earned|refund|cashback|stipend|bonus)\b", re.I)
TIME_TOKEN_PATTERN = re.compile(r"\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b", re.I)
QUANTITY_WORD_PATTERN = re.compile(r"\b(\d+)\s*(?:x|pcs?|pieces?|plates?|cups?|bottles?|tickets?)\b", re.I)
AMOUNT_PATTERN = re.compile(r"(?:₹|rs\.?|inr|\$)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)", re.I)
WALLET_PATTERN = re.compile(r"\b(?:from|via|using|on|by)\s+(cash|upi|card|bank|credit\s*card|debit\s*card|gpay|phonepe|paytm)\b", re.I)


def _get_zone(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        return ZoneInfo("Asia/Kolkata")


def detect_category(text: str) -> str:
    for category, pattern in CATEGORY_PATTERNS:
        if pattern.search(text):
            return category
    return "Other"


def extract_wallet(text: str) -> tuple[str | None, str]:
    match = WALLET_PATTERN.search(text)
    if not match:
        return None, text
    raw = match.group(1).lower()
    if raw in {"upi", "gpay", "phonepe", "paytm"}:
        wallet = "upi"
    elif "card" in raw:
        wallet = "card"
    elif raw == "cash":
        wallet = "cash"
    else:
        wallet = "bank"
    cleaned = (text[: match.start()] + " " + text[match.end() :]).strip()
    return wallet, re.sub(r"\s+", " ", cleaned)


def extract_relative_date(text: str, tz_name: str) -> tuple[str | None, str]:
    tz = _get_zone(tz_name)
    now_local = datetime.now(tz)

    if re.search(r"\byesterday\b", text, re.I):
        target = (now_local - timedelta(days=1)).isoformat()
        cleaned = re.sub(r"\byesterday\b", "", text, flags=re.I).strip()
        return target, re.sub(r"\s+", " ", cleaned)

    if re.search(r"\bday before yesterday\b", text, re.I):
        target = (now_local - timedelta(days=2)).isoformat()
        cleaned = re.sub(r"\bday before yesterday\b", "", text, flags=re.I).strip()
        return target, re.sub(r"\s+", " ", cleaned)

    if re.search(r"\btoday\b", text, re.I):
        cleaned = re.sub(r"\btoday\b", "", text, flags=re.I).strip()
        return now_local.isoformat(), re.sub(r"\s+", " ", cleaned)

    return None, text


def _extract_amounts(text: str) -> list[tuple[float, int, int]]:
    masked = TIME_TOKEN_PATTERN.sub(lambda m: " " * len(m.group(0)), text)
    masked = QUANTITY_WORD_PATTERN.sub(lambda m: " " * len(m.group(0)), masked)
    results: list[tuple[float, int, int]] = []
    for m in AMOUNT_PATTERN.finditer(masked):
        val = float(m.group(1).replace(",", ""))
        if val > 0:
            results.append((val, m.start(), m.end()))
    return results


def _parse_names_list(raw: str) -> list[str]:
    cleaned = re.sub(r"\b(?:equally|equal|evenly)\b", "", raw, flags=re.I)
    parts = re.split(r"\s*(?:,|&|\band\b|\bwith\b)\s*", cleaned, flags=re.I)
    names: list[str] = []
    for part in parts:
        token = part.strip(" .!?")
        if not token:
            continue
        if token.lower() in {"me", "myself", "i", "you"}:
            continue
        # Stop trailing clauses like "paid by ..." or "yesterday"
        token = re.split(r"\b(?:paid|yesterday|today|from|via|on)\b", token, maxsplit=1, flags=re.I)[0].strip()
        if token:
            names.append(token.title())
    return list(dict.fromkeys(names))


def parse_with_rules(message: str, timezone_name: str = "Asia/Kolkata") -> NluParseResponse:
    text = message.strip()
    lower = text.lower()

    # 1. Undo / Delete Last
    if re.match(r"^(?:undo|revert|cancel last|delete last)(?:\s+(?:last|entry|transaction|split|iou))?[.!?]*$", lower):
        return NluParseResponse(intent="undo", confidence=0.99)

    # 2. Edit Last
    edit_match = re.match(
        r"^(?:change|edit|update|make)\s+(?:last|previous)\s+(?:expense|income|transaction|entry)?\s*(?:amount\s*)?(?:to\s+)?(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)?$",
        lower,
    )
    if edit_match and edit_match.group(1):
        return NluParseResponse(
            intent="edit_last",
            confidence=0.92,
            edit=EditPayload(amount=float(edit_match.group(1))),
        )

    cat_edit_match = re.match(r"^(?:move|change|recategorize)\s+(?:last|previous)\s+(?:to|as)\s+([a-z]+)$", lower)
    if cat_edit_match:
        return NluParseResponse(
            intent="edit_last",
            confidence=0.9,
            edit=EditPayload(category=cat_edit_match.group(1).title()),
        )

    # 3. Financial Queries & Insights
    if re.search(r"\b(?:who\s+owes\s+me|who\s+do\s+i\s+owe|friend\s+balances?|pending\s+splits?|ious?)\b", lower):
        return NluParseResponse(
            intent="query",
            confidence=0.96,
            query=QueryPayload(query_type="friend_balances"),
        )

    if re.search(r"\b(?:simplify|settle\s+plan|minimum\s+transfers?)\b", lower):
        return NluParseResponse(
            intent="query",
            confidence=0.95,
            query=QueryPayload(query_type="simplify_debts"),
        )

    if re.search(r"\b(?:true\s+balance|net\s+worth|after\s+splits?|net\s+balance)\b", lower):
        return NluParseResponse(
            intent="query",
            confidence=0.95,
            query=QueryPayload(query_type="net_worth"),
        )

    if re.search(r"\b(?:insight|insights|weekly\s+check|spending\s+alert|anomal(?:y|ies))\b", lower):
        return NluParseResponse(
            intent="query",
            confidence=0.94,
            query=QueryPayload(query_type="insights"),
        )

    if re.search(r"\bbiggest\b.*\b(?:expense|spend|spending)\b|\bhighest\b.*\b(?:expense|spend)\b", lower):
        return NluParseResponse(
            intent="query",
            confidence=0.95,
            query=QueryPayload(query_type="biggest_expense"),
        )

    compare_match = re.search(r"\bcompare\s+([a-z]+)\s+(?:vs|and|versus)\s+([a-z]+)\b", lower)
    if compare_match:
        return NluParseResponse(
            intent="query",
            confidence=0.93,
            query=QueryPayload(
                query_type="compare_categories",
                compare_categories=[compare_match.group(1).title(), compare_match.group(2).title()],
            ),
        )

    if re.search(r"\b(?:balance|how\s+much\s+(?:do\s+i\s+have|is\s+left|left|available))\b", lower) and not re.search(
        r"\b(?:spent|spend|split)\b", lower
    ):
        return NluParseResponse(
            intent="query",
            confidence=0.95,
            query=QueryPayload(query_type="balance"),
        )

    if re.search(r"\b(?:income|salary|earned|earnings?)\b", lower) and re.search(
        r"\b(?:what|how\s+much|total|show|this\s+month|month)\b", lower
    ):
        return NluParseResponse(
            intent="query",
            confidence=0.94,
            query=QueryPayload(query_type="monthly_income"),
        )

    cat_query_match = re.search(
        r"\b(?:how\s+much|what|total|show)\b.*\b(?:spend|spent|spending|expense|expenses)\b.*\b(?:on|for|in)\s+([a-z]+)\b",
        lower,
    )
    if cat_query_match:
        raw_cat = cat_query_match.group(1)
        if raw_cat not in {"this", "month", "today", "yesterday", "week"}:
            mapped = detect_category(raw_cat)
            chosen_cat = mapped if mapped != "Other" else raw_cat.title()
            return NluParseResponse(
                intent="query",
                confidence=0.93,
                query=QueryPayload(query_type="category_expense", category=chosen_cat),
            )

    if re.match(r"^(?:hi|hello|hey|help|commands?|what can you do)[.!?]*$", lower):
        return NluParseResponse(
            intent="unknown",
            confidence=0.95,
            needs_confirmation=False,
            confirmation_prompt=(
                "You can log expenses ('Tea 20, Auto 80'), split bills ('Dinner 1200 split with Rahul and Priya'), "
                "track IOUs ('Lent 500 to Vikram'), settle ('Settled 400 with Rahul'), undo ('Undo'), "
                "or ask anything ('Summary', 'Who owes me?', 'Am I overspending this month?')."
            ),
        )

    if re.search(r"\b(?:how\s+much|what|show|summary|report|total)\b.*\b(?:spend|spent|spending|expenses?|summary)\b", lower) or re.match(
        r"^(?:my\s+)?(?:summary|overview|report|stats|analytics|spending\s+summary|monthly\s+summary)[.!?]*$",
        lower,
    ):
        return NluParseResponse(
            intent="query",
            confidence=0.93,
            query=QueryPayload(query_type="insights"),
        )

    # Open-ended conversational finance questions -> handled by AI Q&A (PIN-protected)
    if re.search(r"^(?:why|can\s+i|should\s+i|how\s+am\s+i|how\s+much|what|tell\s+me|explain|analy[sz]e|give\s+me|advise|advice)\b", lower) or lower.endswith("?"):
        if not _extract_amounts(text) or re.search(r"\b(?:afford|budget|spend|spending|save|saving|owe|owed|split|splits)\b", lower):
            return NluParseResponse(
                intent="query",
                confidence=0.82,
                query=QueryPayload(query_type="assistant_qa", question=text),
            )

    # 4. Settlements
    settle_match = re.search(
        r"\bsettled\s+(?:(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)\s+)?(?:with\s+)?([a-z][a-z\s]{1,25})$",
        lower,
    )
    if settle_match:
        amt = float(settle_match.group(1)) if settle_match.group(1) else None
        person = settle_match.group(2).strip().title()
        return NluParseResponse(
            intent="settle",
            confidence=0.94,
            settle=SettlePayload(counterparty_name=person, amount=amt),
        )

    paid_back_match = re.search(
        r"^([a-z]+)\s+paid\s+(?:me\s+)?back\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)",
        lower,
    )
    if paid_back_match:
        return NluParseResponse(
            intent="settle",
            confidence=0.94,
            settle=SettlePayload(
                counterparty_name=paid_back_match.group(1).title(),
                amount=float(paid_back_match.group(2)),
                direction="received",
            ),
        )

    paid_friend_back = re.search(
        r"^(?:i\s+)?paid\s+back\s+([a-z]+)\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)",
        lower,
    )
    if paid_friend_back:
        return NluParseResponse(
            intent="settle",
            confidence=0.94,
            settle=SettlePayload(
                counterparty_name=paid_friend_back.group(1).title(),
                amount=float(paid_friend_back.group(2)),
                direction="paid",
            ),
        )

    # 5. IOUs ("Lent 500 to Vikram", "Borrowed 1200 from Neha", "Rahul owes me 400")
    lent_match = re.search(
        r"\blent\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)\s+to\s+([a-z]+)(?:\s+(?:for\s+)?(.+))?$",
        lower,
    ) or re.search(
        r"\blent\s+([a-z]+)\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)(?:\s+(?:for\s+)?(.+))?$",
        lower,
    )
    if lent_match:
        g1, g2, g3 = lent_match.group(1), lent_match.group(2), lent_match.group(3) or ""
        if g1.replace(".", "", 1).isdigit():
            amt, person = float(g1), g2.title()
        else:
            person, amt = g1.title(), float(g2)
        return NluParseResponse(
            intent="iou",
            confidence=0.95,
            iou=IouPayload(counterparty_name=person, direction="lent", amount=amt, note=g3.strip()),
        )

    borrowed_match = re.search(
        r"\bborrowed\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)\s+from\s+([a-z]+)(?:\s+(?:for\s+)?(.+))?$",
        lower,
    )
    if borrowed_match:
        return NluParseResponse(
            intent="iou",
            confidence=0.95,
            iou=IouPayload(
                counterparty_name=borrowed_match.group(2).title(),
                direction="borrowed",
                amount=float(borrowed_match.group(1)),
                note=(borrowed_match.group(3) or "").strip(),
            ),
        )

    owes_me = re.search(r"^([a-z]+)\s+owes\s+me\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)", lower)
    if owes_me:
        return NluParseResponse(
            intent="iou",
            confidence=0.94,
            iou=IouPayload(counterparty_name=owes_me.group(1).title(), direction="lent", amount=float(owes_me.group(2))),
        )

    i_owe = re.search(r"^i\s+owe\s+([a-z]+)\s+(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)", lower)
    if i_owe:
        return NluParseResponse(
            intent="iou",
            confidence=0.94,
            iou=IouPayload(counterparty_name=i_owe.group(1).title(), direction="borrowed", amount=float(i_owe.group(2))),
        )

    # 6. Smart Splits
    if re.search(r"\bsplit\b", lower):
        occurred_at, text_no_date = extract_relative_date(text, timezone_name)
        wallet, cleaned_text = extract_wallet(text_no_date)

        # Detect percentage pattern like "60/40" or "60-40"
        pct_match = re.search(r"\b(\d{1,3})\s*[/\-]\s*(\d{1,3})\b", cleaned_text)
        text_for_amounts = cleaned_text
        if pct_match:
            text_for_amounts = cleaned_text[: pct_match.start()] + " " + cleaned_text[pct_match.end() :]

        amounts = _extract_amounts(text_for_amounts)
        if not amounts:
            return NluParseResponse(
                intent="split",
                confidence=0.45,
                needs_confirmation=True,
                confirmation_prompt="I spotted a split, but couldn't find the total amount. Try: 'Dinner 1200 split with Rahul and Priya'.",
            )

        total_amount, amt_start, amt_end = amounts[0]
        payer_match = re.search(r"\bpaid\s+by\s+([a-z]+)\b", cleaned_text, re.I)
        payer_name = payer_match.group(1).title() if payer_match else "self"

        # Friends typically follow "with ..." or "between ..."
        with_match = re.search(r"\bsplit\b.*?\b(?:with|between)\s+(.+)$", cleaned_text, re.I)
        friends = _parse_names_list(with_match.group(1)) if with_match else []

        if payer_name != "self" and payer_name.lower() not in {"me", "i", "you"} and payer_name not in friends:
            friends.insert(0, payer_name)

        if not friends:
            return NluParseResponse(
                intent="split",
                confidence=0.5,
                needs_confirmation=True,
                confirmation_prompt=f"Who are you splitting ₹{total_amount:g} with? Example: 'Dinner {total_amount:g} split with Rahul'.",
            )

        # Build description from text before "split" excluding amount
        before_split = re.split(r"\bsplit\b", text_for_amounts, maxsplit=1, flags=re.I)[0]
        desc = re.sub(r"(?:₹|rs\.?|inr|\$)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?", "", before_split, count=1, flags=re.I)
        desc = re.sub(r"\bpaid\s+by\s+[a-z]+\b", "", desc, flags=re.I)
        desc = re.sub(r"\s+", " ", desc).strip(" -:,.") or "Shared expense"
        category = detect_category(desc)

        if pct_match and len(friends) == 1:
            p1, p2 = float(pct_match.group(1)), float(pct_match.group(2))
            if abs((p1 + p2) - 100.0) <= 0.01:
                participants = [
                    SplitParticipantInput(name="You", is_self=True, percent=p1),
                    SplitParticipantInput(name=friends[0], is_self=False, percent=p2),
                ]
                return NluParseResponse(
                    intent="split",
                    confidence=0.93,
                    split=SplitPayload(
                        description=desc,
                        total_amount=total_amount,
                        category=category,
                        split_mode="percent",
                        payer_name=payer_name,
                        participants=participants,
                        wallet=wallet,
                        occurred_at=occurred_at,
                    ),
                )

        participants = [SplitParticipantInput(name="You", is_self=True)] + [
            SplitParticipantInput(name=f, is_self=False) for f in friends
        ]
        return NluParseResponse(
            intent="split",
            confidence=0.94,
            split=SplitPayload(
                description=desc,
                total_amount=total_amount,
                category=category,
                split_mode="equal",
                payer_name=payer_name,
                participants=participants,
                wallet=wallet,
                occurred_at=occurred_at,
            ),
        )

    # 7. Single or Multi-Item Transactions ("Tea 20, Auto 80, Lunch 250 yesterday from cash")
    occurred_at, text_no_date = extract_relative_date(text, timezone_name)
    global_wallet, cleaned_global = extract_wallet(text_no_date)

    clauses = [c.strip() for c in re.split(r"\s*(?:,|;|\n|\band\b)\s*", cleaned_global, flags=re.I) if c.strip()]
    items: list[ParsedItem] = []
    ambiguous = False

    for clause in clauses:
        clause_wallet, clause_text = extract_wallet(clause)
        amounts = _extract_amounts(clause_text)
        if not amounts:
            continue

        if len(amounts) > 1:
            # Ambiguous clause like "paid 200 or 300" -> ask confirmation
            ambiguous = True

        amount, start, end = amounts[-1]
        desc = (clause_text[:start] + " " + clause_text[end:]).strip(" -:,.")
        desc = re.sub(r"\b(?:for|spent|paid|rs|inr)\b", " ", desc, flags=re.I)
        desc = re.sub(r"\s+", " ", desc).strip()
        tx_type = "income" if INCOME_PATTERN.search(clause_text) else "expense"
        category = "Salary" if tx_type == "income" and re.search(r"\bsalary\b", clause_text, re.I) else detect_category(desc or clause_text)

        items.append(
            ParsedItem(
                amount=amount,
                type=tx_type,
                category=category,
                description=desc or category,
                wallet=clause_wallet or global_wallet,
                occurred_at=occurred_at,
            )
        )

    if items:
        return NluParseResponse(
            intent="transactions",
            confidence=0.65 if ambiguous else 0.94,
            needs_confirmation=ambiguous,
            confirmation_prompt=(
                f"I found multiple numbers in '{text}'. Confirm saving {len(items)} item(s)?"
                if ambiguous
                else None
            ),
            transactions=items,
        )

    return NluParseResponse(
        intent="unknown",
        confidence=0.2,
        needs_confirmation=True,
        confirmation_prompt="Try something like 'Tea 20', 'Dinner 1200 split with Rahul', 'Lent 500 to Vikram', or 'What's my balance?'.",
    )
