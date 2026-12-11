from decimal import Decimal
import uuid

from django.conf import settings
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Split, Transaction
from .money import allocate_equal_split, allocate_exact_split, allocate_percent_split, to_paise
from .services import (
    compute_summary,
    create_iou,
    create_split,
    record_transactions_batch,
    settle_counterparty,
    undo_last_entry,
    update_onboarding,
)
from security.tokens import issue_pin_unlock_token, verify_pin_unlock_token


class MoneyMathTests(TestCase):
    def test_equal_split_preserves_exact_sum(self):
        total = to_paise("100.00")
        shares = allocate_equal_split(total, 3, remainder_recipient_index=0)
        self.assertEqual(sum(shares), 10000)
        self.assertEqual(shares, [3334, 3333, 3333])

    def test_percent_split_largest_remainder(self):
        shares = allocate_percent_split(1000, [Decimal("33.33"), Decimal("33.33"), Decimal("33.34")])
        self.assertEqual(sum(shares), 1000)

    def test_exact_split_validation(self):
        self.assertEqual(allocate_exact_split(1000, [600, 400]), [600, 400])
        with self.assertRaises(ValueError):
            allocate_exact_split(1000, [500, 400])


class LedgerServiceTests(TestCase):
    def setUp(self):
        self.user_a = uuid.uuid4()
        self.user_b = uuid.uuid4()
        update_onboarding(
            user_id=self.user_a,
            email="a@example.com",
            display_name="User A",
            opening_balance="10000",
        )
        update_onboarding(
            user_id=self.user_b,
            email="b@example.com",
            display_name="User B",
            opening_balance="5000",
        )

    def test_idempotent_transaction_batch(self):
        key = uuid.uuid4()
        record_transactions_batch(
            user_id=self.user_a,
            items=[{"amount": 50, "type": "expense", "category": "Food", "description": "Coffee"}],
            idempotency_key=key,
        )
        record_transactions_batch(
            user_id=self.user_a,
            items=[{"amount": 50, "type": "expense", "category": "Food", "description": "Coffee"}],
            idempotency_key=key,
        )
        self.assertEqual(Transaction.objects.filter(user_id=self.user_a).count(), 1)
        summary = compute_summary(self.user_a)
        self.assertEqual(summary["cash_balance_paise"], 995000)

    def test_split_iou_settlement_and_user_isolation(self):
        # User A pays ₹1,200 dinner split with Rahul and Priya -> ₹400 each
        create_split(
            user_id=self.user_a,
            description="Dinner",
            total_amount="1200",
            category="Food",
            participants=[{"name": "You", "is_self": True}, {"name": "Rahul"}, {"name": "Priya"}],
            idempotency_key=uuid.uuid4(),
        )
        # User A also lends ₹500 to Rahul
        create_iou(
            user_id=self.user_a,
            counterparty_name="Rahul",
            direction="lent",
            amount="500",
            idempotency_key=uuid.uuid4(),
        )
        # User B has an unrelated expense
        record_transactions_batch(
            user_id=self.user_b,
            items=[{"amount": 200, "type": "expense", "category": "Fuel", "description": "Petrol"}],
        )

        summary_a = compute_summary(self.user_a)
        # Cash = 10000 - 1200 (dinner paid) - 500 (lent) = 8300
        self.assertEqual(summary_a["cash_balance_paise"], 830000)
        # Receivable = 400 (Rahul split) + 400 (Priya split) + 500 (Rahul IOU) = 1300
        self.assertEqual(summary_a["receivable_paise"], 130000)
        # Net worth = 8300 + 1300 = 9600 (10000 - 400 own dinner share)
        self.assertEqual(summary_a["net_worth_paise"], 960000)
        self.assertEqual(summary_a["monthly_expense_paise"], 40000)

        # User B unaffected
        summary_b = compute_summary(self.user_b)
        self.assertEqual(summary_b["cash_balance_paise"], 480000)

        # Rahul settles ₹600 -> closes ₹500 IOU first, then ₹100 of ₹400 split
        settle = settle_counterparty(user_id=self.user_a, counterparty_name="Rahul", amount="600")
        self.assertEqual(settle["remaining_net_paise"], 30000)
        after = compute_summary(self.user_a)
        self.assertEqual(after["cash_balance_paise"], 890000)
        self.assertEqual(after["net_worth_paise"], 960000)

    def test_undo_reverses_split_and_personal_share(self):
        split = create_split(
            user_id=self.user_a,
            description="Cab",
            total_amount="600",
            category="Travel",
            participants=[{"name": "You", "is_self": True}, {"name": "Aman"}],
        )
        undone = undo_last_entry(user_id=self.user_a)
        self.assertEqual(undone["entity_type"], "split")
        split.refresh_from_db()
        self.assertTrue(split.is_reversed)
        summary = compute_summary(self.user_a)
        self.assertEqual(summary["cash_balance_paise"], 1000000)
        self.assertEqual(summary["monthly_expense_paise"], 0)


class SecurityPinApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user_id = uuid.uuid4()
        self.headers = {
            "HTTP_X_USER_ID": str(self.user_id),
            "HTTP_X_INTERNAL_SERVICE_TOKEN": settings.INTERNAL_SERVICE_SECRET,
            "HTTP_X_USER_EMAIL": "pin@example.com",
        }

    def test_pin_lifecycle_and_lockout(self):
        res = self.client.post("/security/pin/create", {"pin": "1234"}, format="json", **self.headers)
        self.assertEqual(res.status_code, 201)
        token = res.json()["unlock_token"]
        self.assertTrue(verify_pin_unlock_token(token, self.user_id))
        self.assertFalse(verify_pin_unlock_token(token, uuid.uuid4()))

        # 5 wrong attempts lock the user out
        for _ in range(5):
            bad = self.client.post("/security/pin/verify", {"pin": "9999"}, format="json", **self.headers)
            self.assertEqual(bad.status_code, 401)

        locked = self.client.post("/security/pin/verify", {"pin": "1234"}, format="json", **self.headers)
        self.assertEqual(locked.status_code, 429)

    def test_rejects_unauthenticated_internal_calls(self):
        res = self.client.get("/ledger/summary", HTTP_X_USER_ID=str(self.user_id), HTTP_X_INTERNAL_SERVICE_TOKEN="wrong")
        self.assertEqual(res.status_code, 403)
