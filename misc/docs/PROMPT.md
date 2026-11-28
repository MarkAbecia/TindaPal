# TindaPal — Build Prompt for Claude Code

> Paste everything below into Claude Code from an empty project folder (e.g. `tindapal/`).
> You can also save it as `docs/PROMPT.md` in the repo and tell Claude Code: "Read docs/PROMPT.md and start Phase 1."

---

## 0. How I want you to work

You are building **TindaPal**, a cross-platform (iOS + Android) inventory and sales app for a Philippine sari-sari store. I'm the developer and the store owner.

Rules:

1. **Plan first.** Before writing code, read this whole prompt, then give me a short implementation plan for the current phase (files to create, libraries to install, migrations). Wait for my "go" before starting each phase.
2. **Work phase by phase** (section 12). Don't jump ahead. At the end of each phase: run the tests, list what's done, list anything you skipped or assumed, and tell me how to run it.
3. **Create a `CLAUDE.md`** at the repo root in Phase 1 summarizing the stack, folder layout, commands (dev, test, lint, migrate), and conventions, so future sessions keep context.
4. **Ask before assuming** on anything that changes money logic, permissions, or the database schema. For small UI choices, decide and tell me.
5. **No secrets in code.** Use `.env` files (gitignored) and provide `.env.example`.
6. Commit in small, logical steps with clear messages (Conventional Commits: `feat:`, `fix:`, `chore:`…).
7. Write code in English; all user-facing text goes through i18n (never hard-code labels).
8. Money is always `numeric(12,2)` in Postgres and handled as integer centavos or a decimal library in code — **never floats**.
9. Timezone for all "daily" logic: **Asia/Manila**.

---

## 1. Product summary

**Name:** TindaPal
**Tagline:** "Ang kasama mo sa tindahan."
**Goal:** Help a sari-sari store owner know what's in stock, record every sale fast, track utang, run e-wallet cash-in/cash-out and SIM loading with an allocated budget, and see the real daily **tubo (profit)** vs **puhunan (capital/cost)**.

**Users:**
- **Admin** — store owner. Full access to money, prices, reports, settings, users.
- **Encoder** — helper / bantay. Records stock-in, sales, utang, cash-in/out, and load. Never sees cost prices, profit, or reports.

**Languages:** English and Tagalog, switchable per user at any time.

**UX goal:** Very simple. A busy bantay with one hand free must finish common tasks in 3 taps or fewer.

---

## 2. Tech stack (same foundation as my PondoPal app)

| Layer | Choice |
| --- | --- |
| Mobile | **Expo (React Native) + TypeScript**, Expo Router |
| UI | NativeWind (Tailwind for RN) + React Native Reusables (shadcn-style components) |
| Forms / validation | react-hook-form + zod |
| State / data fetching | TanStack Query (server state) + Zustand (local UI state) |
| Offline storage | WatermelonDB (preferred) or expo-sqlite, with a sync layer to Supabase |
| i18n | i18next + react-i18next + expo-localization |
| Charts | victory-native (or react-native-gifted-charts) |
| Barcode | expo-camera barcode scanning |
| Backend API | **Python 3.12 + FastAPI**, Pydantic v2, SQLAlchemy 2 (async) or supabase-py |
| DB / Auth / Storage | **Supabase** (Postgres, Auth, Row Level Security, Storage for photos) |
| Cache (optional) | Redis for report summaries |
| Tests | Jest + React Native Testing Library (mobile), pytest + httpx (backend), pgTAP or SQL tests for RLS |
| Lint / format | ESLint + Prettier (mobile), Ruff + Black + mypy (backend) |
| DevOps | Docker + docker-compose for backend, GitHub Actions CI (lint, test, build), Trivy image scan, EAS Build for app binaries |

> If anything here conflicts with how PondoPal is set up, ask me before changing it.

---

## 3. Repository structure (4 top-level folders, same as PondoPal)

```
tindapal/
├── frontend/          # Expo app
│   ├── app/           # Expo Router screens
│   ├── components/
│   ├── features/      # products, stock, sales, utang, wallets, reports, expenses, users, settings
│   ├── db/            # offline DB models + sync
│   ├── locales/       # en.json, tl.json
│   ├── lib/           # api client, money utils, auth, i18n setup
│   └── theme/         # colors, typography
├── backend/           # FastAPI
│   ├── app/
│   │   ├── api/       # routers
│   │   ├── services/  # business logic (sales, stock, wallets, reports)
│   │   ├── schemas/   # pydantic models
│   │   ├── core/      # config, auth (Supabase JWT verify), deps
│   │   └── db/
│   ├── tests/
│   └── Dockerfile
├── database/          # Supabase migrations, RLS policies, views, seed data
│   ├── migrations/
│   └── seed.sql
├── misc/              # logo SVGs, docs, CI configs, scripts
└── CLAUDE.md
```

