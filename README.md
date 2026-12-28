# BOOND — Full-Stack E-Commerce Platform

> **छोटी सी बूंद, बड़ी सफ़ाई।** · *Har Shape Mein Safai.*

A complete, production-ready D2C e-commerce website and secure admin dashboard for **BOOND**, the creative Indian pocket paper soap brand. Built around the official BOOND brand identity, logo, promotional banner, and shaped product photography (`Gamer BOOND`, `Travel BOOND`, `Aqua BOOND`, `Nature BOOND`, and `Fashion BOOND`).

---

## Key Features

### Storefront Experience
- **Brand-faithful design** using the official BOOND logo, promotional banner, product collection imagery, scalloped *jharokha* arch motif, wave dividers, and colour palette (`#073B70`, `#168BD2`, `#E8F5FC`, `#FF851B`, `#FFF9EF`).
- **Smooth Parallax & Motion Engine** — GPU-accelerated scroll parallax, animated water droplets, staggered scroll-triggered reveals, interactive 3-step *How It Works*, and full `prefers-reduced-motion` accessibility support.
- **Database-Driven Catalog & Search** — Real-time filtering by category, search overlay, and sorting.
- **Dedicated Product Detail Pages** — Multi-image gallery with hover/tap zoom, pack variants, quantity selector, live stock badges, specifications table, protective packaging info, related products, and genuine review submission with verified-buyer detection.
- **Cart & Checkout** — Persistent slide-out cart drawer + full `/cart` page (synced to `localStorage` and SQLite for signed-in users), free shipping progress meter, server-side coupon validation (`BOOND10`), Cash on Delivery (toggleable by admin), and **Online Payment Test Mode** with strict HMAC-SHA256 signature verification.
- **Customer Accounts & Order Tracking** — Secure registration/login, saved addresses, order history, and `/track` order status timeline.
- **SEO & Business Tools** — Dynamic server-injected `<title>`, meta descriptions, Open Graph/Twitter cards, JSON-LD `Product` structured data, dynamic `/sitemap.xml` & `/robots.txt`, WhatsApp button, contact form, newsletter signup, and optional GA4 hook.

### Secure Admin Dashboard (`/admin`)
- **Overview KPIs & Chart** — Total sales (₹), total orders, pending orders, products, customers, low-stock alerts, recent orders, and a 14-day SVG sales overview chart.
- **Product & Category CRUD** — Add, edit, delete, toggle featured/active, manage variants & stock, and upload real product images with magic-byte validation.
- **Order Management** — Search, status filter, delivery details, status updates (`Pending`, `Confirmed`, `Processing`, `Shipped`, `Delivered`, `Cancelled`, `Refunded`), automatic stock restoration on cancellation, and test-mode refund recording.
- **Customer Management** — View registered and guest buyers, total spent, and full order history.
- **Discounts & Coupons** — Create percentage or fixed coupons with minimum order, max discount cap, expiry date, and usage limits.
- **Reviews Moderation, Inbox & Newsletter** — Approve/hide/delete genuine customer reviews, triage contact inquiries, and view newsletter subscribers.
- **Website Content (CMS) & Settings** — Update homepage banner, hero headline/copy, promo bar, brand story, FAQ, shipping charges, COD toggle, online test-mode toggle, contact info, social links, and GA4 Measurement ID.

---

## Architecture Note

This project uses a **zero-external-dependency Node.js 24 full-stack architecture**:
- **Backend**: Native `node:http` REST API + server-side SEO HTML injection + RBAC auth (`scryptSync` + `timingSafeEqual` + server-side `HttpOnly` sessions).
- **Database**: Built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, atomic transactions, and relational tables (`users`, `sessions`, `categories`, `products`, `addresses`, `coupons`, `orders`, `order_items`, `order_status_history`, `payments`, `reviews`, `cart_items`, `store_settings`, `contact_messages`, `newsletter_subscribers`).
- **Frontend**: Responsive ES-Module SPA styled with clean BOOND CSS tokens (`mobile`, `tablet`, and `desktop` layouts).

