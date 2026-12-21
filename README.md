# Cedarmond TV — M-Pesa Daraja Payment Page

A simple, zero-dependency Cedarmond TV subscription checkout powered by the **Safaricom M-Pesa Daraja API** (Lipa Na M-Pesa Online / STK Push).

## Features
- Authoritative server-side subscription plans (`Basic`, `Family`, `VIP Annual`) in KES
- Safaricom Kenyan phone normalization (`07XX`, `01XX`, `2547XX`, `+2547XX`)
- OAuth token caching & STK Push (`CustomerPayBillOnline` or `CustomerBuyGoodsOnline`)
- Real-time callback receiver (`POST /api/mpesa/callback`) with amount verification
- STK Query fallback polling when testing locally
- Printable payment receipt view
- Built-in **Demo Mode** when live Daraja credentials aren't configured yet (simulates STK Push and auto-confirms in ~4 seconds; numbers ending in `0000` simulate cancellation)

## Quick Start

1. Run the server (zero `npm install` required — Node.js 18+ built-ins only):
   ```bash
   cd /data/user/0/com.agy/files/.gemini/antigravity-app/scratch/cedarmond-tv-mpesa
   npm start
   ```
2. Open `http://127.0.0.1:3000` in your browser.

## Run with Docker

Using Docker Compose (works out-of-the-box in Demo Mode, or loads `.env` automatically when present):
```bash
docker compose up --build -d
```

Or with plain Docker:
```bash
docker build -t cedarmond-tv-mpesa .
docker run -d --name cedarmond-tv-mpesa -p 3000:3000 cedarmond-tv-mpesa
# With live Daraja credentials:
# docker run -d --name cedarmond-tv-mpesa -p 3000:3000 --env-file .env cedarmond-tv-mpesa
```

## Configure Real Daraja API Credentials

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in your Safaricom Developer Portal credentials:
   - `MPESA_ENV=sandbox` (or `production`)
   - `MPESA_CONSUMER_KEY` & `MPESA_CONSUMER_SECRET`
   - `MPESA_SHORTCODE` (sandbox default: `174379`)
   - `MPESA_PASSKEY` (sandbox test passkey is already in `.env.example`)
   - `MPESA_CALLBACK_URL` — must be a public **HTTPS** URL ending in `/api/mpesa/callback` (for local testing, expose port `3000` using ngrok or Cloudflare Tunnel).
3. Restart `npm start`. The top-right badge switches from **Demo Mode** to **Daraja Sandbox** or **M-Pesa Live**.

## API Endpoints
- `GET /api/health` — server health & active mode
- `GET /api/config` — public config & plans catalog (never exposes secrets)
- `POST /api/mpesa/stkpush` — initiates Lipa Na M-Pesa STK Push
- `GET /api/mpesa/status/:checkoutRequestId` — polls transaction status (with Daraja STK Query fallback)
- `POST /api/mpesa/callback` — Safaricom callback webhook receiver
