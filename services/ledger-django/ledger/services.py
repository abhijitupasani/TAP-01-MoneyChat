from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
import secrets
import uuid
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from .models import (
    AuditLog,
    Contact,
    IOU,
    Profile,
    Settlement,
    Split,
    SplitParticipant,
    Transaction,
    Wallet,
)
from .money import allocate_equal_split, allocate_exact_split, allocate_percent_split, to_paise


def _get_zone(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        return ZoneInfo("Asia/Kolkata")


def ensure_profile(user_id: uuid.UUID, email: str = "", display_name: str = "") -> Profile:
    profile, created = Profile.objects.get_or_create(
        user_id=user_id,
        defaults={
            "email": email,
            "display_name": display_name or (email.split("@")[0] if email else "MoneyChat User"),
        },
    )
    if created:
        Wallet.objects.get_or_create(
            user_id=user_id,
            name="Main",
            defaults={"kind": "bank", "opening_balance_paise": 0, "is_default": True},
        )
    return profile


def _resolve_wallet(user_id: uuid.UUID, wallet_hint: str | None) -> Wallet | None:
    if wallet_hint:
        match = Wallet.objects.filter(user_id=user_id, name__iexact=wallet_hint.strip()).first()
        if match:
            return match
        kind = wallet_hint.strip().lower()
        if kind in {"cash", "bank", "upi", "card"}:
            kind_match = Wallet.objects.filter(user_id=user_id, kind=kind).first()
            if kind_match:
                return kind_match
            return Wallet.objects.create(
                user_id=user_id,
                name=wallet_hint.strip().title(),
                kind=kind,
                is_default=False,
            )
    return Wallet.objects.filter(user_id=user_id, is_default=True).first() or Wallet.objects.filter(user_id=user_id).first()


def _get_or_create_contact(owner_user_id: uuid.UUID, name: str) -> Contact:
    clean_name = name.strip()
    existing = Contact.objects.filter(owner_user_id=owner_user_id, name__iexact=clean_name).first()
    if existing:
        return existing
    return Contact.objects.create(owner_user_id=owner_user_id, name=clean_name)


def _parse_occurred_at(raw_iso: str | None) -> datetime:
    if not raw_iso:
        return timezone.now()
    dt = datetime.fromisoformat(raw_iso.replace("Z", "+00:00"))
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.utc)
    return dt


@transaction.atomic
def update_onboarding(
    *,
    user_id: uuid.UUID,
    email: str,
    display_name: str,
    opening_balance: Decimal | int | str,
    currency: str = "INR",
    currency_symbol: str = "₹",
    timezone_name: str = "Asia/Kolkata",
) -> Profile:
    profile = ensure_profile(user_id, email=email, display_name=display_name)
    opening_paise = to_paise(opening_balance)
    if opening_paise < 0:
        raise ValueError("Opening balance cannot be negative.")

    _ = _get_zone(timezone_name)
    profile.opening_balance_paise = opening_paise
    profile.currency = currency.upper()[:8]
    profile.currency_symbol = currency_symbol[:4] or "₹"
    profile.timezone = timezone_name
    if display_name:
        profile.display_name = display_name
    profile.onboarded = True
    profile.updated_at = timezone.now()
    profile.save()

    AuditLog.objects.create(
        user_id=user_id,
        action="onboarding_updated",
        entity_type="profile",
        entity_id=user_id,
        metadata={"opening_balance_paise": opening_paise, "currency": profile.currency, "timezone": profile.timezone},
    )
    return profile


