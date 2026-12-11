"""
Combined ASGI gateway for $0 single-container deployment (e.g. Render Free Tier).
Dispatches /nlu/* and /analytics/* to FastAPI, and /ledger/*, /security/*, /admin/* to Django,
preserving identical URL paths whether deployed together or as separate services.
"""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
NLU_DIR = ROOT / "nlu-fastapi"
DJANGO_DIR = ROOT / "ledger-django"

sys.path.insert(0, str(NLU_DIR))
sys.path.insert(0, str(DJANGO_DIR))

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from django.core.asgi import get_asgi_application  # noqa: E402
from app.main import app as fastapi_app  # noqa: E402

django_app = get_asgi_application()


async def app(scope, receive, send):
    if scope["type"] != "http":
        await django_app(scope, receive, send)
        return

    path = scope.get("path", "")

    if path == "/healthz":
        body = json.dumps({"status": "ok", "services": ["nlu-fastapi", "ledger-django"]}).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode("ascii"))],
            }
        )
        await send({"type": "http.response.body", "body": body})
        return

    if path.startswith("/nlu/") or path.startswith("/analytics/") or path in {"/docs", "/openapi.json", "/redoc"}:
        await fastapi_app(scope, receive, send)
        return

    await django_app(scope, receive, send)
