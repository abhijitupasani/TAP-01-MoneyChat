import hmac
import os

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

from .analytics.debt_simplify import simplify_debts
from .analytics.queries import answer_query
from .nlu.gemini_client import parse_with_gemini
from .nlu.rules import parse_with_rules
from .nlu.schemas import NluParseRequest, NluParseResponse, QueryPayload

load_dotenv()

INTERNAL_SERVICE_SECRET = os.environ.get("INTERNAL_SERVICE_SECRET", "dev-internal-secret")

app = FastAPI(title="MoneyChat NLU & Analytics Service", version="2.0.0")


def _verify_internal(token: str | None) -> None:
    if not token or not hmac.compare_digest(token, INTERNAL_SERVICE_SECRET):
        raise HTTPException(status_code=403, detail="Forbidden")


class AnswerRequest(BaseModel):
    query: QueryPayload
    summary: dict


class SimplifyRequest(BaseModel):
    net_balances_paise: dict[str, int]


@app.get("/healthz")
async def healthz():
    return {"status": "ok", "service": "nlu-fastapi"}


@app.post("/nlu/parse", response_model=NluParseResponse)
async def parse_message(
    body: NluParseRequest,
    x_internal_service_token: str | None = Header(default=None),
):
    _verify_internal(x_internal_service_token)

    rule_result = parse_with_rules(body.message, timezone_name=body.timezone)
    if rule_result.confidence >= 0.75 or not body.allow_llm_fallback:
        return rule_result

    gemini_result = await parse_with_gemini(body.message, timezone_name=body.timezone)
    if gemini_result and gemini_result.confidence > rule_result.confidence:
        return gemini_result

    return rule_result


@app.post("/analytics/answer")
async def analytics_answer(
    body: AnswerRequest,
    x_internal_service_token: str | None = Header(default=None),
):
    _verify_internal(x_internal_service_token)
    return await answer_query(body.query, body.summary)


@app.post("/analytics/simplify")
async def analytics_simplify(
    body: SimplifyRequest,
    x_internal_service_token: str | None = Header(default=None),
):
    _verify_internal(x_internal_service_token)
    return {"transfers": simplify_debts(body.net_balances_paise)}