@transaction.atomic
def record_transactions_batch(
    *,
    user_id: uuid.UUID,
    items: list[dict],
    idempotency_key: uuid.UUID | None = None,
) -> list[Transaction]:
    ensure_profile(user_id)

    if idempotency_key:
        existing = list(Transaction.objects.filter(user_id=user_id, idempotency_key=idempotency_key).order_by("created_at"))
        if existing:
            return existing

    created: list[Transaction] = []
    for index, item in enumerate(items):
        amount_paise = to_paise(item["amount"])
        if amount_paise <= 0:
            raise ValueError("Transaction amount must be positive.")

        tx_type = item.get("type", "expense")
        if tx_type not in {"income", "expense"}:
            raise ValueError("Transaction type must be 'income' or 'expense'.")

        wallet = _resolve_wallet(user_id, item.get("wallet"))
        occurred_at = _parse_occurred_at(item.get("occurred_at"))
        item_key = idempotency_key if (idempotency_key and index == 0) else None

        tx = Transaction.objects.create(
            user_id=user_id,
            wallet=wallet,
            amount_paise=amount_paise,
            type=tx_type,
            category=(item.get("category") or "Other")[:64],
            description=(item.get("description") or "").strip(),
            occurred_at=occurred_at,
            idempotency_key=item_key,
        )
        created.append(tx)

    AuditLog.objects.create(
        user_id=user_id,
        action="transactions_created",
        entity_type="transaction",
        entity_id=created[0].id if created else None,
        metadata={"count": len(created), "ids": [str(tx.id) for tx in created]},
    )
    return created


@transaction.atomic
def create_split(
    *,
    user_id: uuid.UUID,
    description: str,
    total_amount: Decimal | int | str,
    category: str,
    participants: list[dict],
    payer_name: str = "self",
    split_mode: str = "equal",
    wallet_hint: str | None = None,
    occurred_at_iso: str | None = None,
    idempotency_key: uuid.UUID | None = None,
) -> Split:
    ensure_profile(user_id)

    if idempotency_key:
        existing = Split.objects.filter(created_by=user_id, idempotency_key=idempotency_key).first()
        if existing:
            return existing

    total_paise = to_paise(total_amount)
    if total_paise <= 0:
        raise ValueError("Split total amount must be positive.")

    if not participants:
        raise ValueError("A split needs at least one participant.")

    # Ensure creator ("self") is represented cleanly
    normalized_participants = list(participants)
    has_self = any(p.get("is_self") or str(p.get("name", "")).strip().lower() in {"self", "me", "i"} for p in normalized_participants)
    if not has_self:
        normalized_participants.insert(0, {"name": "You", "is_self": True})

    count = len(normalized_participants)
    payer_is_self = payer_name.strip().lower() in {"self", "me", "i", "you", ""}

    # Determine remainder recipient index (payer absorbs or non-payer deterministically)
    payer_idx = 0
    for idx, p in enumerate(normalized_participants):
        is_self = bool(p.get("is_self") or str(p.get("name", "")).strip().lower() in {"self", "me", "i", "you"})
        if (payer_is_self and is_self) or (not payer_is_self and str(p.get("name", "")).strip().lower() == payer_name.strip().lower()):
            payer_idx = idx
            break

    if split_mode == "equal":
        shares_paise = allocate_equal_split(total_paise, count, remainder_recipient_index=payer_idx)
    elif split_mode == "percent":
        percents = [p["percent"] for p in normalized_participants]
        shares_paise = allocate_percent_split(total_paise, percents)
    elif split_mode == "exact":
        exact = [to_paise(p["amount"]) for p in normalized_participants]
        shares_paise = allocate_exact_split(total_paise, exact)
    else:
        raise ValueError("Unsupported split mode.")

    occurred_at = _parse_occurred_at(occurred_at_iso)
    split = Split.objects.create(
        created_by=user_id,
        description=description.strip() or "Shared expense",
        category=(category or "Other")[:64],
        total_amount_paise=total_paise,
        split_mode=split_mode,
        share_token=secrets.token_urlsafe(12),
        occurred_at=occurred_at,
        idempotency_key=idempotency_key,
    )

    wallet = _resolve_wallet(user_id, wallet_hint)
    user_share_paise = 0

    for idx, (participant, share_paise) in enumerate(zip(normalized_participants, shares_paise)):
        is_self = bool(participant.get("is_self") or str(participant.get("name", "")).strip().lower() in {"self", "me", "i", "you"})
        is_payer = idx == payer_idx
        paid_paise = total_paise if is_payer else 0

        if is_self:
            display_name = "You"
            part_user_id = user_id
            contact = None
            user_share_paise = share_paise
        else:
            display_name = str(participant.get("name", "")).strip().title()
            contact = _get_or_create_contact(user_id, display_name)
            part_user_id = contact.linked_user_id

        SplitParticipant.objects.create(
            split=split,
            user_id=part_user_id,
            contact=contact,
            display_name=display_name,
            is_payer=is_payer,
            paid_paise=paid_paise,
            owed_paise=share_paise,
            settled_paise=share_paise if is_payer else 0,
        )

    # Record user's true personal share as an expense transaction so monthly spend stays accurate
    if user_share_paise > 0:
        Transaction.objects.create(
            user_id=user_id,
            wallet=wallet,
            amount_paise=user_share_paise,
            type="expense",
            category=split.category,
            description=f"{split.description} (split share)",
            occurred_at=occurred_at,
            split=split,
            idempotency_key=idempotency_key,
        )

    AuditLog.objects.create(
        user_id=user_id,
        action="split_created",
        entity_type="split",
        entity_id=split.id,
        metadata={"total_paise": total_paise, "split_mode": split_mode, "participants": count},
    )
    return split


