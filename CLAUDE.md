# TindaPal

Inventory + sales app for a Philippine sari-sari store (iOS + Android). Full brief: `misc/docs/PROMPT.md`.
Work phase by phase (brief §12); ask before changing money logic, permissions or the DB schema.

## Stack (mirrors ../PondoPal)

| Folder | What |
| --- | --- |
| `frontend/` | Expo 58 + Expo Router (`src/app`), TypeScript, NativeWind, TanStack Query, Zustand, react-hook-form + zod, i18next |
| `backend/` | FastAPI (Python 3.12, uv), SQLAlchemy async + asyncpg, pyjwt, Redis rate limits |
| `database/` | Supabase CLI project: `supabase/migrations`, `supabase/seed.sql`, pgTAP tests in `policies/` |
| `misc/` | `ci/*.sh` (CI steps), `docker/docker-compose.yml`, `logo/`, `scripts/gen-icons.mjs`, `docs/` |

Local Supabase uses ports **5532x** (API 55321, DB 55322, Studio 55323, mail 55324) so it can run next to PondoPal (5432x).

## Commands

```bash
# Database (needs Docker running)
cd database && npx supabase@3.2.0 start          # applies migrations + seed.sql
npx supabase@3.2.0 db reset                      # re-apply from scratch
npx supabase@3.2.0 test db policies              # pgTAP RLS tests
npx supabase@3.2.0 migration new <name>          # new migration file
npx supabase@3.2.0 status -o env                 # keys for the .env files

# Backend
cd backend && uv sync && uv run uvicorn app.main:app --reload    # http://127.0.0.1:8000/docs
uv run ruff format . && uv run ruff check . && uv run mypy app tests && uv run pytest
DATABASE_URL=postgresql+asyncpg://postgres:postgres@127.0.0.1:55322/postgres uv run pytest -m integration  # money logic vs real DB
docker compose -f misc/docker/docker-compose.yml up redis        # Redis only (or `up` for backend too)

# Frontend
cd frontend && npm install && npx expo start      # press w for web, or scan with a dev build
npm run typecheck && npm run lint && npm test

# App icons (after changing misc/logo/tindapal-icon.svg)
cd misc/scripts && npm install --no-save --no-package-lock @resvg/resvg-js && node gen-icons.mjs
```

CI (`.github/workflows/ci.yml`) calls `misc/ci/{backend,frontend,database,security}.sh`; run them locally the same way.

## Auth model

- **Admin** (store owner): Supabase email + password. Public sign-up is off (`enable_signup = false`).
- **Encoder** (bantay): a real Supabase auth user with a random, never-stored password. Signs in on a
  registered **store phone**: the admin taps "Make this the store phone" (`POST /v1/devices`) and the
  phone keeps the returned token in SecureStore; the DB stores only its sha256. The phone lists
  encoders (`GET /v1/devices/encoders`, `X-Device-Token`) and posts the PIN to `POST /v1/auth/pin`.
  The backend checks the scrypt hash (`app/domain/pin.py`), locks after 5 wrong tries for 15 min,
  rate-limits per profile in Redis, then mints a session via the admin API (magic-link token → `/verify`).
- Roles come from `profiles.role` in the DB, never from the JWT.

## Conventions

- **Money**: `numeric(12,2)` in Postgres; integer centavos or Decimal in code. Never floats. The one
  exception (approved): per-unit cost is `numeric(12,4)` (weighted average) and is rounded when it
  becomes a line cost. Frontend converts only through `src/lib/money.ts` (`dbCentavos`, `formatPHP`).
- **Money logic lives in Postgres functions** (`record_stock_in`, `record_sale`, `daily_summary`,
  `top_products`, `today_sales_count`; migration `..._sales_functions.sql`), called via Supabase RPC.
  They are SECURITY DEFINER, scope every query to `current_store_id()`, take prices/costs from the DB
  (never from the phone) and raise short error keys the app maps to `errors.*`. Stock is a whole
  number in the product's smallest selling unit; packs are `pack_size` units. Costs (`product_costs`,
  `stock_ins`) and sale lines (`sale_items`: cost + profit) are admin-only; encoders see `sales` headers.
  Every change is proven in `backend/tests/integration/` and `database/policies/`.
- **Time**: all "daily" logic in **Asia/Manila**.
- **Permissions are enforced in RLS + column grants and in FastAPI**, not just hidden in the UI. Clients get
  no grant on secret columns (`pin_hash`, lockout, later cost/profit); privileged writes go through the
  backend or SECURITY DEFINER functions. Every table: RLS on, `revoke all` from anon/authenticated, then
  grant only what's needed. Add a pgTAP test in `database/policies/` for every new rule.
- **Audit**: the `audit_row()` trigger logs every insert/update/delete (minus secret columns) to
  `audit_logs`; the backend sets the caller's JWT claims on its connection (`ActorDb`) so `auth.uid()` is right.
- **Backend layout**: `api/v1` routers → `repositories/` (SQL, always scoped by `store_id`) and `domain/`
  (pure logic, unit-tested, coverage gate). Routes commit explicitly (`await conn.commit()`).
- **i18n**: no hard-coded labels. Keys namespaced by feature in `frontend/src/locales/{en,tl}.json`;
  the parity test fails if keys differ. Everyday Tagalog shop words. Product names never translated.
- **UI**: touch targets ≥ 48 px (buttons 56), text contrast ≥ 4.5:1. Colors in `src/lib/theme.ts`:
  green/teal = OK/tubo, amber = paubos/low balance, red = utang/kulang/blocked. The brief's amber
  `#C77D00` and red `#E4572E` are ~3:1 on cream: use them for fills/icons/large text, `*-ink` for small text.
- Fonts: Baloo 2 ExtraBold (`font-heading`), Inter (`font-body|semibold|bold`) via `<Text weight=…>`.
- No secrets in code: `.env` files are gitignored; see `backend/.env.example`, `frontend/.env.example`.
- Conventional Commits (`feat:`, `fix:`, `chore:` …), small steps.

## Demo data (seed.sql, local only)

- Admin: `admin@demo.tindapal.test` / `tindapal-demo`
- Encoder: "Nene (demo)", PIN `1234` (register the phone as store phone first, as admin, in Settings)
- 34 sari-sari products with placeholder prices, stocked via `record_stock_in`, plus one pending
  product ("Choco Mucho"). "Coke Mismo" starts low (4) to show the Paubos na badge.