---

## 4. Roles and permissions

| Action | Admin | Encoder |
| --- | --- | --- |
| Add / edit / delete products | Yes | Add only (pending until Admin sets price/approves) |
| Set cost price and selling price | Yes | No |
| Record stock-in | Yes | Yes |
| Record sales | Yes | Yes |
| Void / edit a sale | Yes | Request only (Admin approves) |
| Record utang and utang payments | Yes | Yes |
| Stock adjustment (sira, expired, nawala, recount) | Yes | Request only |
| Record cash-in, cash-out, SIM load | Yes | Yes |
| Set wallet budgets, fees, load prices; top-up / withdraw wallets | Yes | No |
| View wallet balances | Yes | Yes (but not load cost) |
| Record expenses | Yes | No |
| View earnings / tubo / reports | Yes | No (sees only today's sales count) |
| Manage users, invite encoders, reset PINs | Yes | No |
| View audit log | Yes | No |

**Auth:**
- Admin: email + password via Supabase Auth.
- Encoder: account created by Admin; on the shared store phone, encoders pick their name and enter a **4–6 digit PIN** (hashed server-side, rate-limited, lockout after 5 wrong tries).
- Every write is stamped with `created_by` and logged in `audit_logs`.

**Enforcement:** Permissions must be enforced in **Supabase RLS and the FastAPI layer**, not just hidden in the UI. Encoders must not be able to read `cost_price`, `unit_cost`, `load_cost`, profit columns, or report views even by calling the API directly (use separate views / column-level grants for the encoder role).

---

## 5. Core features

### 5.1 Products (Paninda)
- Fields: name, photo, category, barcode (optional), base unit (piraso), optional pack (e.g., 1 kaha = 20 sticks) with pack price, cost price, selling price, stock qty, low-stock level, active flag.
- Show **tubo per piraso** (selling − cost) and margin % to Admin.
- **Tingi support:** one product can be sold per piraso and per pack; stock stored in the smallest unit.
- Category defaults (seed): De Lata, Inumin, Sigarilyo, Kape at Asukal, Noodles, Snacks, Sabon at Shampoo, Condiments, Bigas, Iba pa.

### 5.2 Stock-in (Bagong Dating)
- Record supplier, product, qty, unit cost, date, optional receipt photo.
- Updates stock and recomputes product cost price using **weighted average cost**.

### 5.3 Benta (Sales / POS)
- Product grid with photos + search + barcode scan; tap to add; +/− qty; per-piraso or per-pack toggle.
- Cart drawer with a **big total**, "Bayad" keypad, auto **sukli**.
- Payment type: Cash, GCash/Maya, or Utang (must pick a customer).
- Each `sale_item` saves **unit_price and unit_cost at time of sale** (cost snapshot) so profit is correct forever.
- Prevent selling more than stock (Admin can allow negative stock in settings).
- Void requires Admin; voids restore stock and are audited.

### 5.4 Utang (Listahan)
- Customers with phone, credit limit, running balance.
- Partial payments; warn when over credit limit.
- "Send reminder" builds a share message (text/Messenger) in the user's language with the balance.
- Utang aging (days since oldest unpaid).

### 5.5 Gastos (Expenses) — Admin only
- Categories: Kuryente, Tubig, Renta, Pamasahe/Pamimili, Sira/Expired, Iba pa. Amount, note, date.

### 5.6 Stock adjustments
- Reasons: sira, expired, nawala, recount. Encoder creates as `pending`; Admin approves/rejects. Approved adjustments change stock.

---

## 6. Cash-in / Cash-out and SIM Load (with allocated budget)

E-wallet and load services use their own money pools. Track each as a **wallet with an allocated budget (pondo)**, separate from product stock.

### 6.1 Wallets (Admin sets these up; all editable)
| Wallet type | Holds | Fields |
| --- | --- | --- |
| `gcash` | Store's GCash e-money | allocated_budget, current_balance, low_balance_level |
| `maya` | Store's Maya e-money | same |
| `load` | Retailer/loading app balance for SIM load and promos | same |
| `cash_reserve` | Cash set aside in the drawer for cash-out payouts | same |

Admin can add more wallets (e.g., a second GCash account).

### 6.2 Money movement per transaction
| Transaction | Wallet balance | Cash in drawer | Kita (income) |
| --- | --- | --- | --- |
| Cash-in (customer gives cash, store sends e-money) | − amount | + amount + fee | fee |
| Cash-out (customer sends e-money, store gives cash) | + amount | − amount (from cash_reserve) + fee | fee |
| SIM load / promo | − load_cost | + selling_price | selling_price − load_cost |
| Top-up / replenish (Admin) | + amount | − amount (or external source) | — |
| Withdraw excess (Admin) | − amount | + amount | — |
| Adjustment (Admin, with reason) | ± amount | — | — |

All balance changes happen inside a single DB transaction (a Postgres function / RPC) with row locking, so balances never go out of sync.

### 6.3 Features
1. **Quick-entry screen** with three big buttons: Cash-in, Cash-out, Load. Enter amount + wallet/network; fee and sukli auto-compute.
2. **Fee brackets per wallet** (`wallet_fee_rules`): min_amount, max_amount, fee, applies_to (cash_in / cash_out). Admin-only. Seed with placeholder brackets; I'll set real fees.
3. **Load catalog** (`load_products`): network (Globe/TM, Smart/TNT, DITO), name (e.g., "Regular ₱50", promo names), load_cost, selling_price, is_promo.
4. **Live balance + budget bar** on each wallet card: "₱3,200 of ₱5,000 left"; amber at low_balance_level, red at zero. **Block** a transaction larger than the remaining wallet balance (or cash_reserve for cash-out).
5. **Reference number**: store only the last 4–6 digits of the GCash/Maya reference no. and only the **last 4 digits** of the customer's mobile number (privacy).
6. **Daily wallet reconciliation**: at closing, enter the actual balance from the GCash/Maya/loading app; show expected vs actual and kulang/sobra. Save to `wallet_reconciliations`.
7. **Budget reset / rollover**: Admin can top up back to the allocated budget daily or weekly; show how much top-up was needed.
8. Low-balance push notification to Admin.

---

## 7. Reports (Admin only) — "Ulat"

### 7.1 Daily summary (Admin home)
| Line | Formula |
| --- | --- |
| Kabuuang Benta (Gross sales) | Σ sale_items.line_total (non-void, today) |
| Puhunan ng Nabenta (COGS) | Σ unit_cost × qty |
| Tubo (Gross profit) | Benta − Puhunan |
| Kita sa Serbisyo | Σ cash-in fees + cash-out fees + load profit |
| Gastos | Σ expenses today |
| Malinis na Kita (Net profit) | Tubo + Kita sa Serbisyo − Gastos |
| Margin % | Tubo ÷ Benta × 100 |
| Cash vs E-wallet vs Utang | Sales split by payment_type |
| Wallets | Opening, closing, expected balance per wallet |

### 7.2 Other reports
- Breakdown per product and per category (sort by **tubo**, not just benta).
- Weekly / monthly trend: bars of benta vs tubo per day.
- Inventory value (Σ stock × cost) — total puhunan on the shelf.
- Low stock and slow movers (no sales in N days).
- Utang aging.
- End-of-day **kaha count**: encoder enters actual cash; show expected vs actual.
- Wallet / services report: transactions count, fees earned, top-ups needed.
- Export to PDF and CSV.

Build reports as Postgres **views or SQL functions** (e.g., `daily_summary(store_id, date)`), grouped by date in **Asia/Manila**, callable only by Admin. Cache in Redis if slow.

---

## 8. Database schema (Supabase / Postgres)

Every table has `id uuid pk default gen_random_uuid()`, `store_id uuid` (except child tables), `created_at timestamptz default now()`, and `created_by uuid` where it's a user action. Money = `numeric(12,2)`.

| Table | Key columns |
| --- | --- |
| stores | name, address, owner_id, timezone (default 'Asia/Manila'), allow_negative_stock |
| profiles | id (= auth.users.id), store_id, full_name, role (admin/encoder), language (en/tl), pin_hash, is_active |
| categories | store_id, name |
| products | store_id, category_id, name, barcode, photo_url, base_unit, pack_size, cost_price, selling_price, pack_price, stock_qty, low_stock_level, status (active/pending/archived) |
| stock_ins | store_id, product_id, supplier, qty, unit_cost, receipt_url, created_by |
| stock_adjustments | store_id, product_id, qty_change, reason, status (pending/approved/rejected), created_by, approved_by |
| customers | store_id, name, phone_last4, credit_limit, balance |
| sales | store_id, customer_id null, total, amount_paid, change, payment_type (cash/ewallet/utang), status (ok/void), void_reason, created_by |
| sale_items | sale_id, product_id, qty, sold_as (piece/pack), unit_price, unit_cost, line_total, line_profit |
| utang_payments | customer_id, amount, created_by |
| expenses | store_id, category, amount, note, expense_date, created_by |
| wallets | store_id, name, type (gcash/maya/load/cash_reserve), allocated_budget, current_balance, low_balance_level, is_active |
| wallet_fee_rules | wallet_id, min_amount, max_amount, fee, applies_to (cash_in/cash_out) |
| load_products | store_id, network, name, load_cost, selling_price, is_promo, is_active |
| wallet_transactions | store_id, wallet_id, type (cash_in/cash_out/load/top_up/withdraw/adjust), amount, fee, cost, profit, load_product_id null, ref_last_digits, customer_last4, status (ok/void), note, created_by |
| wallet_reconciliations | wallet_id, date, expected_balance, actual_balance, difference, note, created_by |
| cash_counts | store_id, date, expected_cash, actual_cash, difference, created_by |
| audit_logs | store_id, user_id, action, entity, entity_id, before jsonb, after jsonb |

**Rules:**
- Stock changes ONLY through stock_ins, sale_items, approved stock_adjustments, and voids — via Postgres functions (`record_sale`, `record_stock_in`, `approve_adjustment`, `record_wallet_txn`, `void_sale`) that run atomically and write the audit log.
- RLS on every table: users only see rows of their own `store_id`; encoder role gets restricted views without cost/profit columns.
- Indexes on (store_id, created_at), barcode, and foreign keys.
- Seed: one demo store, an admin and an encoder, ~30 typical sari-sari products with realistic placeholder prices, 4 wallets, sample fee brackets, and a sample load catalog — clearly marked as demo data.

---

## 9. Multilingual (EN / TL)

- `frontend/locales/en.json` and `tl.json`, keys namespaced by feature (`sales.total`, `reports.netProfit`, `wallets.cashIn`).
- Auto-detect phone language on first launch; user's choice saved to `profiles.language` and applied on login.
- "EN | TL" toggle on the login screen and in Settings.
- Use everyday Tagalog shop words, not formal Filipino. Examples:

| Key | English | Tagalog |
| --- | --- | --- |
| sales.title | Sales | Benta |
| products.title | Products | Paninda |
| reports.title | Reports | Ulat |
| reports.grossProfit | Gross profit | Tubo |
| reports.cogs | Cost of goods | Puhunan |
| reports.netProfit | Net profit | Malinis na Kita |
| stock.lowStock | Low stock | Paubos na |
| sales.change | Change | Sukli |
| sales.payment | Payment | Bayad |
| utang.title | Credit | Utang |
| wallets.cashIn | Cash-in | Cash-in |
| wallets.cashOut | Cash-out | Cash-out |
| wallets.load | Load | Load |
| wallets.budget | Allocated budget | Nakalaang Pondo |
| expenses.title | Expenses | Gastos |

- Product names are never translated. Currency always `₱1,250.00` in both languages.
- Add a test that fails if `en.json` and `tl.json` have different keys.

---

## 10. UI / UX

**Principles**
- Bottom tabs (Admin): **Benta · Paninda · Serbisyo (Cash-in/Load) · Utang · Ulat**. Encoder sees the same minus Ulat. Settings via header icon.
- Touch targets ≥ 48 px, large ₱ totals, high contrast (bright store lighting), works in portrait on small Android phones (360 px wide).
- Icons + short labels; product photos on the sell screen.
- One meaning per color: green = OK/tubo, amber = paubos na / low balance, red = utang / kulang / blocked.
- Undo snackbar instead of "Are you sure?" for small actions; confirmation only for voids, deletes, and top-ups.
- Offline indicator (cloud icon) showing synced / pending.
- Light mode default; dark mode supported.

**Key screens**
1. Login / PIN — logo, choose user, PIN pad, EN | TL toggle.
2. Benta — search + barcode, product tile grid, cart drawer, Bayad keypad, big sukli.
3. Paninda — list with stock badges, category filter, "Paubos na" tab, + for new product / stock-in.
4. Serbisyo — wallet cards with budget bars; Cash-in / Cash-out / Load buttons; recent transactions.
5. Utang — customer cards with balance; add payment; send reminder.
6. Ulat (Admin home) — today's summary card, 7-day chart, top 5 most profitable items, wallet summary.
7. Settings — language, users & PINs, store info, wallets & fees, load catalog, low-stock defaults, export.
8. Closing (Pagsasara) — kaha count + wallet reconciliation in one flow.

---

## 11. Branding

- **Logo:** rounded-square app icon in Tindahan Teal with a 4-stripe scalloped awning (alternating Mangga Yellow and Bigas Cream) and a cream shop window containing three rising bars (teal, dark amber, Sili Red) = stock and tubo. Wordmark "Tinda" in teal + "Pal" in dark amber.
- Recreate the icon as SVG in `misc/logo/` using this geometry (viewBox 0 0 120 120):
  - bg `rect 0,0,120,120 rx28 #0F6B5C`
  - awning stripes: paths `M{x} 20 h22 v22 a11 11 0 0 1 -22 0 z` at x = 16, 38, 60, 82, fills #F5B82E / #FFF6E0 alternating
  - window `rect 24,60,72,42 rx7 #FFF6E0`
  - bars: `rect 34,82,13,13 rx3 #0F6B5C`, `rect 53.5,74,13,21 rx3 #E09A12`, `rect 73,66,13,29 rx3 #E4572E`
- Generate app icon, adaptive icon (Android), and splash from it for Expo.

| Token | Hex |
| --- | --- |
| primary (Tindahan Teal) | #0F6B5C |
| accent (Mangga Yellow) | #F5B82E |
| accent-text (dark amber, for text on light) | #C77D00 |
| danger (Sili Red) | #E4572E |
| surface (Bigas Cream) | #FFF6E0 |
| background | #FBF6EC |
| text | #1E2A28 |
| text-muted | #5A6663 |

- Fonts: **Baloo 2 ExtraBold** for the logo/headings, **Inter** for UI text (expo-google-fonts).
- Keep text contrast ≥ 4.5:1.

---

## 12. Phases and acceptance criteria

**Phase 1 — Foundation**
- Monorepo with the 4 folders, CLAUDE.md, `.env.example`, docker-compose (backend + Redis), CI pipeline (lint + test).
- Supabase migrations for `stores`, `profiles`, `categories`; RLS; auth for Admin (email) and Encoder (PIN).
- Expo app shell: navigation, theme tokens, i18n with EN/TL toggle, login screens.
- ✅ Done when: Admin and Encoder can log in, see role-appropriate tabs, and switch languages.

**Phase 2 — MVP selling**
- Products (incl. tingi/pack), stock-in with weighted average cost, Benta/POS with sukli and cost snapshot, daily summary report.
- ✅ Done when: I can run a full store day, and the daily report's Benta − Puhunan = Tubo matches a manual check in tests.

**Phase 3 — Money control**
- Utang + payments, expenses, net profit, stock adjustments with approval, voids, kaha count, audit log.
- **Cash-in / Cash-out / Load wallets** with allocated budgets, fee brackets, load catalog, balance blocking, reconciliation, top-up/withdraw.
- ✅ Done when: closing flow shows correct expected cash and wallet balances, and encoders cannot read cost/profit (RLS tests prove it).

**Phase 4 — Offline + polish**
- Offline-first local DB with sync and conflict handling (server wins for prices; sales/transactions are append-only).
- Barcode scan, product photos (Supabase Storage), low-stock and low-wallet alerts, dark mode.
- ✅ Done when: the app works a full day in airplane mode and syncs correctly afterward.

**Phase 5 — Growth**
- Restock list generator, expiry tracking, price-change history, weekly/monthly trends, PDF/CSV export, daily push summary to Admin, Bluetooth 58 mm receipt printer support, multi-store readiness.
- ✅ Done when: beta builds run via EAS (TestFlight / Play internal testing).

---

## 13. Testing requirements

- Backend: pytest unit tests for every money calculation (sale totals, weighted average cost, fees, load profit, daily summary) and API tests for permissions (encoder gets 403 on admin endpoints).
- Database: RLS tests — encoder cannot select cost/profit columns or other stores' rows.
- Mobile: component tests for POS cart math, sukli, budget blocking, and i18n key parity.
- Aim for ≥ 80% coverage on `backend/app/services`.

---

Start now with **Phase 1**: give me the plan first, then wait for my go.
