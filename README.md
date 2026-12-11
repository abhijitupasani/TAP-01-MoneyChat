# MoneyChat v2 — Personal & Split Chat Ledger

MoneyChat is a **multi-user, chat-first personal & social finance OS** built with **Next.js (Node.js)**, **FastAPI**, **Django + DRF**, and **Supabase**.

Users sign in, manage personal expenses/income, split bills with friends (`"Dinner 1200 split with Rahul and Priya"`, `"Rent 10000 split 60/40 with Aman"`), track IOUs (`"Lent 500 to Vikram"`), settle balances, undo mistakes, and query financial summaries protected by a server-verified Argon2 PIN.

## Architecture

- **Next.js 16 (App Router + Node.js BFF)** (`app/`, `components/`, `lib/`, `proxy.ts`):
  - Multi-user authentication via `@supabase/ssr` (Google OAuth, Email/Password, Magic Link).
  - Persistent chat history + Supabase Realtime live updates.
  - Interactive inline chat cards (Split Cards, IOU Cards, Category Bars, Confirm Cards, Debt Simplification).
  - `HttpOnly` HMAC-signed PIN unlock cookie and per-user rate limiting.
- **FastAPI (NLU & Analytics)** (`services/nlu-fastapi/`):
  - Deterministic rule engine first (multi-item entries, time-token filtering, splits, IOUs, settlements, undo/edit, timezone-aware dates) + optional **Google AI Studio Gemini** fallback for messy sentences.
  - Minimum-cash-flow debt simplification and visual query formatting.
- **Django + DRF (Core Ledger, Security & Admin)** (`services/ledger-django/`):
  - Atomic double-entry/split/IOU/settlement writes (`transaction.atomic()`) in exact integer minor units (`paise`).
  - Idempotency keys (`idempotency_key`) to prevent duplicate entries on retries.
  - Argon2 PIN hashing with 5-attempt lockout and `/admin/` backoffice.
- **Supabase (PostgreSQL + Auth + RLS + Realtime)** (`supabase/migrations/20261211000000_multi_user_moneychat_v2.sql`):
  - Strict multi-tenant Row Level Security scoped by `auth.uid()`.

## Free ($0) Deployment Guide (Vercel + Render + Supabase)

1. **Supabase**:
   - Create a project on Supabase Free Tier and run `supabase/migrations/20261211000000_multi_user_moneychat_v2.sql` in the SQL Editor.
   - Enable Google OAuth / Email auth and add your Vercel callback URL: `https://<your-app>.vercel.app/auth/callback`.
   - Copy your **Supavisor Transaction Pooler** connection string (`port 6543`) as `DATABASE_URL`.
2. **Render (Free Web Service — FastAPI + Django combined ASGI)**:
   - Connect this repository on Render using `render.yaml` / `Dockerfile.render` (runs `services/py_gateway.py` on one free web service so both FastAPI and Django share the 750 free monthly hours).
   - Set `DATABASE_URL`, `INTERNAL_SERVICE_SECRET`, and optionally `GEMINI_API_KEY` (from Google AI Studio free tier).
3. **Vercel (Hobby — Next.js)**:
   - Deploy the repository root on Vercel.
   - Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NLU_SERVICE_URL` (your Render URL), `LEDGER_SERVICE_URL` (same Render URL), `INTERNAL_SERVICE_SECRET`, and `PIN_COOKIE_SECRET`.

## Local Development

```bash
# 1. Frontend (Next.js)
cp .env.example .env.local
npm install
npm run dev

# 2. Python Backend (FastAPI + Django) via Docker Compose
docker compose up --build
```
