import base64
import hashlib
import hmac
import json
import time
import uuid

from django.conf import settings


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def issue_pin_unlock_token(user_id: uuid.UUID, ttl_seconds: int = 120) -> tuple[str, int]:
    """Issue a short-lived HMAC-signed unlock token bound to a single user."""
    exp = int(time.time()) + ttl_seconds
    payload = json.dumps({"sub": str(user_id), "exp": exp}, separators=(",", ":")).encode("utf-8")
    body = _b64url_encode(payload)
    sig = hmac.new(settings.PIN_TOKEN_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url_encode(sig)}", exp


def verify_pin_unlock_token(token: str, expected_user_id: uuid.UUID) -> bool:
    try:
        body, sig_b64 = token.split(".", 1)
    except ValueError:
        return False

    expected_sig = hmac.new(settings.PIN_TOKEN_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
    except Exception:
        return False

    if not hmac.compare_digest(expected_sig, provided_sig):
        return False

    try:
        data = json.loads(_b64url_decode(body).decode("utf-8"))
        return data.get("sub") == str(expected_user_id) and int(data.get("exp", 0)) > int(time.time())
    except Exception:
        return False
