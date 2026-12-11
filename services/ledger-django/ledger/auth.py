from dataclasses import dataclass
import hmac
import uuid

from django.conf import settings
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed


@dataclass(frozen=True)
class AuthenticatedServiceUser:
    """Lightweight authenticated principal verified by the Node BFF."""

    id: uuid.UUID
    email: str = ""
    display_name: str = ""

    @property
    def is_authenticated(self) -> bool:
        return True


class InternalServiceAuthentication(BaseAuthentication):
    """Authenticate internal BFF requests carrying a verified Supabase user ID."""

    def authenticate(self, request):
        user_id_raw = request.headers.get("X-User-Id", "").strip()
        if not user_id_raw:
            return None

        secret = settings.INTERNAL_SERVICE_SECRET
        provided = request.headers.get("X-Internal-Service-Token", "").strip()

        if not hmac.compare_digest(provided, secret):
            raise AuthenticationFailed("Invalid internal service credentials.")

        try:
            user_uuid = uuid.UUID(user_id_raw)
        except ValueError as exc:
            raise AuthenticationFailed("Invalid X-User-Id header.") from exc

        email = request.headers.get("X-User-Email", "").strip()
        display_name = request.headers.get("X-User-Name", "").strip()
        return (AuthenticatedServiceUser(id=user_uuid, email=email, display_name=display_name), None)