@transaction.atomic
def create_iou(
    *,
    user_id: uuid.UUID,
    counterparty_name: str,
    direction: str,
    amount: Decimal | int | str,
    note: str = "",
    idempotency_key: uuid.UUID | None = None,
) -> IOU:
    ensure_profile(user_id)

    if idempotency_key:
        existing = IOU.objects.filter(user_id=user_id, idempotency_key=idempotency_key).first()
        if existing:
            return existing

    if direction not in {"lent", "borrowed"}:
        raise ValueError("IOU direction must be 'lent' or 'borrowed'.")

    amount_paise = to_paise(amount)
    if amount_paise <= 0:
        raise ValueError("IOU amount must be positive.")

    clean_name = counterparty_name.strip().title()
    contact = _get_or_create_contact(user_id, clean_name)

    iou = IOU.objects.create(
        user_id=user_id,
        contact=contact,
        counterparty_user_id=contact.linked_user_id,
        counterparty_name=clean_name,
        direction=direction,
        amount_paise=amount_paise,
        note=note.strip(),
        status="open",
        idempotency_key=idempotency_key,
    )

    AuditLog.objects.create(
        user_id=user_id,
        action="iou_created",
        entity_type="iou",
        entity_id=iou.id,
        metadata={"direction": direction, "amount_paise": amount_paise, "counterparty": clean_name},
    )
    return iou


