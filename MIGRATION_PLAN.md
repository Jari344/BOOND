# BOOND Architecture Audit & Migration Plan

**Date:** 2026-12-29  
**Scope:** Migrate runtime persistence from SQLite (`node:sqlite`) to a Document Database Repository Layer + Vercel Blob media storage, fix existing integration bugs/tech debt, and transform the storefront & admin console to a premium iOS-inspired D2C platform with spring-physics motion.

---

## 1. Existing Codebase Audit

### Current Stack
- **Runtime:** Node.js `v24.22.3` (`type: "module"`, zero external npm dependencies).
- **Server:** Native `node:http` (`server/index.mjs`, ~2,307 lines) wrapped for Vercel Serverless via `api/index.mjs` and `vercel.json`.
- **Current Database:** Built-in `node:sqlite` (`DatabaseSync`) writing to `./data/boond.db` (WAL mode, foreign keys). Ephemeral `/tmp/boond.db` fallback on Vercel.
- **Current Media Storage:** Local disk `./data/uploads/` served at `/uploads/:file`; committed brand/product images live in `public/assets/brand/` and `public/assets/products/`.
- **Authentication:** Custom salted `scryptSync` password hashing (`server/auth.mjs`), SHA-256 hashed session tokens stored in `sessions`, `HttpOnly; SameSite=Lax` cookie (`boond_sid`) + Bearer header read support, forced first-login password change (`must_change_password`), fixed-window in-memory rate limiting.
- **Payments:** Server-side HMAC-SHA256 test-mode gateway (`server/payment.mjs`), never auto-marking orders paid until signature verifies.
- **Frontend:** Modular vanilla ES-Module SPA (`public/index.html`, `public/js/app.js`, `public/js/pages/*`, `public/js/admin/*`, `public/css/{tokens,main,admin,interactions}.css`). No build step.
- **SEO:** Dynamic SSR meta/OG/Twitter/JSON-LD injection (`server/seo.mjs`), `/sitemap.xml`, `/robots.txt`.

### Live Data Snapshot (`data/boond.db` — MUST BE PRESERVED)
| Collection | Rows | Notes |
| --- | ---: | --- |
| `products` | 5 | Live edited prices preserved: Gamer BOOND **₹59**, Travel BOOND **₹49**, Aqua BOOND ₹69, Nature BOOND ₹79, Fashion BOOND ₹85 |
| `categories` | 3 | Lifestyle Editions, Travel & Commute, Everyday Fresh |
| `coupons` | 1 | `BOOND10` (10% off ≥ ₹199, cap ₹100) |
| `store_settings` | 30 | Store copy, FAQ items, shipping rules, social links, contacts |
| `users` | 2 | Both `role: "admin"` (`must_change_password: 0`) — `scrypt` password hashes migrated verbatim |
| `sessions` | 1 | Active session migrated intact |
| Other tables | 0 | `orders`, `order_items`, `order_status_history`, `payments`, `reviews`, `cart_items`, `addresses`, `contact_messages`, `newsletter_subscribers`, `suppliers`, `packaging_materials`, `expenses`, `returns`, `stock_movements` |

### Existing Assets Inventory
- **Brand (`public/assets/brand/`):** `logo-nav.png`, `logo.png`, `logo-original.png`, `favicon.png`, `favicon-64.png`, `banner.{webp,jpg}`, `og-banner.jpg`, `product-collection.{webp,jpg}`, `product-lineup.{webp,jpg}`
- **Products (`public/assets/products/`):** `gamer-boond`, `travel-boond`, `aqua-boond`, `nature-boond`, `fashion-boond` (`.webp`, `.jpg`, `-cut.png`), plus `classic-boond.{webp,jpg}` (unused in seed).
- **Root Cleanup:** Duplicate identical Google verification files `googlea018352d330c3b67 (1).html` and `(2).html` (same MD5 as `googlea018352d330c3b67.html`).

