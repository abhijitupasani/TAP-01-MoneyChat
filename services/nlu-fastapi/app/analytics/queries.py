from .debt_simplify import simplify_debts
from ..nlu.gemini_client import answer_with_gemini
from ..nlu.schemas import QueryPayload


def fmt_paise(paise: int, symbol: str = "₹") -> str:
    sign = "-" if paise < 0 else ""
    abs_val = abs(paise)
    rupees = abs_val / 100
    if abs_val % 100 == 0:
        return f"{sign}{symbol}{int(rupees):,}"
    return f"{sign}{symbol}{rupees:,.2f}"


async def answer_query(query: QueryPayload, summary: dict) -> dict:
    sym = summary.get("currency_symbol", "₹")
    qtype = query.query_type

    if qtype == "balance":
        cash = summary.get("cash_balance_paise", 0)
        net = summary.get("net_worth_paise", cash)
        return {
            "reply": f"Your wallet balance is {fmt_paise(cash, sym)} (true net worth after splits/IOUs: {fmt_paise(net, sym)}).",
            "card_type": "summary_balance",
            "card_payload": {
                "cash_balance_paise": cash,
                "net_worth_paise": net,
                "receivable_paise": summary.get("receivable_paise", 0),
                "payable_paise": summary.get("payable_paise", 0),
                "currency_symbol": sym,
            },
        }

    if qtype == "net_worth":
        cash = summary.get("cash_balance_paise", 0)
        rec = summary.get("receivable_paise", 0)
        pay = summary.get("payable_paise", 0)
        net = summary.get("net_worth_paise", 0)
        return {
            "reply": f"Your true balance after pending splits/IOUs is {fmt_paise(net, sym)}.",
            "card_type": "summary_balance",
            "card_payload": {
                "cash_balance_paise": cash,
                "net_worth_paise": net,
                "receivable_paise": rec,
                "payable_paise": pay,
                "currency_symbol": sym,
            },
        }

    if qtype == "monthly_income":
        inc = summary.get("monthly_income_paise", 0)
        return {
            "reply": f"Your total income this month is {fmt_paise(inc, sym)}.",
            "card_type": "text",
            "card_payload": {},
        }

    if qtype == "biggest_expense":
        biggest = summary.get("biggest_expense")
        if not biggest:
            return {"reply": "You haven't recorded any expenses yet.", "card_type": "text", "card_payload": {}}
        detail = biggest.get("description") or biggest.get("category") or "Other"
        return {
            "reply": f"Your biggest expense is {fmt_paise(biggest['amount_paise'], sym)} for {detail} ({biggest['category']}).",
            "card_type": "text",
            "card_payload": {},
        }

    if qtype == "category_expense":
        cat = (query.category or "Other").title()
        breakdown = summary.get("category_breakdown_paise", {})
        matched_key = next((k for k in breakdown if k.lower() == cat.lower()), cat)
        amt = breakdown.get(matched_key, 0)
        return {
            "reply": f"You spent {fmt_paise(amt, sym)} on {matched_key} this month.",
            "card_type": "category_breakdown",
            "card_payload": {
                "currency_symbol": sym,
                "total_paise": summary.get("monthly_expense_paise", 0),
                "categories": breakdown,
                "highlight": matched_key,
            },
        }

    if qtype == "compare_categories":
        breakdown = summary.get("category_breakdown_paise", {})
        c1, c2 = (query.compare_categories + ["Food", "Travel"])[:2]
        v1 = next((v for k, v in breakdown.items() if k.lower() == c1.lower()), 0)
        v2 = next((v for k, v in breakdown.items() if k.lower() == c2.lower()), 0)
        return {
            "reply": f"This month: {c1} is {fmt_paise(v1, sym)} vs {c2} at {fmt_paise(v2, sym)}.",
            "card_type": "category_breakdown",
            "card_payload": {
                "currency_symbol": sym,
                "total_paise": v1 + v2,
                "categories": {c1: v1, c2: v2},
            },
        }

    if qtype == "friend_balances":
        friends = summary.get("friend_balances", [])
        if not friends:
            return {
                "reply": "All settled up! No pending splits or IOUs with anyone right now.",
                "card_type": "friend_balances",
                "card_payload": {"currency_symbol": sym, "friends": []},
            }
        owed_to_you = sum(f["net_paise"] for f in friends if f["net_paise"] > 0)
        you_owe = sum(-f["net_paise"] for f in friends if f["net_paise"] < 0)
        return {
            "reply": f"Pending balances: friends owe you {fmt_paise(owed_to_you, sym)}, and you owe {fmt_paise(you_owe, sym)}.",
            "card_type": "friend_balances",
            "card_payload": {"currency_symbol": sym, "friends": friends},
        }

    if qtype == "simplify_debts":
        friends = summary.get("friend_balances", [])
        # Build participant net map including "You"
        net_map: dict[str, int] = {"You": 0}
        for f in friends:
            # f["net_paise"] > 0 means friend owes You (so friend is -net, You is +net)
            net_map[f["name"]] = -f["net_paise"]
            net_map["You"] += f["net_paise"]
        transfers = simplify_debts(net_map)
        if not transfers:
            return {"reply": "Everything is already settled—zero transfers needed!", "card_type": "text", "card_payload": {}}
        return {
            "reply": f"Simplified to {len(transfers)} transfer(s) to settle everything:",
            "card_type": "simplify_debts",
            "card_payload": {"currency_symbol": sym, "transfers": transfers},
        }

    if qtype == "insights":
        last_7 = summary.get("last_7_days_expense_paise", 0)
        prev_7 = summary.get("prev_7_days_expense_paise", 0)
        breakdown = summary.get("category_breakdown_paise", {})
        top_cat = next(iter(breakdown.items()), None)
        parts = [f"Last 7 days spend: {fmt_paise(last_7, sym)}."]
        if prev_7 > 0:
            diff_pct = round(((last_7 - prev_7) / prev_7) * 100)
            direction = "up" if diff_pct > 0 else "down"
            parts.append(f"That's {abs(diff_pct)}% {direction} vs the prior 7 days ({fmt_paise(prev_7, sym)}).")
        if top_cat:
            parts.append(f"Top category this month: {top_cat[0]} ({fmt_paise(top_cat[1], sym)}).")
        return {
            "reply": " ".join(parts),
            "card_type": "category_breakdown",
            "card_payload": {
                "currency_symbol": sym,
                "total_paise": summary.get("monthly_expense_paise", 0),
                "categories": breakdown,
            },
        }

    if qtype == "assistant_qa":
        question = (query.question or "").strip()
        if question:
            ai_reply = await answer_with_gemini(question, summary)
            if ai_reply:
                return {
                    "reply": ai_reply,
                    "card_type": "text",
                    "card_payload": {},
                }
        # Deterministic fallback if GEMINI_API_KEY is unset or unavailable
        cash = summary.get("cash_balance_paise", 0)
        net = summary.get("net_worth_paise", cash)
        exp = summary.get("monthly_expense_paise", 0)
        inc = summary.get("monthly_income_paise", 0)
        return {
            "reply": (
                f"Here's your snapshot: Wallet {fmt_paise(cash, sym)}, Net Worth {fmt_paise(net, sym)}, "
                f"Month Spend {fmt_paise(exp, sym)}, Month Income {fmt_paise(inc, sym)}."
            ),
            "card_type": "category_breakdown",
            "card_payload": {
                "currency_symbol": sym,
                "total_paise": exp,
                "categories": summary.get("category_breakdown_paise", {}),
            },
        }

    # monthly_expense default
    exp = summary.get("monthly_expense_paise", 0)
    breakdown = summary.get("category_breakdown_paise", {})
    return {
        "reply": f"You spent {fmt_paise(exp, sym)} this month across {len(breakdown)} categories.",
        "card_type": "category_breakdown",
        "card_payload": {
            "currency_symbol": sym,
            "total_paise": exp,
            "categories": breakdown,
        },
    }