@transaction.atomic
def settle_counterparty(
    *,
    user_id: uuid.UUID,
    counterparty_name: str,
    amount: Decimal | int | str | None = None,
    direction_hint: str | None = None,
    idempotency_key: uuid.UUID | None = None,
) -> dict:
    """Settle open splits/IOUs with a counterparty FIFO inside one atomic transaction."""
    ensure_profile(user_id)

    if idempotency_key:
        existing = Settlement.objects.filter(user_id=user_id, idempotency_key=idempotency_key).first()
        if existing:
            return {
                "id": str(existing.id),
                "counterparty_name": existing.counterparty_name,
                "direction": existing.direction,
                "amount_paise": existing.amount_paise,
            }

    clean_name = counterparty_name.strip().title()
    contact = Contact.objects.filter(owner_user_id=user_id, name__iexact=clean_name).first()

    # Compute net owed with this counterparty first
    friend_map = _compute_friend_balances(user_id)
    friend_entry = friend_map.get(clean_name.lower())

    net_paise = friend_entry["net_paise"] if friend_entry else 0
    if direction_hint in {"received", "paid"}:
        direction = direction_hint
    else:
        direction = "received" if net_paise >= 0 else "paid"

    if amount is None:
        if abs(net_paise) <= 0:
            raise ValueError(f"No open balance found with {clean_name}.")
        remaining_paise = abs(net_paise)
    else:
        remaining_paise = to_paise(amount)
        if remaining_paise <= 0:
            raise ValueError("Settlement amount must be positive.")

    total_to_settle = remaining_paise

    if direction == "received":
        # Friend is paying user back: settle open 'lent' IOUs and split shares where user paid
        open_ious = IOU.objects.select_for_update().filter(
            user_id=user_id,
            counterparty_name__iexact=clean_name,
            direction="lent",
            status__in=["open", "partial"],
        ).order_by("created_at")

        for iou in open_ious:
            if remaining_paise <= 0:
                break
            due = iou.amount_paise - iou.settled_paise
            apply_amt = min(due, remaining_paise)
            if apply_amt > 0:
                iou.settled_paise += apply_amt
                iou.status = "settled" if iou.settled_paise >= iou.amount_paise else "partial"
                iou.save(update_fields=["settled_paise", "status"])
                remaining_paise -= apply_amt

        # Also apply to split shares where user was payer and friend owes
        open_shares = SplitParticipant.objects.select_for_update().filter(
            split__created_by=user_id,
            split__is_reversed=False,
            display_name__iexact=clean_name,
            is_payer=False,
        ).order_by("created_at")

        for share in open_shares:
            if remaining_paise <= 0:
                break
            # Verify user was actually payer on this split
            if not share.split.participants.filter(user_id=user_id, is_payer=True).exists():
                continue
            due = share.owed_paise - share.settled_paise
            apply_amt = min(due, remaining_paise)
            if apply_amt > 0:
                share.settled_paise += apply_amt
                share.save(update_fields=["settled_paise"])
                remaining_paise -= apply_amt
    else:
        # User is paying friend back: settle open 'borrowed' IOUs and split shares where friend paid
        open_ious = IOU.objects.select_for_update().filter(
            user_id=user_id,
            counterparty_name__iexact=clean_name,
            direction="borrowed",
            status__in=["open", "partial"],
        ).order_by("created_at")

        for iou in open_ious:
            if remaining_paise <= 0:
                break
            due = iou.amount_paise - iou.settled_paise
            apply_amt = min(due, remaining_paise)
            if apply_amt > 0:
                iou.settled_paise += apply_amt
                iou.status = "settled" if iou.settled_paise >= iou.amount_paise else "partial"
                iou.save(update_fields=["settled_paise", "status"])
                remaining_paise -= apply_amt

        open_my_shares = SplitParticipant.objects.select_for_update().filter(
            split__created_by=user_id,
            split__is_reversed=False,
            user_id=user_id,
            is_payer=False,
        ).order_by("created_at")

        for share in open_my_shares:
            if remaining_paise <= 0:
                break
            if not share.split.participants.filter(display_name__iexact=clean_name, is_payer=True).exists():
                continue
            due = share.owed_paise - share.settled_paise
            apply_amt = min(due, remaining_paise)
            if apply_amt > 0:
                share.settled_paise += apply_amt
                share.save(update_fields=["settled_paise"])
                remaining_paise -= apply_amt

    settled_applied = total_to_settle - remaining_paise
    if settled_applied <= 0:
        raise ValueError(f"Nothing open to settle with {clean_name} in that direction.")

    settlement = Settlement.objects.create(
        user_id=user_id,
        contact=contact,
        counterparty_name=clean_name,
        direction=direction,
        amount_paise=settled_applied,
        idempotency_key=idempotency_key,
    )

    AuditLog.objects.create(
        user_id=user_id,
        action="settlement_recorded",
        entity_type="settlement",
        entity_id=settlement.id,
        metadata={"counterparty": clean_name, "direction": direction, "amount_paise": settled_applied},
    )

    updated_friend = _compute_friend_balances(user_id).get(clean_name.lower(), {"net_paise": 0})
    return {
        "id": str(settlement.id),
        "counterparty_name": clean_name,
        "direction": direction,
        "amount_paise": settled_applied,
        "remaining_net_paise": updated_friend["net_paise"],
    }