### Broken Functionality & Technical Debt Found
1. **`public/index.html` desync:** `/css/interactions.css` was **not linked**, leaving skeleton shimmer, pill tabs, toggle switches, origin menus, hold-to-confirm, button progress, and inline search CSS unloaded.
2. **Header DOM mismatch:** `index.html` rendered legacy `<a id="account-nav-btn">` and `<div id="search-overlay">`, while `app.js` expected `#account-nav-label` and `#search-expand` inline search controls.
3. **Unresolved merge conflict in `README.md`** (`<<<<<<< HEAD ... >>>>>>>`).
4. **Missing Wishlist feature** across backend, store, cards, PDP, and account page.
5. **Missing gallery image reordering** in Admin Product Editor.
6. **Missing Media Library / managed Blob deletion & replacement UI**, and no real XHR upload progress indicators.
7. **Missing Audit History (`audit_logs`)** for important admin operations (product CRUD, price/stock edits, media upload/replace/delete, order status updates, coupon/category/settings changes).
8. **Double stock-restore hazard:** Cancelling, reopening, and re-cancelling an order could restore stock twice without a `stock_restored` guard flag.
9. **Logout gap:** `destroySession()` only revoked cookie tokens, not `Authorization: Bearer` tokens.
10. **Payment simulation ownership check:** `/api/payments/simulate-test` accepted any valid `provider_order_id` without checking rate limits or requester context.
11. **Settings validation:** `PUT /api/admin/settings` wrote some keys without sanitizing nested arrays/objects or enforcing length limits.
12. **Native `confirm()` dialog** in Product Editor unsaved-changes guard instead of in-app glass dialog.
13. **Hardcoded copy in `home.js`:** `₹69+` metric ignored the live ₹49 minimum price in the DB; intro headline ignored CMS `intro_heading`.
14. **Expenses edit UI missing** even though the backend supports `PUT`.
15. **Security headers:** Missing `Content-Security-Policy` header; missing rate limits on uploads and cart quotes.
16. **Vercel persistence risk:** Runtime used local SQLite on ephemeral `/tmp`; no managed document DB or Vercel Blob integration existed.

---

## 2. Target Architecture

### Strict Separation of Concerns
- **Media Storage (`server/services/blob-storage.mjs`):**
  - **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`, server-side only — never exposed to frontend) for all uploaded product images, banners, gallery images, cutouts, and migrated brand assets.
  - Supports dynamic `@vercel/blob` SDK if installed **or** direct official `https://blob.vercel-storage.com` REST API (`PUT /:pathname`, `POST /delete`).
  - Local dev fallback (`./data/uploads/`) when `BLOB_READ_WRITE_TOKEN` is unset outside Vercel. On Vercel (`VERCEL=1`) without the token, fails loudly with HTTP `503` instead of losing uploads to `/tmp`.
  - Magic-byte MIME verification (PNG/JPEG/WEBP/GIF), 4 MB size limit, unique filenames, safe replacement, reference-checked deletion, and full `media_assets` persistence in the Document DB.
- **Structured Data (`server/db/` + `server/repositories/`):**
  - **NO critical business data stored in Vercel Blob JSON files.**
  - **Production adapter (`server/db/mongo-adapter.mjs`):** MongoDB Atlas via `MONGODB_URI` (true managed document database with ACID replica-set transactions, atomic `$inc` stock guards, and unique indexes).
  - **Local development adapter (`server/db/local-doc-adapter.mjs`):** Atomic file-backed document collections in `./data/docdb/` with serialized async write queue, temp-file + `fsync` + atomic rename, snapshot/rollback transactions, unique index enforcement, and numeric ID sequences for 100% API compatibility.
  - **Repository/Service Layer (`server/repositories/index.mjs`):** Zero SQL anywhere in route handlers (`server/index.mjs`) or SEO renderer (`server/seo.mjs`).
- **One-Way Safe Migration (`server/scripts/migrate-sqlite-to-docdb.mjs`):**
  - Opens `data/boond.db` strictly **read-only** (never modifies or deletes it).
  - Creates a timestamped backup copy before importing.
  - Upserts every document idempotently into the active document store (Local DocDB now; MongoDB Atlas once `MONGODB_URI` is set).
  - Verifies row counts and key product prices/SKUs/admin hashes post-migration.

### Environment Variables
- Required in production (Vercel): `MONGODB_URI`, `MONGODB_DB_NAME`, `BLOB_READ_WRITE_TOKEN`, `SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `PUBLIC_BASE_URL`.
- Optional/bootstrap: `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DOCDB_DIR`, `UPLOADS_DIR`, `PAYMENT_MODE`, `ANALYTICS_MEASUREMENT_ID`.

### Filesystem Rollout & Rollback
1. Keep `data/boond.db` untouched as immutable legacy backup.
2. Migrate to `./data/docdb/` and verify parity with automated check script.
3. Verify zero runtime imports of `node:sqlite` in `server/index.mjs`, `server/seo.mjs`, `server/repositories/`, `server/services/`.
4. Keep `server/scripts/migrate-sqlite-to-docdb.mjs` as the sole reader of legacy SQLite for repeatable migration into MongoDB Atlas.
