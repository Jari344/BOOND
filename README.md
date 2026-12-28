<<<<<<< HEAD
# BOOND — Editorial Full-Stack D2C Platform

> **छोटी सी बूंद, बड़ी सफ़ाई।** · *The Future of Clean Is Here.*

A redesigned, editorial D2C e-commerce platform and full business operations console for **BOOND**, India's creative pocket paper soap brand. Built around the official BOOND brand identity, logo, product lineup, and five signature cutout editions (**Gamer BOOND**, **Travel BOOND**, **Aqua BOOND**, **Nature BOOND**, and **Fashion BOOND**).

---

## Redesign & Upgrade Highlights

### Visual Language & Colour System
- **Editorial Poster Art Direction** featuring oversized overlapping **solid & outlined** display typography (`Syne`, `Space Grotesk`, `Plus Jakarta Sans`, `Noto Sans Devanagari`), generous whitespace, hairline borders, concentric geometric rings, and floating product cutouts.
- **Refined BOOND Palette**:
  - Lemon Cream `#F4F29B` (Hero, How It Works & Final CTA)
  - Warm Cream `#FFF9E9` (Editorial Body)
  - Deep Navy `#073B70` (Primary Ink, Brand Story & Footer)
  - Periwinkle Blue `#7776D8` (Overlapping Accent Typography & Geometric Rings)
  - Water Blue `#168BD2` (Droplets & Aqua Edition)
  - Saffron Orange `#FF851B` (Indian Heritage Accent & CTAs)
- **Minimal Navigation**: BOOND logo on the left; `Shop`, `Collections`, `Our Story` in the center; `Contact`, `Account`, search, and `Cart` on the right.

### True Scroll-Driven Layered Parallax Engine (`public/js/parallax.js`)
A smooth, `requestAnimationFrame`-lerped, GPU-composited (`translate3d`, `rotate`, `scale`) scroll engine supporting mobile damping and `prefers-reduced-motion`:
- **Layer A — Background watermark** (`~0.15x` scroll speed)
- **Layer B — Thin outlined concentric circles** (varying speeds & opposing rotations)
- **Layer C — Oversized solid & outlined typography** (`~0.35x` scroll speed with opposing horizontal drift)
- **Layer D — Central floating BOOND product cluster** (`~0.65x` scroll speed with subtle rotation & scale)
- **Layer E — Foreground water droplets & stamp** (`~1.15x` scroll speed)
- Plus: hairline scroll progress bar, word-by-word scroll-lit introduction headline, dedicated full-bleed alternating parallax bands on `/collections` and `/#collections`.

### Storefront Experience
- **8 Editorial Homepage Sections**: Lemon Parallax Hero, Scroll-Lit Introduction, 5 Signature Collection Bands, Interactive 3-Step *How It Works*, Asymmetrical *Why BOOND*, Deep-Navy Brand Story (*Small Drop. Big Idea.*), Genuine Customer Reviews (zero fake data), and Final CTA.
- **Full E-Commerce Catalog**: `/shop` with category chips, live search & sorting; `/collections` editorial lookbook; dedicated `/products/:slug` PDPs with image zoom gallery, variants, stock badges, specifications, related items, and verified-buyer reviews.
- **Cart, Checkout & Accounts**: Persistent cart drawer & `/cart` page synced to SQLite for signed-in users, free-shipping meter, server-side coupon math (`BOOND10`), Cash on Delivery, **Online Payment Test Mode** with strict HMAC-SHA256 verification, customer accounts, saved addresses, and `/track` order & courier tracking.
- **SEO**: Dynamic server-injected `<title>`, meta description, Open Graph/Twitter cards, JSON-LD `Product` structured data, `/sitemap.xml`, `/robots.txt`, WhatsApp FAB, contact form, newsletter signup, and optional GA4 hook.

### Expanded Admin Console (`/admin`)
Secured by server-side RBAC, salted `scryptSync` password hashing, `HttpOnly; SameSite=Lax` sessions, and **mandatory temporary-password change on first login**:
- **Overview** — Live sales, estimated net profit, orders, expenses, open returns, low product stock, low packaging stock, and 14-day SVG sales chart.
- **Products & Categories** — Full CRUD, variants, stock alerts, pricing, and magic-byte-validated image uploads.
- **Packaging Materials** — Track sleeves, outer boxes, dry pouches, mailers, unit costs (₹), reorder alerts, and linked suppliers.
- **Suppliers** — Manage manufacturers, printers, packaging vendors, lead times, and statuses.
- **Orders** — Search, filter, status progression, courier & AWB tracking, auto stock restoration on cancel, and test-mode refunds.
- **Shipping & Fulfillment** — Dedicated dispatch board to assign couriers, enter tracking IDs, and mark orders Shipped/Delivered.
- **Returns & Refunds** — Log return/replacement/refund requests synced directly with order & payment statuses.
- **Expenses** — Track operational, packaging, shipping, and marketing costs in INR.
- **Customers, Coupons, Reviews, Inbox & Newsletter** — Full store CRM, promo engine, genuine review moderation, inquiry triage, and subscriber list.
- **Business Reports & CSV Exports** — Real-time financial rollups (gross/net sales, discounts, refunds, expenses, net profit estimate, AOV, retail & packaging inventory value) + RFC-4180 formula-safe CSV downloads.
- **Website Content (CMS) & Settings** — Live editing for hero/intro/story/CTA copy, FAQ, banners, shipping fees, COD/test-payment toggles, contacts, and social links.

---

## Architecture
Zero-external-dependency **Node.js 24** full-stack architecture:
- **Backend**: Native `node:http` REST API + SSR SEO injection + `node:crypto` HMAC & `scryptSync` auth.
- **Database**: Built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, atomic transactions, and idempotent column migrations (`users`, `sessions`, `categories`, `products`, `addresses`, `coupons`, `orders`, `order_items`, `order_status_history`, `payments`, `reviews`, `cart_items`, `store_settings`, `contact_messages`, `newsletter_subscribers`, `suppliers`, `packaging_materials`, `expenses`, `returns`).
- **Frontend**: Modular ES-Module SPA with zero build step and instant startup.

---

## Getting Started

### Prerequisites
- **Node.js ≥ 22.5** (verified on Node.js 24.x)

### 1. Environment Variables
```bash
cp .env.example .env
```
Configure strong values for `SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
- `.env` and `data/*.db*` are **gitignored** — never commit credentials to Git.
- On first boot, the initial admin password is hashed via `scryptSync` and flagged with `must_change_password = 1`, forcing a password change on first login before any `/api/admin/*` routes unlock.

### 2. Run Server
```bash
npm start
```
- Storefront: `http://localhost:3000`
- Collections Lookbook: `http://localhost:3000/collections`
- Admin Dashboard: `http://localhost:3000/admin`

### 3. Run End-to-End Smoke Tests
```bash
npm run test:smoke
```
Verifies health, SEO/JSON-LD/sitemap/robots, storefront bootstrap, customer auth & RBAC, server-side cart/coupon math, atomic stock decrement, forged vs valid HMAC payment verification, tracking privacy, verified reviews, forced first-login password change, upload magic-byte checks, product/coupon/supplier/packaging/expense/return CRUD, shipping tracking, reports, and CSV exports.

---

## License
Private brand asset & software for **BOOND**.
=======
# BOOND
>>>>>>> 3cb94c1cb11614a63b53ae5bc614f77ccb135d98