@transaction.atomic
def undo_last_entry(*, user_id: uuid.UUID) -> dict:
    """Safely reverse the most recent active transaction, split, or IOU."""
    latest_tx = Transaction.objects.filter(user_id=user_id, is_reversed=False).order_by("-created_at").first()
    latest_split = Split.objects.filter(created_by=user_id, is_reversed=False).order_by("-created_at").first()
    latest_iou = IOU.objects.filter(user_id=user_id).exclude(status="reversed").order_by("-created_at").first()

    candidates = []
    if latest_tx:
        candidates.append(("tx", latest_tx.created_at, latest_tx))
    if latest_split:
        candidates.append(("split", latest_split.created_at, latest_split))
    if latest_iou:
        candidates.append(("iou", latest_iou.created_at, latest_iou))

    if not candidates:
        raise ValueError("There is nothing recent to undo.")

    candidates.sort(key=lambda c: c[1], reverse=True)
    kind, _, obj = candidates[0]

    # If the latest tx came from a split, reverse the whole split cleanly
    if kind == "tx" and obj.split_id and not obj.split.is_reversed:
        kind = "split"
        obj = obj.split

    if kind == "split":
        obj.is_reversed = True
        obj.save(update_fields=["is_reversed"])
        Transaction.objects.filter(split=obj, is_reversed=False).update(is_reversed=True)
        AuditLog.objects.create(
            user_id=user_id,
            action="split_reversed",
            entity_type="split",
            entity_id=obj.id,
            metadata={"description": obj.description, "total_paise": obj.total_amount_paise},
        )
        return {"entity_type": "split", "description": obj.description, "amount_paise": obj.total_amount_paise}

    if kind == "iou":
        obj.status = "reversed"
        obj.save(update_fields=["status"])
        AuditLog.objects.create(
            user_id=user_id,
            action="iou_reversed",
            entity_type="iou",
            entity_id=obj.id,
            metadata={"counterparty": obj.counterparty_name, "amount_paise": obj.amount_paise},
        )
        return {"entity_type": "iou", "description": f"{obj.direction} {obj.counterparty_name}", "amount_paise": obj.amount_paise}

    obj.is_reversed = True
    obj.save(update_fields=["is_reversed"])
    AuditLog.objects.create(
        user_id=user_id,
        action="transaction_reversed",
        entity_type="transaction",
        entity_id=obj.id,
        metadata={"description": obj.description, "amount_paise": obj.amount_paise},
    )
    return {"entity_type": "transaction", "description": obj.description or obj.category, "amount_paise": obj.amount_paise}


@transaction.atomic
def edit_last_transaction(
    *,
    user_id: uuid.UUID,
    new_amount: Decimal | int | str | None = None,
    new_category: str | None = None,
    new_description: str | None = None,
) -> Transaction:
    tx = Transaction.objects.select_for_update().filter(
        user_id=user_id, is_reversed=False, split__isnull=True
    ).order_by("-created_at").first()
    if not tx:
        raise ValueError("No recent standalone transaction found to edit.")

    changes = {}
    if new_amount is not None:
        paise = to_paise(new_amount)
        if paise <= 0:
            raise ValueError("Amount must be positive.")
        changes["old_amount_paise"] = tx.amount_paise
        tx.amount_paise = paise
        changes["new_amount_paise"] = paise
    if new_category:
        changes["old_category"] = tx.category
        tx.category = new_category[:64]
        changes["new_category"] = tx.category
    if new_description is not None and new_description.strip():
        changes["old_description"] = tx.description
        tx.description = new_description.strip()
        changes["new_description"] = tx.description

    tx.save()
    AuditLog.objects.create(
        user_id=user_id,
        action="transaction_edited",
        entity_type="transaction",
        entity_id=tx.id,
        metadata=changes,
    )
    return tx


