from app.analytics.debt_simplify import simplify_debts
from app.nlu.rules import parse_with_rules


def test_time_token_is_not_treated_as_amount():
    res = parse_with_rules("Tea 20 at 10pm")
    assert res.intent == "transactions"
    assert len(res.transactions) == 1
    assert res.transactions[0].amount == 20.0
    assert res.transactions[0].category == "Food"


def test_multi_item_and_yesterday_wallet():
    res = parse_with_rules("Tea 20, Uber 180 yesterday from cash", timezone_name="Asia/Kolkata")
    assert res.intent == "transactions"
    assert len(res.transactions) == 2
    assert res.transactions[0].amount == 20.0
    assert res.transactions[1].amount == 180.0
    assert res.transactions[1].category == "Travel"
    assert res.transactions[1].wallet == "cash"
    assert res.transactions[0].occurred_at is not None


def test_equal_split_and_percent_split():
    eq = parse_with_rules("Dinner 1200 split with Rahul and Priya")
    assert eq.intent == "split"
    assert eq.split is not None
    assert eq.split.total_amount == 1200.0
    assert eq.split.split_mode == "equal"
    assert [p.name for p in eq.split.participants] == ["You", "Rahul", "Priya"]

    pct = parse_with_rules("Rent 10000 split 60/40 with Aman")
    assert pct.intent == "split"
    assert pct.split is not None
    assert pct.split.split_mode == "percent"
    assert pct.split.participants[0].percent == 60.0
    assert pct.split.participants[1].percent == 40.0


def test_iou_and_settle_parsing():
    iou = parse_with_rules("Lent 500 to Vikram for cab")
    assert iou.intent == "iou"
    assert iou.iou is not None
    assert iou.iou.direction == "lent"
    assert iou.iou.counterparty_name == "Vikram"
    assert iou.iou.amount == 500.0

    settle = parse_with_rules("Settled 400 with Rahul")
    assert settle.intent == "settle"
    assert settle.settle is not None
    assert settle.settle.counterparty_name == "Rahul"
    assert settle.settle.amount == 400.0


def test_debt_simplification_minimizes_transfers():
    transfers = simplify_debts({"You": 100000, "Rahul": -40000, "Priya": -60000})
    assert len(transfers) == 2
    assert sum(t["amount_paise"] for t in transfers) == 100000


def test_summary_and_open_ended_ai_qa_queries():
    summary_res = parse_with_rules("summary")
    assert summary_res.intent == "query"
    assert summary_res.query is not None
    assert summary_res.query.query_type == "insights"

    qa_res = parse_with_rules("Can I afford a 5000 trip this weekend?")
    assert qa_res.intent == "query"
    assert qa_res.query is not None
    assert qa_res.query.query_type == "assistant_qa"
