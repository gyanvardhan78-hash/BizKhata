# BizKhata — Product Requirements Document

## Original Problem Statement
Mobile-first bookkeeping app for small businesses in India of ALL types (retail, wholesale,
medical, restaurant, service, manufacturing, other). Version 1 only — NO payments, invoices, or GST.
Goal: a non-technical shopkeeper understands everything in seconds (big buttons, simple words, few taps).

## User Choices (confirmed)
- Native Expo app (also runs on web preview). Brand colour: Royal Blue (#2563EB).
- Auth: Emergent-managed Google Sign-In (no passwords).
- Strictly the listed V1 features.

## Architecture
- Frontend: Expo Router (React Native), @tanstack/react-query, react-native-gifted-charts,
  Noto Sans + Noto Sans Devanagari fonts, i18n (en/hi JSON), theme tokens in src/theme.ts.
- Backend: FastAPI + MongoDB (motor). All routes under /api. Session-token auth (7-day) via
  Emergent Google OAuth exchange. Owner email in env `OWNER_EMAIL` (server-side only).
- Data isolation: every customer query scoped by user_id; role checks on every endpoint.
  Soft deletes (deleted_at) everywhere. Central PLANS feature-flag config.

## User Personas
1. Shopkeeper (customer) — records daily sales/expenses, tracks stock, views profit.
2. App Owner — views aggregate analytics only (counts/trends), manages customer plans/trials.

## Core Requirements (static)
- Google-only login; owner vs customer roles enforced on backend.
- Onboarding (name/type/language) + auto 14-day trial; trial-ended => read-only.
- Plan field trial/basic/standard/pro + feature flags + 100-product trial limit.
- Full EN/HI toggle (all text from translation files); ₹1,25,000 format; DD/MM/YYYY.
- Home dashboard, Sales, Expenses, Inventory, Reports, Owner Admin, Settings.
- Input validation, confirm-before-delete, CSV export, Privacy/Terms.

## Implemented (2026-10-03)
- [x] Emergent Google Auth (login/session/me/logout), owner bypass via OWNER_EMAIL env.
- [x] Onboarding + 14-day trial; trial strip + trial-ended read-only lock (backend + UI).
- [x] Plans/feature-flag config; owner change-plan & extend-trial.
- [x] EN/HI instant toggle app-wide; Indian ₹ + DD/MM/YYYY formatting; Devanagari font.
- [x] Home: trial days, Today's Sales/Expenses/Profit (green/red), Add Sale/Expense/Stock,
      low-stock/expiring/expired alert strip, last 5 entries, pull-to-refresh.
- [x] Sales CRUD (stock auto-reduces by qty; restores on edit/delete), date filters.
- [x] Expenses CRUD incl custom categories, date filters.
- [x] Inventory CRUD, search, optional batch/expiry (pre-enabled for Medical), alerts, 100 limit.
- [x] Reports: date filters, totals, net profit + margin, sales-vs-expenses line chart,
      expenses-by-category donut.
- [x] Owner Admin: total users, signups (today/7/30), by type, by plan, trial users,
      active vs inactive, user list with change-plan/extend-trial. Counts/trends only.
- [x] Per-business data isolation + validation + confirm dialogs + CSV export + Privacy/Terms.
- [x] "Load sample data" / "Clear sample data". Friendly empty + loading states.
- [x] Verified: 31/31 backend tests pass; frontend flows verified via screenshots.

## Backlog (future versions)
- P1: Native date pickers for date/expiry fields (currently YYYY-MM-DD text inputs).
- P2 (V2): Payments/subscription checkout (Stripe/RevenueCat), invoices, GST.
- P2: Refactor server.py into feature routers.
- P2: Offline cache / sync.

## Next Tasks
- Await user feedback / next feature requests.