def _compute_friend_balances(user_id: uuid.UUID) -> dict[str, dict]:
    """Positive net_paise = friend owes user; negative = user owes friend."""
    balances: dict[str, dict] = {}

    def _bucket(name: str) -> dict:
        key = name.strip().lower()
        if key not in balances:
            balances[key] = {"name": name.strip().title(), "net_paise": 0}
        return balances[key]

    # 1. IOUs
    for iou in IOU.objects.filter(user_id=user_id, status__in=["open", "partial"]):
        rem = iou.amount_paise - iou.settled_paise
        if rem <= 0:
            continue
        entry = _bucket(iou.counterparty_name)
        if iou.direction == "lent":
            entry["net_paise"] += rem
        else:
            entry["net_paise"] -= rem

    # 2. Splits owned by user OR where user is a participant
    splits = Split.objects.filter(
        Q(created_by=user_id) | Q(participants__user_id=user_id),
        is_reversed=False,
    ).distinct().prefetch_related("participants")

    for split in splits:
        participants = list(split.participants.all())
        payer = next((p for p in participants if p.is_payer), None)
        if not payer:
            continue

        payer_is_me = payer.user_id == user_id
        if payer_is_me:
            for p in participants:
                if p.is_payer or p.user_id == user_id:
                    continue
                rem = p.owed_paise - p.settled_paise
                if rem > 0:
                    _bucket(p.display_name)["net_paise"] += rem
        else:
            my_part = next((p for p in participants if p.user_id == user_id), None)
            if my_part:
                rem = my_part.owed_paise - my_part.settled_paise
                if rem > 0:
                    _bucket(payer.display_name)["net_paise"] -= rem

    return {k: v for k, v in balances.items() if v["net_paise"] != 0}


