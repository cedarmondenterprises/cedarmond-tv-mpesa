# Cedarmond TV — M-Pesa Payment Platform (v2)

A production-grade, white-label **Safaricom M-Pesa Daraja (STK Push)** subscription payment platform built with **Fastify 5**, **React 19**, **TypeScript**, **Vite**, **Zod**, and pluggable **SQLite / libSQL / Turso / PostgreSQL** storage.

Designed to run cleanly anywhere — VPS, bare metal Node.js, Docker, Docker Compose, Kubernetes, Render, Railway, Fly.io, Heroku, Coolify, or Dokku — with zero vendor lock-in.

---

## Highlights

- **Modern Framework Stack**
  - Backend: **Fastify 5** (TypeScript, Pino structured logs, Helmet CSP, CORS, Rate Limiting, Cookie Sessions, Zod runtime validation)
  - Frontend: **React 19 + Vite + TypeScript + Lucide Icons** with a responsive daylight-first & dark-mode Vanilla CSS design system
- **Run-Anywhere Storage**
  - Zero-setup **SQLite** file database (`file:./data/cedarmond.db`) out of the box via `@libsql/client`
  - Drop-in **Turso / libSQL** remote edge DB (`libsql://...`)
  - Drop-in **PostgreSQL** (`postgresql://...`) via `pg` — no code changes needed
  - Ephemeral **In-Memory** mode (`:memory:`) for tests
- **Hardened M-Pesa Daraja Integration**
  - Supports both **Paybill (`CustomerPayBillOnline`)** and **Till / Buy Goods (`CustomerBuyGoodsOnline`)** with separate `MPESA_SHORTCODE` and `MPESA_PARTY_B`
  - Single-flight **OAuth 2.0 token caching** with automatic refresh and transient retry
  - **Idempotent monotonic payment state machine** — duplicate callbacks or late STK Queries can never downgrade a `paid` transaction
  - Strict **amount verification**, optional **callback shared-secret token** (`?token=` / `x-callback-token`), and optional **IP allowlist**
  - Friendly error mapping for common Daraja codes (`1`, `1001`, `1019`, `1025`, `1032`, `1037`, `2001`)
  - **HMAC-SHA256 signed outbound webhooks** (`X-Webhook-Signature`) to trigger TV activation, Telegram alerts, or ERP billing on confirmed payment
- **Operations Admin Console (`/admin`)**
  - KPI summary (total & today revenue, paid orders, success rate, pending count)
  - Searchable, filterable transaction ledger with **CSV export** (formula-injection protected)
  - Slide-out **transaction audit timeline** and raw callback JSON inspector
  - Live **Plan CRUD** persisted in the database (create, edit, hide, reorder, delete)
- **Versatile & White-Label**
  - Rebrand completely using environment variables (`APP_NAME`, `APP_HERO_TITLE`, `APP_CURRENCY`, `APP_ACCOUNT_LABEL`, etc.)
  - Seed initial plans via `PLANS_FILE` (see `config/plans.example.json`) or `PLANS_JSON`
  - Single-port full-stack mode (`SERVE_STATIC=true`) or split API + frontend mode (`SERVE_STATIC=false` + `CORS_ORIGINS` + `VITE_API_BASE_URL`)
- **Cloud-Native Health & Deployment**
  - `GET /api/health`, `GET /api/health/live`, `GET /api/health/ready`
  - Graceful `SIGTERM`/`SIGINT` shutdown
  - Ready-to-use `Dockerfile`, `docker-compose.yml`, `docker-compose.postgres.yml`, `render.yaml`, `railway.json`, `fly.toml`, `Procfile`, and GitHub Actions CI

---

## Quick Start (Local)

```bash
npm install
cp .env.example .env
npm run dev
```

- Checkout UI: `http://localhost:5173`
- Admin Console: `http://localhost:5173/admin`
- API Server: `http://127.0.0.1:3000`

### Production Build

```bash
npm run build
npm start
```

Everything is served from a single port: `http://127.0.0.1:3000` (and `/admin`).

---

## Demo Mode Simulator

When live Daraja credentials are empty (or `MPESA_MOCK_MODE=true`), the platform runs safely in **Demo Mode**:
- Use the on-screen **Approve / User Cancelled / Insufficient Funds / Phone Timeout** simulator buttons, **or**
- Wait ~4 seconds for automatic resolution:
  - Normal numbers → **Confirmed (`paid`)** with mock receipt
  - Ending in `0000` → **User Cancelled (`1032`)**
  - Ending in `1111` → **Insufficient Funds (`1`)**
  - Ending in `2222` → **Phone Timeout (`1037`)**

---

## Deploy Anywhere

### Docker Compose (SQLite, zero setup)
```bash
docker compose up --build -d
```

### Docker Compose (PostgreSQL 16)
```bash
docker compose -f docker-compose.postgres.yml up --build -d
```

### Render / Railway / Fly.io / Heroku / Coolify
- **Render**: Connect repo and use `render.yaml` Blueprint
- **Railway**: Connect repo (auto-detects `railway.json` + `Dockerfile`)
- **Fly.io**: `fly launch` / `fly deploy` using `fly.toml`
- **Heroku / Dokku / Coolify**: Uses `Procfile` or `Dockerfile`

---

## Live Daraja Setup

Set these in `.env` or your host's environment variables:

```env
NODE_ENV=production
TRUST_PROXY=true
MPESA_ENV=production          # or sandbox
MPESA_CONSUMER_KEY=...
MPESA_CONSUMER_SECRET=...
MPESA_SHORTCODE=...           # Paybill number or Till Store/Head Office number
MPESA_PARTY_B=...             # Only needed for CustomerBuyGoodsOnline (Till number)
MPESA_PASSKEY=...
MPESA_TRANSACTION_TYPE=CustomerPayBillOnline
MPESA_CALLBACK_URL=https://pay.yourdomain.com/api/mpesa/callback
MPESA_CALLBACK_SECRET=your-long-random-secret
ADMIN_PASSWORD=your-strong-admin-password
SESSION_SECRET=another-long-random-secret
```

When `MPESA_CALLBACK_SECRET` is set, the server automatically appends `?token=...` to the `CallBackURL` sent to Safaricom and rejects unauthenticated callbacks with HTTP `403`.

---

## Verification & Tests

```bash
npm run typecheck   # Strict TypeScript check (server + client)
npm run lint        # ESLint 9 across src/ and tests/
npm test            # Vitest unit & integration suite
npm run build       # Vite client + NodeNext server build
npm run check       # Runs all of the above
```
