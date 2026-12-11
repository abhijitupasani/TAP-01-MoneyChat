import uuid

from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Split
from .services import (
    claim_split_participant,
    compute_summary,
    create_iou,
    create_split,
    edit_last_transaction,
    ensure_profile,
    record_transactions_batch,
    settle_counterparty,
    undo_last_entry,
    update_onboarding,
)


def _parse_idempotency_key(raw_value: str | None) -> uuid.UUID | None:
    if not raw_value:
        return None
    try:
        return uuid.UUID(str(raw_value))
    except ValueError as exc:
        raise ValueError("Invalid idempotency_key UUID.") from exc


def _serialize_split(split: Split) -> dict:
    return {
        "id": str(split.id),
        "description": split.description,
        "category": split.category,
        "total_amount_paise": split.total_amount_paise,
        "split_mode": split.split_mode,
        "share_token": split.share_token,
        "occurred_at": split.occurred_at.isoformat(),
        "is_reversed": split.is_reversed,
        "participants": [
            {
                "id": str(p.id),
                "display_name": p.display_name,
                "is_payer": p.is_payer,
                "paid_paise": p.paid_paise,
                "owed_paise": p.owed_paise,
                "settled_paise": p.settled_paise,
                "claimed": p.user_id is not None,
            }
            for p in split.participants.all().order_by("-is_payer", "display_name")
        ],
    }


class ProfileOnboardingView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = ensure_profile(request.user.id, email=request.user.email, display_name=request.user.display_name)
        return Response(
            {
                "user_id": str(profile.user_id),
                "display_name": profile.display_name,
                "currency": profile.currency,
                "currency_symbol": profile.currency_symbol,
                "timezone": profile.timezone,
                "opening_balance_paise": profile.opening_balance_paise,
                "onboarded": profile.onboarded,
            }
        )

    def post(self, request):
        data = request.data or {}
        try:
            profile = update_onboarding(
                user_id=request.user.id,
                email=request.user.email,
                display_name=data.get("display_name") or request.user.display_name,
                opening_balance=data.get("opening_balance", 0),
                currency=data.get("currency", "INR"),
                currency_symbol=data.get("currency_symbol", "₹"),
                timezone_name=data.get("timezone", "Asia/Kolkata"),
            )
            return Response(
                {
                    "user_id": str(profile.user_id),
                    "currency": profile.currency,
                    "currency_symbol": profile.currency_symbol,
                    "timezone": profile.timezone,
                    "opening_balance_paise": profile.opening_balance_paise,
                    "onboarded": profile.onboarded,
                },
                status=status.HTTP_200_OK,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class TransactionsBatchView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        data = request.data or {}
        items = data.get("items") or []
        if not isinstance(items, list) or not items:
            return Response({"error": "Provide a non-empty items list."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            key = _parse_idempotency_key(data.get("idempotency_key"))
            created = record_transactions_batch(user_id=request.user.id, items=items, idempotency_key=key)
            return Response(
                {
                    "transactions": [
                        {
                            "id": str(tx.id),
                            "amount_paise": tx.amount_paise,
                            "type": tx.type,
                            "category": tx.category,
                            "description": tx.description,
                            "wallet": tx.wallet.name if tx.wallet else "Main",
                            "occurred_at": tx.occurred_at.isoformat(),
                        }
                        for tx in created
                    ]
                },
                status=status.HTTP_201_CREATED,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SplitsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        data = request.data or {}
        try:
            key = _parse_idempotency_key(data.get("idempotency_key"))
            split = create_split(
                user_id=request.user.id,
                description=data.get("description", "Shared expense"),
                total_amount=data["total_amount"],
                category=data.get("category", "Other"),
                participants=data.get("participants", []),
                payer_name=data.get("payer_name", "self"),
                split_mode=data.get("split_mode", "equal"),
                wallet_hint=data.get("wallet"),
                occurred_at_iso=data.get("occurred_at"),
                idempotency_key=key,
            )
            return Response(_serialize_split(split), status=status.HTTP_201_CREATED)
        except (KeyError, ValueError) as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class IOUView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        data = request.data or {}
        try:
            key = _parse_idempotency_key(data.get("idempotency_key"))
            iou = create_iou(
                user_id=request.user.id,
                counterparty_name=data["counterparty_name"],
                direction=data["direction"],
                amount=data["amount"],
                note=data.get("note", ""),
                idempotency_key=key,
            )
            return Response(
                {
                    "id": str(iou.id),
                    "counterparty_name": iou.counterparty_name,
                    "direction": iou.direction,
                    "amount_paise": iou.amount_paise,
                    "settled_paise": iou.settled_paise,
                    "note": iou.note,
                    "status": iou.status,
                },
                status=status.HTTP_201_CREATED,
            )
        except (KeyError, ValueError) as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SettleView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        data = request.data or {}
        try:
            key = _parse_idempotency_key(data.get("idempotency_key"))
            result = settle_counterparty(
                user_id=request.user.id,
                counterparty_name=data["counterparty_name"],
                amount=data.get("amount"),
                direction_hint=data.get("direction"),
                idempotency_key=key,
            )
            return Response(result, status=status.HTTP_201_CREATED)
        except (KeyError, ValueError) as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class UndoView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            result = undo_last_entry(user_id=request.user.id)
            return Response(result, status=status.HTTP_200_OK)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class EditLastView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        data = request.data or {}
        try:
            tx = edit_last_transaction(
                user_id=request.user.id,
                new_amount=data.get("amount"),
                new_category=data.get("category"),
                new_description=data.get("description"),
            )
            return Response(
                {
                    "id": str(tx.id),
                    "amount_paise": tx.amount_paise,
                    "type": tx.type,
                    "category": tx.category,
                    "description": tx.description,
                },
                status=status.HTTP_200_OK,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(compute_summary(request.user.id), status=status.HTTP_200_OK)


class SplitSharePublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, _request, token: str):
        split = Split.objects.filter(share_token=token, is_reversed=False).prefetch_related("participants").first()
        if not split:
            return Response({"error": "Split not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_serialize_split(split), status=status.HTTP_200_OK)


class SplitClaimView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, token: str):
        data = request.data or {}
        raw_pid = data.get("participant_id")
        try:
            pid = uuid.UUID(str(raw_pid)) if raw_pid else None
            split = claim_split_participant(
                share_token=token,
                user_id=request.user.id,
                display_name=data.get("display_name") or request.user.display_name,
                participant_id=pid,
            )
            return Response(_serialize_split(split), status=status.HTTP_200_OK)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