def compute_summary(user_id: uuid.UUID) -> dict:
    profile = ensure_profile(user_id)
    tz = _get_zone(profile.timezone)
    now_local = timezone.now().astimezone(tz)
    month_start_local = now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_start_utc = month_start_local.astimezone(ZoneInfo("UTC"))

    active_txs = Transaction.objects.filter(user_id=user_id, is_reversed=False)

    total_income = active_txs.filter(type="income").aggregate(s=Sum("amount_paise"))["s"] or 0
    non_split_expenses = active_txs.filter(type="expense", split__isnull=True).aggregate(s=Sum("amount_paise"))["s"] or 0

    # Split cash impact for user
    paid_in_splits = (
        SplitParticipant.objects.filter(
            split__is_reversed=False,
            user_id=user_id,
            is_payer=True,
        ).aggregate(s=Sum("paid_paise"))["s"]
        or 0
    )

    received_split_settlements = (
        SplitParticipant.objects.filter(
            split__created_by=user_id,
            split__is_reversed=False,
            is_payer=False,
        ).aggregate(s=Sum("settled_paise"))["s"]
        or 0
    )

    paid_split_settlements = (
        SplitParticipant.objects.filter(
            split__is_reversed=False,
            user_id=user_id,
            is_payer=False,
        ).aggregate(s=Sum("settled_paise"))["s"]
        or 0
    )

    lent_open = (
        IOU.objects.filter(user_id=user_id, direction="lent", status__in=["open", "partial"]).aggregate(
            s=Sum(F("amount_paise") - F("settled_paise"))
        )["s"]
        or 0
    )
    borrowed_open = (
        IOU.objects.filter(user_id=user_id, direction="borrowed", status__in=["open", "partial"]).aggregate(
            s=Sum(F("amount_paise") - F("settled_paise"))
        )["s"]
        or 0
    )

    cash_balance_paise = (
        profile.opening_balance_paise
        + total_income
        - non_split_expenses
        - paid_in_splits
        + received_split_settlements
        - paid_split_settlements
        - lent_open
        + borrowed_open
    )

    friends = _compute_friend_balances(user_id)
    receivable_paise = sum(v["net_paise"] for v in friends.values() if v["net_paise"] > 0)
    payable_paise = sum(-v["net_paise"] for v in friends.values() if v["net_paise"] < 0)
    net_worth_paise = cash_balance_paise + receivable_paise - payable_paise

    month_txs = active_txs.filter(occurred_at__gte=month_start_utc)
    monthly_income_paise = month_txs.filter(type="income").aggregate(s=Sum("amount_paise"))["s"] or 0
    monthly_expense_paise = month_txs.filter(type="expense").aggregate(s=Sum("amount_paise"))["s"] or 0

    category_totals: dict[str, int] = defaultdict(int)
    for row in month_txs.filter(type="expense").values("category").annotate(total=Sum("amount_paise")):
        category_totals[row["category"]] = row["total"]

    biggest = active_txs.filter(type="expense").order_by("-amount_paise").first()
    biggest_payload = (
        {
            "amount_paise": biggest.amount_paise,
            "category": biggest.category,
            "description": biggest.description,
            "occurred_at": biggest.occurred_at.isoformat(),
        }
        if biggest
        else None
    )

    # Weekly spend comparison for smart anomaly insights (last 7 days vs previous 7 days)
    seven_days_ago = timezone.now() - timedelta(days=7)
    fourteen_days_ago = timezone.now() - timedelta(days=14)
    last_7_spend = active_txs.filter(type="expense", occurred_at__gte=seven_days_ago).aggregate(s=Sum("amount_paise"))["s"] or 0
    prev_7_spend = (
        active_txs.filter(type="expense", occurred_at__gte=fourteen_days_ago, occurred_at__lt=seven_days_ago).aggregate(
            s=Sum("amount_paise")
        )["s"]
        or 0
    )

    return {
        "currency": profile.currency,
        "currency_symbol": profile.currency_symbol,
        "timezone": profile.timezone,
        "onboarded": profile.onboarded,
        "opening_balance_paise": profile.opening_balance_paise,
        "cash_balance_paise": cash_balance_paise,
        "receivable_paise": receivable_paise,
        "payable_paise": payable_paise,
        "net_worth_paise": net_worth_paise,
        "monthly_income_paise": monthly_income_paise,
        "monthly_expense_paise": monthly_expense_paise,
        "category_breakdown_paise": dict(sorted(category_totals.items(), key=lambda kv: kv[1], reverse=True)),
        "friend_balances": sorted(friends.values(), key=lambda x: abs(x["net_paise"]), reverse=True),
        "biggest_expense": biggest_payload,
        "last_7_days_expense_paise": last_7_spend,
        "prev_7_days_expense_paise": prev_7_spend,
    }


@transaction.atomic
def claim_split_participant(*, share_token: str, user_id: uuid.UUID, display_name: str, participant_id: uuid.UUID | None = None) -> Split:
    split = Split.objects.select_for_update().filter(share_token=share_token, is_reversed=False).first()
    if not split:
        raise ValueError("Split not found.")

    if split.created_by == user_id:
        return split

    # If user already linked on this split, return cleanly
    if split.participants.filter(user_id=user_id).exists():
        return split

    target = None
    if participant_id:
        target = split.participants.filter(id=participant_id, user_id__isnull=True).first()
    elif display_name:
        target = split.participants.filter(display_name__iexact=display_name.strip(), user_id__isnull=True).first()

    if not target:
        raise ValueError("No matching unclaimed participant found on this split.")

    target.user_id = user_id
    target.save(update_fields=["user_id"])

    if target.contact_id:
        Contact.objects.filter(id=target.contact_id, linked_user_id__isnull=True).update(linked_user_id=user_id)

    AuditLog.objects.create(
        user_id=user_id,
        action="split_claimed",
        entity_type="split",
        entity_id=split.id,
        metadata={"participant_id": str(target.id), "display_name": target.display_name},
    )
    return split
