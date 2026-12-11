from datetime import timedelta
import re

from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ledger.models import AuditLog, SecuritySetting
from ledger.services import ensure_profile
from .tokens import issue_pin_unlock_token

PIN_REGEX = re.compile(r"^\d{4,6}$")
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 5


class PinStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        setting = SecuritySetting.objects.filter(user_id=request.user.id).first()
        locked_until = setting.pin_locked_until.isoformat() if (setting and setting.pin_locked_until and setting.pin_locked_until > timezone.now()) else None
        return Response(
            {
                "has_pin": setting is not None,
                "locked_until": locked_until,
                "unlock_duration_seconds": setting.unlock_duration_seconds if setting else 120,
            }
        )


class PinCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        pin = str((request.data or {}).get("pin", "")).strip()
        if not PIN_REGEX.match(pin):
            return Response({"error": "PIN must be 4 to 6 digits."}, status=status.HTTP_400_BAD_REQUEST)

        ensure_profile(request.user.id, email=request.user.email, display_name=request.user.display_name)
        if SecuritySetting.objects.filter(user_id=request.user.id).exists():
            return Response({"error": "A PIN is already configured."}, status=status.HTTP_409_CONFLICT)

        setting = SecuritySetting.objects.create(
            user_id=request.user.id,
            pin_hash=make_password(pin),
            unlock_duration_seconds=120,
        )
        AuditLog.objects.create(
            user_id=request.user.id,
            action="pin_created",
            entity_type="security_settings",
            entity_id=request.user.id,
        )
        token, exp = issue_pin_unlock_token(request.user.id, setting.unlock_duration_seconds)
        return Response({"unlock_token": token, "expires_at": exp}, status=status.HTTP_201_CREATED)


class PinVerifyView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        pin = str((request.data or {}).get("pin", "")).strip()
        if not PIN_REGEX.match(pin):
            return Response({"error": "Enter a valid 4 to 6 digit PIN."}, status=status.HTTP_400_BAD_REQUEST)

        setting = SecuritySetting.objects.select_for_update().filter(user_id=request.user.id).first()
        if not setting:
            return Response({"error": "PIN is not configured yet."}, status=status.HTTP_404_NOT_FOUND)

        now = timezone.now()
        if setting.pin_locked_until and setting.pin_locked_until > now:
            wait_seconds = int((setting.pin_locked_until - now).total_seconds()) + 1
            return Response(
                {"error": f"Too many failed attempts. Try again in {wait_seconds}s."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        if not check_password(pin, setting.pin_hash):
            setting.pin_failed_attempts += 1
            if setting.pin_failed_attempts >= MAX_FAILED_ATTEMPTS:
                setting.pin_locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                setting.pin_failed_attempts = 0
            setting.updated_at = now
            setting.save()
            return Response({"error": "Incorrect PIN."}, status=status.HTTP_401_UNAUTHORIZED)

        setting.pin_failed_attempts = 0
        setting.pin_locked_until = None
        setting.updated_at = now
        setting.save()

        token, exp = issue_pin_unlock_token(request.user.id, setting.unlock_duration_seconds)
        return Response(
            {
                "unlock_token": token,
                "expires_at": exp,
                "unlock_duration_seconds": setting.unlock_duration_seconds,
            },
            status=status.HTTP_200_OK,
        )
