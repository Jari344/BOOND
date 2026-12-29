# BOOND — Premium iOS-Inspired D2C E-Commerce Platform

> **छोटी सी बूंद, बड़ी सफ़ाई।** · *The Future of Clean Is Here.*

A full-stack D2C e-commerce platform and business operations console for **BOOND**, India's sculpted pocket paper soap brand (**Gamer BOOND**, **Travel BOOND**, **Aqua BOOND**, **Nature BOOND**, and **Fashion BOOND**).

---

## Architecture

- **Frontend:** Modular ES-Module SPA styled with an iOS-inspired deep obsidian & warm alabaster design language, Liquid Glass navigation/sheets, and a custom Apple-inspired spring-physics motion engine (`public/js/motion.js`).
- **Backend:** Native Node.js 24 (`server/index.mjs`) with zero mandatory runtime build step, SSR SEO meta/JSON-LD injection (`server/seo.mjs`), HMAC-SHA256 payment verification, and strict RBAC.
- **Document Database Layer (`server/db/` + `server/repositories/`):**
  - Production: **MongoDB Atlas** (`MONGODB_URI`) — managed document DB with unique indexes and transactional stock/order operations.
  - Local dev / offline tests: Atomic file-backed document store (`./data/docdb/`, serialized queue + temp-write/fsync/rename + rollback snapshots).
  - See [MIGRATION_PLAN.md](./MIGRATION_PLAN.md) for the complete SQLite → Document DB migration architecture.
- **Media Storage (`server/services/blob-storage.mjs`):**
  - Production: **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`, strictly server-side).
  - Local dev fallback: `./data/uploads/` with magic-byte validation, unique filenames, XHR upload progress, replacement, and reference-checked deletion.
  - All media metadata is persisted in the `media_assets` document collection.

---

## Quick Start

```bash
cp .env.example .env
# Migrate existing SQLite data (read-only on data/boond.db):
npm run migrate:docdb
# Start server:
npm start
```

### Scripts
- `npm start` — Start server on `PORT` (default `3000`).
- `npm run dev` — Start with file watching.
- `npm run seed` — Idempotently initialize indexes, starter categories/products/settings, and admin bootstrap account.
- `npm run migrate:docdb` — Safely migrate `data/boond.db` (read-only) into the configured document DB (`DOCDB_DIR` or `MONGODB_URI`).
- `npm run blob:upload-assets` — Upload `public/assets/*` brand/product media to Vercel Blob (requires `BLOB_READ_WRITE_TOKEN`).
- `npm run typecheck` — Run syntax and static type checks.
- `npm run build` — Run verification build script (`dist/build-manifest.json` + asset/module integrity checks).
- `npm run test:smoke` — End-to-end API, auth, checkout, HMAC payment, upload, and business CRUD suite.
- `npm run test:products` — Product CRUD, gallery, stock history, safe archiving, and hard-restart persistence suite.
- `npm run test:audit` — Migration parity, Vercel Blob REST contract (mock server), wishlist, audit logs, security headers, and concurrency oversell suite.

---

## Key Environment Variables

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Managed MongoDB Atlas connection string (production) |
| `MONGODB_DB_NAME` | Database name (default `boond`) |
| `DOCDB_DIR` | Local document store directory when `MONGODB_URI` is unset (default `./data/docdb`) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob server-side token (**never** expose to frontend) |
| `SESSION_SECRET` | Cryptographic secret for sessions |
| `PAYMENT_WEBHOOK_SECRET` | HMAC-SHA256 secret for payment callback verification |
| `PUBLIC_BASE_URL` | Canonical origin for SEO, sitemap, and Open Graph tags |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap admin credentials (only used when no admin exists) |

---

## Security
- Salted `scryptSync` password hashing with timing-safe comparison.
- SHA-256 hashed session tokens in `HttpOnly; SameSite=Lax` cookies (`Secure` on HTTPS/Vercel).
- Mandatory password change on first login for bootstrapped admin accounts.
- Server-side price, coupon, shipping, and atomic inventory checks on every order.
- Magic-byte file upload validation (PNG/JPG/WEBP/GIF, 4 MB cap) and CSP security headers.
- Audit log (`audit_logs`) tracking critical admin mutations.

---

## License
Private brand asset & software for **BOOND**.
