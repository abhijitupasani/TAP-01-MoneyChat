# TAP-001 MoneyChat v2

## Project Information

Project Name: MoneyChat
Project Code: TAP-001
Organization: Tech Creations
Category: Tech Creations Attention Project (TAP)

---

## Product Vision

MoneyChat v2 evolves MoneyChat from a single-user expense logger into a **multi-user Personal + Social Chat Money OS**.

Users sign in and handle everything in one conversation:

- Single or multi-item transactions (`"Tea 20, Auto 80 yesterday from cash"`)
- Conversational bill splits (`"Dinner 1200 split with Rahul and Priya"`, `"Rent 10000 split 60/40 with Aman"`)
- Chat-native IOUs / Khata (`"Lent 500 to Vikram"`, `"Borrowed 1200 from Neha"`)
- Settlements, undo/edit, and natural financial Q&A (`"Who owes me?"`, `"True balance"`, `"Compare food vs travel"`)
- Interactive inline chat cards & shareable split claim links (`/split/[token]`)

---

## Tech Stack (100% Free-Tier Split Hosting)

- **Frontend & Chat BFF (`apps` root):** Next.js 16 + TypeScript + Tailwind CSS (Vercel Hobby)
- **NLU & Analytics (`services/nlu-fastapi/`):** FastAPI + deterministic rules + optional Google AI Studio Gemini fallback + debt simplification
- **Core Ledger, Security & Admin (`services/ledger-django/`):** Django + DRF + Argon2 PIN hashing + atomic minor-unit (`paise`) accounting + Django Admin
- **Combined Python Gateway (`services/py_gateway.py`):** Serves FastAPI (`/nlu/*`, `/analytics/*`) and Django (`/ledger/*`, `/security/*`, `/admin/*`) in one free Render container (`Dockerfile.render`, `render.yaml`)
- **Database, Auth & Realtime:** Supabase Free Tier (PostgreSQL + Supavisor pooler + Auth + RLS + Realtime)
