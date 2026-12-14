# LightCare — Lightweight Smart Telemedicine Platform

**LightCare** is a full-stack, mobile-first, security-hardened telemedicine platform engineered for **Mangaluru, Karnataka** and surrounding rural villages operating on weak **2G/3G** connectivity.

---

## Key Capabilities

1. **Four Dedicated Portals**
   - **Patient Portal**: Mobile/email login, medical profile, allergies & emergency contact, verified doctor search, conflict-free appointment booking, reschedule/cancellation, audio/video/text consultations, signed PDF prescriptions, private encrypted medical vault, lab test requests, pharmacy support, payment receipts, and verified reviews.
   - **Doctor Portal**: Registration with Medical Council number, private verification document upload, Admin verification status gate (unverified doctors cannot accept real bookings), consultation fee & weekly availability management, consultation room, clinical notes, versioned e-prescriptions, and earnings summary.
   - **Admin Portal**: Aggregated analytics, doctor & hospital verification approval/rejection, user account governance, review moderation, support ticket triage, security & suspicious login audit logs, integration status, and 1-click logical database backup snapshots.
   - **Hospital Portal**: Hospital profile creation, verification documents, department management, and doctor affiliations.

2. **Low-Bandwidth 2G/3G & PWA Engineering**
   - Auto-detects `navigator.connection` (`2g`, `slow-2g`, `saveData`) + manual **2G Lite Mode** toggle (`X-Lite-Mode: 1`).
   - Three consultation modes: **Audio-first** (preferred low-bandwidth WebRTC), **Adaptive Video** (automatic bitrate cap & degradation prompt), and **Text Fallback** (~150-byte JSON packets over WebSocket + PostgreSQL persistence).
   - Client-side `<canvas>` medical image compression (`frontend/src/lib/imageCompressor.ts`) before upload.
   - Gzip/Brotli HTTP compression, code-split Vite chunks, skeleton loaders, and paginated APIs.
   - Installable PWA (`manifest.webmanifest` + `sw.js`) with consent-based IndexedDB offline appointment queue (`idempotencyKey` deduplication). **Sensitive medical records, prescriptions, and auth tokens are never stored in offline Service Worker caches.**

3. **Security & Privacy Controls**
   - Short-lived JWT access tokens + rotating SHA-256 hashed refresh tokens in `user_sessions` (revoked on logout / logout-all / suspension).
   - Brute-force lockout & suspicious login detection logged in `audit_logs`.
   - Magic-byte + MIME + 5 MB size validation (`backend/src/utils/storage.ts`) with private disk storage (`storage/private/`) and HMAC-SHA256 signed time-limited URLs (`/api/v1/files/signed/:token`).
   - Strict medical record access control: only the patient owner and doctors with an active/completed care appointment may inspect records (admins do not get unrestricted clinical document access).
   - PostgreSQL Row-Level Security policies (`database/rls/001_rls_policies.sql`).

4. **Integrations**
   - **Razorpay (India)**: Server-side order creation, mandatory HMAC-SHA256 signature verification, idempotent webhook event tracking (`payment_webhooks`), failure & refund handling, and explicitly labeled Test Sandbox mode when keys are unconfigured.
   - **Google Places API (New) — Mangaluru**: Dynamic nearby hospital search, distance calculation, Google Maps directions, place photo proxy, and a clearly labeled unverified reference directory fallback (with zero fabricated phone numbers or ratings) when `GOOGLE_MAPS_API_KEY` is omitted.
   - **WebRTC + STUN/TURN**: Authenticated WebSocket signaling (`/ws/signaling`) and dynamic ICE server config.

---

## Project Architecture

```text
lightcare/
├── backend/              # Express 5 + TypeScript + WebSocket signaling + PDFKit + OpenAPI
│   ├── src/
│   │   ├── config/       # Environment & integration capability flags
│   │   ├── db/           # PostgreSQL (pg Pool or embedded @electric-sql/pglite) + migrations + seed
│   │   ├── docs/         # OpenAPI 3.0 spec served at /api/docs
│   │   ├── middleware/   # JWT session verification, RBAC, Zod validation, error handling
│   │   ├── routes/       # auth, public, patients, doctors, appointments, consultations, prescriptions, records, payments, hospitals, admin, notifications, support, files
│   │   ├── utils/        # Crypto/HMAC, audit logging, magic-byte private storage, PDF generator
│   │   ├── ws/           # Authenticated WebRTC signaling WebSocket server
│   │   └── tests/        # Vitest + Supertest integration & security tests
├── database/
│   ├── migrations/       # 001_initial_schema.sql (19 core tables) & 002_supporting_modules.sql
│   └── rls/              # 001_rls_policies.sql (PostgreSQL / Supabase RLS policies)
├── frontend/             # React 19 + Vite + Tailwind v4 + TanStack Query + React Router + PWA
└── .env.example          # Environment configuration template
```

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
cd lightcare
pnpm install
```

### 2. Configure Environment (Optional for Local Dev)
```bash
cp .env.example .env
```
By default (when `DATABASE_URL` is empty), LightCare runs **real embedded PostgreSQL (`@electric-sql/pglite`)** stored in `./storage/pglite`. To connect external PostgreSQL or Supabase, set `DATABASE_URL=postgres://...`.

### 3. Run Migrations & Seed Mangaluru Dataset
```bash
pnpm migrate
pnpm seed
```

### 4. Start Development Servers
```bash
pnpm dev
```
- **Frontend**: `http://localhost:5173`
- **Backend API**: `http://localhost:3001`
- **Swagger / OpenAPI Docs**: `http://localhost:3001/api/docs`

### 5. Run Typecheck, Production Build & Full Test Suite
```bash
pnpm typecheck
pnpm build
pnpm test
```

---

## Seeded Evaluation Accounts (Development Only)

| Role | Email / Phone | Password |
| :--- | :--- | :--- |
| **Patient** | `asha.shetty@lightcare.in` / `9845112201` | `Patient@2026` |
| **Verified Doctor** | `dr.kavitha.rao@lightcare.in` / `9845223301` | `Doctor@2026` |
| **Pending Doctor** | `dr.suresh.bhat@lightcare.in` / `9845223305` | `Doctor@2026` |
| **Admin** | `admin@lightcare.in` / `9845000001` | `LightCare@2026` |
| **Hospital Admin** | `hospital.admin@lightcare.in` / `9845334401` | `Hospital@2026` |

---

## Production Deployment Checklist

1. Provision PostgreSQL 15+ (e.g., Supabase) and set `DATABASE_URL`, `NODE_ENV=production`, `ALLOW_DEMO_SEED=false`.
2. Generate 32+ character secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `FILE_SIGNING_SECRET`.
3. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
4. Configure `GOOGLE_MAPS_API_KEY` with **Places API (New)** enabled.
5. Configure `WEBRTC_TURN_URL`, `WEBRTC_TURN_USERNAME`, `WEBRTC_TURN_CREDENTIAL` for NAT traversal on symmetric cellular carriers.
6. Run `pnpm migrate && pnpm build && pnpm start` behind HTTPS (Nginx/Caddy/Cloudflare) with Brotli/Gzip compression enabled.