> **Why built-in SQLite?** On Android/Termux shared storage (where symlinks are restricted and PostgreSQL isn't installed), Node.js 24's built-in `node:sqlite` guarantees instant zero-compile startup and full relational persistence while staying completely portable across Linux, macOS, Windows, and VPS hosts.

---

## Project Structure

```text
BOOND/
├── Logo.png                 # Official original brand logo (preserved untouched)
├── banner.png               # Official original banner (preserved untouched)
├── product.png              # Official original collection image (preserved untouched)
├── server/
│   ├── config.mjs           # Environment loader & defaults
│   ├── db.mjs               # SQLite schema, helpers & idempotent seed
│   ├── auth.mjs             # scrypt hashing, sessions, cookies & rate limiter
│   ├── payment.mjs          # Test-mode payment intent & HMAC verification
│   ├── seo.mjs              # Dynamic meta, JSON-LD, sitemap.xml & robots.txt
│   ├── validators.mjs       # Sanitization, Indian phone/PIN & image magic bytes
│   ├── seed.mjs             # Standalone database seed script
│   └── index.mjs            # HTTP server, REST API & static/SPA serving
├── public/
│   ├── index.html           # App shell + SEO injection slot
│   ├── assets/brand/        # Processed logo, favicon, banner & OG assets
│   ├── assets/products/     # Studio-framed crops & transparent cutouts (5 editions)
│   ├── css/                 # Design tokens, storefront & admin styles
│   └── js/                  # Modular SPA, parallax engine, pages & admin console
├── data/                    # SQLite DB & uploaded images (gitignored)
├── tests/
│   └── smoke.mjs            # Automated end-to-end API & security test suite
├── .env.example             # Documented environment variables
└── package.json
```

---

## Getting Started

### Prerequisites
- **Node.js ≥ 22.5** (developed & verified on Node.js 24.x — includes `node:sqlite`)

### 1. Configure Environment Variables
```bash
cp .env.example .env
```
Edit `.env` and set strong values for:
- `SESSION_SECRET` — random 64-char hex string
- `PAYMENT_WEBHOOK_SECRET` — random secret for HMAC payment verification
- `ADMIN_EMAIL` & `ADMIN_PASSWORD` — credentials for your first admin account

> If `ADMIN_PASSWORD` is left blank on first boot, a strong random one-time password is generated and printed in the server console (and written to the gitignored file `data/.admin-bootstrap.txt`).

### 2. Initialize & Seed Database (Optional — also runs automatically on boot)
```bash
npm run seed
```
Seeds the 3 categories, the **5 BOOND editions** (`Gamer BOOND`, `Travel BOOND`, `Aqua BOOND`, `Nature BOOND`, `Fashion BOOND`), starter coupon `BOOND10` (10% off ₹199+), store settings, brand story, and FAQ. **Zero fake reviews or fake orders are seeded.**

### 3. Start the Server
```bash
npm start
```
Then open:
- Storefront: `http://localhost:3000`
- Admin Dashboard: `http://localhost:3000/admin`
- Sitemap: `http://localhost:3000/sitemap.xml`

For development auto-reload:
```bash
npm run dev
```

### 4. Run Automated Smoke Tests
```bash
npm run test:smoke
```
Tests health, SEO/JSON-LD/sitemap/robots, storefront bootstrap, customer auth & RBAC, server-side cart/coupon math, order creation & atomic stock decrement, forged vs valid HMAC payment verification, tracking privacy, verified reviews, contact/newsletter, admin login, image upload magic-byte check, product/coupon CRUD, refund flow, and CMS updates against an isolated temporary database.

---

## Security Highlights
- Passwords hashed with per-user salted `scryptSync` and verified via `crypto.timingSafeEqual`.
- Server-side sessions stored as SHA-256 hashes in SQLite, sent via `HttpOnly; SameSite=Lax` cookies.
- Strict RBAC protecting every `/api/admin/*` route.
- All prices, discounts, shipping fees, and totals calculated exclusively server-side.
- Online payments (`ONLINE_TEST`) **never** mark an order paid without verified HMAC-SHA256 signature confirmation.
- Image uploads validated by binary magic bytes and restricted to 4 MB.
- `.env`, SQLite DB files, and bootstrap credentials are gitignored.

---

## License
Private brand asset & software for **BOOND**.
