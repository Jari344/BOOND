import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.mjs';
import { hashPassword } from './auth.mjs';
import { safeJsonParse } from './validators.mjs';

let activeDbPath = config.dbPath;
let activeUploadsDir = config.uploadsDir;

try {
  fs.mkdirSync(path.dirname(activeDbPath), { recursive: true });
  fs.mkdirSync(activeUploadsDir, { recursive: true });
} catch (err) {
  if (process.env.VERCEL && (err?.code === 'EROFS' || err?.code === 'EACCES' || err?.code === 'EPERM')) {
    console.warn(`[BOOND] Path not writable on Vercel (${err.code}); falling back to /tmp storage.`);
    activeDbPath = '/tmp/boond.db';
    activeUploadsDir = '/tmp/uploads';
    fs.mkdirSync(path.dirname(activeDbPath), { recursive: true });
    fs.mkdirSync(activeUploadsDir, { recursive: true });
  } else {
    throw err;
  }
}

let dbInstance;
try {
  dbInstance = new DatabaseSync(activeDbPath);
} catch (err) {
  if (process.env.VERCEL && activeDbPath !== '/tmp/boond.db') {
    console.warn(`[BOOND] Failed to open SQLite at configured path (${err?.code || err?.message}); falling back to /tmp/boond.db.`);
    activeDbPath = '/tmp/boond.db';
    dbInstance = new DatabaseSync(activeDbPath);
  } else {
    throw err;
  }
}
export const db = dbInstance;
export { activeDbPath, activeUploadsDir };
globalThis.__boond = { db, uploads: activeUploadsDir };

// Enable strict integrity & WAL performance
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'admin')),
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      user_agent TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category_id INTEGER,
      sku TEXT NOT NULL UNIQUE,
      shape_style TEXT DEFAULT '',
      tagline TEXT DEFAULT '',
      short_description TEXT NOT NULL,
      description TEXT NOT NULL,
      price_inr REAL NOT NULL CHECK(price_inr >= 0),
      compare_at_price_inr REAL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
      low_stock_threshold INTEGER NOT NULL DEFAULT 15,
      sheet_count INTEGER NOT NULL DEFAULT 50,
      weight_grams REAL DEFAULT 25,
      dimensions TEXT DEFAULT '',
      packaging_info TEXT DEFAULT '',
      usage_notes TEXT DEFAULT '',
      specifications_json TEXT NOT NULL DEFAULT '[]',
      variants_json TEXT NOT NULL DEFAULT '[]',
      image_url TEXT NOT NULL,
      cutout_url TEXT DEFAULT '',
      gallery_json TEXT NOT NULL DEFAULT '[]',
      accent_color TEXT DEFAULT '#168BD2',
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address_line TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT DEFAULT '',
      type TEXT NOT NULL CHECK(type IN ('PERCENT', 'FIXED')),
      value REAL NOT NULL CHECK(value > 0),
      min_order_inr REAL NOT NULL DEFAULT 0,
      max_discount_inr REAL DEFAULT 0,
      expires_at TEXT DEFAULT '',
      usage_limit INTEGER DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      address_line TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode TEXT NOT NULL,
      subtotal_inr REAL NOT NULL,
      discount_inr REAL NOT NULL DEFAULT 0,
      shipping_inr REAL NOT NULL DEFAULT 0,
      total_inr REAL NOT NULL,
      coupon_code TEXT DEFAULT '',
      payment_method TEXT NOT NULL CHECK(payment_method IN ('COD', 'ONLINE_TEST')),
      payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(payment_status IN ('PENDING', 'AWAITING_VERIFICATION', 'VERIFIED', 'FAILED', 'REFUNDED')),
      order_status TEXT NOT NULL DEFAULT 'Pending' CHECK(order_status IN ('Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Refunded')),
      courier_name TEXT DEFAULT '',
      tracking_number TEXT DEFAULT '',
      shipped_at TEXT DEFAULT '',
      delivered_at TEXT DEFAULT '',
      tracking_note TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      variant_label TEXT DEFAULT '',
      unit_price_inr REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      line_total_inr REAL NOT NULL,
      image_url TEXT DEFAULT '',
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      note TEXT DEFAULT '',
      changed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      provider TEXT NOT NULL,
      provider_order_id TEXT NOT NULL UNIQUE,
      provider_payment_id TEXT DEFAULT '',
      amount_inr REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL CHECK(status IN ('CREATED', 'PENDING', 'VERIFIED', 'FAILED', 'REFUNDED')),
      signature_verified INTEGER NOT NULL DEFAULT 0,
      refund_id TEXT DEFAULT '',
      raw_event_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      user_id INTEGER,
      author_name TEXT NOT NULL,
      author_email TEXT DEFAULT '',
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      title TEXT DEFAULT '',
      comment TEXT NOT NULL,
      is_verified_purchase INTEGER NOT NULL DEFAULT 0,
      is_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      variant_label TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, product_id, variant_label),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'Read', 'Resolved')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact_person TEXT DEFAULT '',
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      city TEXT DEFAULT '',
      category TEXT DEFAULT 'Packaging',
      lead_time_days INTEGER NOT NULL DEFAULT 7,
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Paused', 'Archived')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS packaging_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      sku TEXT NOT NULL UNIQUE,
      category TEXT DEFAULT 'Sleeve',
      unit TEXT NOT NULL DEFAULT 'pcs',
      stock_qty INTEGER NOT NULL DEFAULT 0 CHECK(stock_qty >= 0),
      reorder_level INTEGER NOT NULL DEFAULT 100 CHECK(reorder_level >= 0),
      unit_cost_inr REAL NOT NULL DEFAULT 0 CHECK(unit_cost_inr >= 0),
      supplier_id INTEGER,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Operations',
      amount_inr REAL NOT NULL CHECK(amount_inr >= 0),
      incurred_on TEXT NOT NULL DEFAULT (date('now')),
      vendor TEXT DEFAULT '',
      payment_mode TEXT DEFAULT 'UPI',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      order_number TEXT NOT NULL,
      reason TEXT NOT NULL,
      resolution TEXT NOT NULL DEFAULT 'Refund' CHECK(resolution IN ('Refund', 'Replacement', 'Store Credit')),
      refund_amount_inr REAL NOT NULL DEFAULT 0 CHECK(refund_amount_inr >= 0),
      status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested', 'Approved', 'Processing', 'Completed', 'Rejected')),
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      previous_stock INTEGER NOT NULL,
      new_stock INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT 'adjustment',
      note TEXT DEFAULT '',
      reference_order TEXT DEFAULT '',
      changed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active, is_featured);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
    CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id, is_approved);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(incurred_on);
    CREATE INDEX IF NOT EXISTS idx_returns_order ON returns(order_id);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, id DESC);
  `);

  // Safe idempotent column migrations for existing databases
  const ensureColumn = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };
  ensureColumn('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'courier_name', "TEXT DEFAULT ''");
  ensureColumn('orders', 'tracking_number', "TEXT DEFAULT ''");
  ensureColumn('orders', 'shipped_at', "TEXT DEFAULT ''");
  ensureColumn('orders', 'delivered_at', "TEXT DEFAULT ''");
  ensureColumn('products', 'tagline', "TEXT DEFAULT ''");
  ensureColumn('products', 'discount_percent', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('products', 'seo_title', "TEXT DEFAULT ''");
  ensureColumn('products', 'seo_description', "TEXT DEFAULT ''");
  ensureColumn('products', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');

  // Ensure sensible default taglines and discount_percent for starter editions if blank
  const starterTaglines = {
    'gamer-boond': 'Game On, Germs Gone!',
    'travel-boond': 'Safar Mein Safai!',
    'aqua-boond': 'Freshness Har Pal!',
    'nature-boond': 'Prakriti Jaisi Taazgi!',
    'fashion-boond': 'Style Bhi, Safai Bhi!',
  };
  for (const [slug, tl] of Object.entries(starterTaglines)) {
    db.prepare("UPDATE products SET tagline = ? WHERE slug = ? AND (tagline IS NULL OR tagline = '')").run(tl, slug);
  }
  db.prepare(`
    UPDATE products
    SET discount_percent = ROUND(((compare_at_price_inr - price_inr) / compare_at_price_inr) * 100, 1)
    WHERE compare_at_price_inr > price_inr AND (discount_percent IS NULL OR discount_percent = 0)
  `).run();
}

export function recordStockMovement({ productId, delta, previousStock, newStock, reason = 'adjustment', note = '', referenceOrder = '', changedBy = null }) {
  db.prepare(`
    INSERT INTO stock_movements (product_id, delta, previous_stock, new_stock, reason, note, reference_order, changed_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(productId, Number(delta), Number(previousStock), Number(newStock), String(reason || 'adjustment'), String(note || ''), String(referenceOrder || ''), changedBy || null);
}

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value_json FROM store_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  return safeJsonParse(row.value_json, fallback);
}

export function setSetting(key, value) {
  db.prepare(`
    INSERT INTO store_settings (key, value_json, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')
  `).run(key, JSON.stringify(value));
}

export function getAllSettings() {
  const rows = db.prepare('SELECT key, value_json FROM store_settings').all();
  const out = {};
  for (const r of rows) {
    out[r.key] = safeJsonParse(r.value_json, null);
  }
  return out;
}

export function seedDatabase({ forceLogAdmin = false } = {}) {
  initSchema();

  // 1. Seed default categories (idempotent)
  const categoriesData = [
    { name: 'Lifestyle Editions', slug: 'lifestyle-editions', description: 'Expressive everyday pocket shapes for gamers, creators, and style lovers.', sort_order: 1 },
    { name: 'Travel & Commute', slug: 'travel-commute', description: 'Pocket-slim paper soap editions made for trains, metros, flights, and road trips.', sort_order: 2 },
    { name: 'Everyday Fresh', slug: 'everyday-fresh', description: 'Classic, minimal, and nature-inspired shapes for daily carry.', sort_order: 3 },
  ];
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, slug, description, sort_order)
    VALUES (?, ?, ?, ?)
  `);
  for (const c of categoriesData) {
    insertCat.run(c.name, c.slug, c.description, c.sort_order);
  }
  const catBySlug = Object.fromEntries(
    db.prepare('SELECT id, slug FROM categories').all().map((c) => [c.slug, c.id])
  );

  // 2. Seed exact 5 requested BOOND products (only if products table is empty so admin edits persist)
  const prodCount = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
  if (prodCount === 0) {
    const commonGallery = ['/assets/brand/product-lineup.webp', '/assets/brand/product-collection.webp'];
    const productsData = [
      {
        name: 'Gamer BOOND',
        slug: 'gamer-boond',
        category_id: catBySlug['lifestyle-editions'],
        sku: 'BND-GAM-01',
        shape_style: 'Gaming Controller',
        short_description: 'Deep navy gaming controller shaped pocket paper soap built for college bags, LAN nights, and daily carry.',
        description: 'Meet the edition designed for late-night squads, campus cafés, and everyday adventures. Gamer BOOND packs ultra-thin, water-activated paper soap sheets inside a playful deep-navy controller case that slips straight into your jeans pocket or tech pouch. One quick sheet, a splash of water, and you are ready to get back to the game feeling fresh.',
        price_inr: 79,
        compare_at_price_inr: 99,
        stock: 120,
        low_stock_threshold: 20,
        sheet_count: 50,
        weight_grams: 24,
        dimensions: '7.4 × 5.2 × 0.8 cm',
        packaging_info: 'Individually wrapped moisture-resistant rigid pocket case with flip-safe edges.',
        usage_notes: 'Keep hands dry when pulling a single sheet. Place on palm, add water, lather gently, and rinse clean.',
        specifications_json: JSON.stringify([
          { label: 'Edition Shape', value: 'Gaming Controller' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Case Material', value: 'Protective matte pocket sleeve' },
          { label: 'Portability', value: 'Wallet, pouch & backpack friendly' },
          { label: 'Fragrance Note', value: 'Crisp Cool Aqua' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ]),
        variants_json: JSON.stringify([
          { label: 'Single Pack (50 Sheets)', price_inr: 79 },
          { label: 'Duo Pack (2 × 50 Sheets)', price_inr: 149 },
          { label: 'Squad Pack (4 × 50 Sheets)', price_inr: 279 },
        ]),
        image_url: '/assets/products/gamer-boond.webp',
        cutout_url: '/assets/products/gamer-boond-cut.png',
        gallery_json: JSON.stringify(['/assets/products/gamer-boond.webp', ...commonGallery]),
        accent_color: '#073B70',
        is_featured: 1,
      },
      {
        name: 'Travel BOOND',
        slug: 'travel-boond',
        category_id: catBySlug['travel-commute'],
        sku: 'BND-TRV-02',
        shape_style: 'Indian Railway Ticket',
        short_description: 'Nostalgic Indian railway ticket shaped paper soap crafted for trains, metros, buses, and weekend getaways.',
        description: 'Inspired by the unmistakable joy of an Indian rail journey, Travel BOOND turns a classic ticket silhouette into your smartest commute companion. Lighter than a coin and flat enough for any shirt pocket, sling bag, or wallet card slot—ideal when public washrooms are out of liquid soap.',
        price_inr: 89,
        compare_at_price_inr: 119,
        stock: 95,
        low_stock_threshold: 20,
        sheet_count: 50,
        weight_grams: 22,
        dimensions: '5.5 × 8.2 × 0.7 cm',
        packaging_info: 'Protective perforated-style ticket outer sleeve with inner dry-seal pouch.',
        usage_notes: 'Ideal for train platforms, highway dhabas, and flights (zero liquid carry-on hassles). Store closed away from splashes.',
        specifications_json: JSON.stringify([
          { label: 'Edition Shape', value: 'Indian Railway Ticket' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Cabin Friendly', value: 'Yes — solid dry paper sheets' },
          { label: 'Ideal For', value: 'Trains, metros, road trips & flights' },
          { label: 'Fragrance Note', value: 'Fresh Morning Breeze' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ]),
        variants_json: JSON.stringify([
          { label: 'Single Pack (50 Sheets)', price_inr: 89 },
          { label: 'Trip Pack (2 × 50 Sheets)', price_inr: 165 },
          { label: 'Family Journey Pack (4 × 50)', price_inr: 310 },
        ]),
        image_url: '/assets/products/travel-boond.webp',
        cutout_url: '/assets/products/travel-boond-cut.png',
        gallery_json: JSON.stringify(['/assets/products/travel-boond.webp', ...commonGallery]),
        accent_color: '#FF851B',
        is_featured: 1,
      },
      {
        name: 'Aqua BOOND',
        slug: 'aqua-boond',
        category_id: catBySlug['everyday-fresh'],
        sku: 'BND-AQU-03',
        shape_style: 'Water Bottle',
        short_description: 'Iconic blue water bottle shaped paper soap delivering crisp, refreshing everyday handwashing on the move.',
        description: 'Our signature everyday shape celebrates the simple promise behind BOOND — a tiny drop, a big clean. Shaped like a sleek aqua bottle, this lightweight pocket pack holds 50 quick-dissolving soap sheets that turn ordinary tap water into a smooth, comfortable wash anywhere you go.',
        price_inr: 69,
        compare_at_price_inr: 89,
        stock: 150,
        low_stock_threshold: 25,
        sheet_count: 50,
        weight_grams: 20,
        dimensions: '4.6 × 8.5 × 0.7 cm',
        packaging_info: 'Individual protective aqua-blue flip sleeve designed to resist daily pocket wear.',
        usage_notes: 'Take one dry sheet, add water, rub palms together for a gentle lather, and rinse.',
        specifications_json: JSON.stringify([
          { label: 'Edition Shape', value: 'Water Bottle' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Finish', value: 'Soft-touch aqua matte' },
          { label: 'Case Profile', value: 'Slim vertical pocket format' },
          { label: 'Fragrance Note', value: 'Pure Aqua Splash' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ]),
        variants_json: JSON.stringify([
          { label: 'Single Pack (50 Sheets)', price_inr: 69 },
          { label: 'Twin Pack (2 × 50 Sheets)', price_inr: 129 },
          { label: 'Value Pack (5 × 50 Sheets)', price_inr: 299 },
        ]),
        image_url: '/assets/products/aqua-boond.webp',
        cutout_url: '/assets/products/aqua-boond-cut.png',
        gallery_json: JSON.stringify(['/assets/products/aqua-boond.webp', ...commonGallery]),
        accent_color: '#168BD2',
        is_featured: 1,
      },
      {
        name: 'Nature BOOND',
        slug: 'nature-boond',
        category_id: catBySlug['everyday-fresh'],
        sku: 'BND-NAT-04',
        shape_style: 'Fresh Leaf',
        short_description: 'Vibrant leaf-shaped paper soap inspired by calm mornings, garden freshness, and light everyday comfort.',
        description: 'Clean, bright, and unmistakably refreshing. Nature BOOND pairs a sculptural green leaf silhouette with thin, single-use paper soap sheets tailored for handbags, office desks, picnics, and everyday errands. Easy to gift, effortless to carry, and genuinely enjoyable to use.',
        price_inr: 79,
        compare_at_price_inr: 99,
        stock: 85,
        low_stock_threshold: 15,
        sheet_count: 50,
        weight_grams: 21,
        dimensions: '5.4 × 8.0 × 0.7 cm',
        packaging_info: 'Protective leaf-contoured dry case keeping every sheet crisp until needed.',
        usage_notes: 'Pull one sheet with dry fingers. Dissolves smoothly under normal running water.',
        specifications_json: JSON.stringify([
          { label: 'Edition Shape', value: 'Green Leaf' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Ideal For', value: 'Totes, desks, picnics & gifting' },
          { label: 'Texture', value: 'Quick-dissolving thin paper sheet' },
          { label: 'Fragrance Note', value: 'Fresh Green Dew' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ]),
        variants_json: JSON.stringify([
          { label: 'Single Pack (50 Sheets)', price_inr: 79 },
          { label: 'Duo Pack (2 × 50 Sheets)', price_inr: 149 },
          { label: 'Combo Gift (4 × 50 Sheets)', price_inr: 285 },
        ]),
        image_url: '/assets/products/nature-boond.webp',
        cutout_url: '/assets/products/nature-boond-cut.png',
        gallery_json: JSON.stringify(['/assets/products/nature-boond.webp', ...commonGallery]),
        accent_color: '#439724',
        is_featured: 1,
      },
      {
        name: 'Fashion BOOND',
        slug: 'fashion-boond',
        category_id: catBySlug['lifestyle-editions'],
        sku: 'BND-FSH-05',
        shape_style: 'Classic T-Shirt',
        short_description: 'Deep navy T-shirt shaped paper soap with bold sky stripes — designed for style-first daily carry.',
        description: 'Everyday essentials deserve great design too. Fashion BOOND comes dressed in a sharp navy jersey silhouette with sporty sky-blue stripes, turning your everyday pocket soap into a conversation starter at college, cafés, shopping trips, and weekend hangouts.',
        price_inr: 85,
        compare_at_price_inr: 109,
        stock: 70,
        low_stock_threshold: 15,
        sheet_count: 50,
        weight_grams: 23,
        dimensions: '6.6 × 7.6 × 0.7 cm',
        packaging_info: 'Individual protective navy jersey case built to stay neat inside pockets and purses.',
        usage_notes: 'Keep away from direct moisture inside the case. Take one sheet with dry hands and rinse with water.',
        specifications_json: JSON.stringify([
          { label: 'Edition Shape', value: 'Classic T-Shirt' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Design Finish', value: 'Deep navy with sky stripes' },
          { label: 'Ideal For', value: 'Handbags, street carry & gifting' },
          { label: 'Fragrance Note', value: 'Crisp Cotton Fresh' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ]),
        variants_json: JSON.stringify([
          { label: 'Single Pack (50 Sheets)', price_inr: 85 },
          { label: 'Style Duo (2 × 50 Sheets)', price_inr: 159 },
          { label: 'Wardrobe Pack (4 × 50 Sheets)', price_inr: 299 },
        ]),
        image_url: '/assets/products/fashion-boond.webp',
        cutout_url: '/assets/products/fashion-boond-cut.png',
        gallery_json: JSON.stringify(['/assets/products/fashion-boond.webp', ...commonGallery]),
        accent_color: '#0D4C8A',
        is_featured: 1,
      },
    ];

    const insertProd = db.prepare(`
      INSERT INTO products (
        name, slug, category_id, sku, shape_style, short_description, description,
        price_inr, compare_at_price_inr, stock, low_stock_threshold, sheet_count,
        weight_grams, dimensions, packaging_info, usage_notes,
        specifications_json, variants_json, image_url, cutout_url, gallery_json,
        accent_color, is_featured, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    for (const p of productsData) {
      insertProd.run(
        p.name, p.slug, p.category_id, p.sku, p.shape_style, p.short_description, p.description,
        p.price_inr, p.compare_at_price_inr, p.stock, p.low_stock_threshold, p.sheet_count,
        p.weight_grams, p.dimensions, p.packaging_info, p.usage_notes,
        p.specifications_json, p.variants_json, p.image_url, p.cutout_url, p.gallery_json,
        p.accent_color, p.is_featured
      );
    }
  }

  // 3. Seed one starter coupon (editable/removable by admin)
  const couponCount = db.prepare('SELECT COUNT(*) AS cnt FROM coupons').get().cnt;
  if (couponCount === 0) {
    db.prepare(`
      INSERT INTO coupons (code, description, type, value, min_order_inr, max_discount_inr, expires_at, usage_limit, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run('BOOND10', 'Welcome offer: 10% off orders above ₹199', 'PERCENT', 10, 199, 100, '', 500);
  }

  // 4. Seed store settings & CMS content (idempotent per key)
  const defaults = {
    store_name: 'BOOND',
    tagline_hi: 'छोटी सी बूंद, बड़ी सफ़ाई।',
    tagline_secondary: 'Har Shape Mein Safai.',
    logo_url: '/assets/brand/logo-nav.png',
    banner_url: '/assets/brand/banner.webp',
    currency: 'INR',
    currency_symbol: '₹',
    shipping_flat_inr: 49,
    free_shipping_above_inr: 299,
    cod_enabled: true,
    online_payment_test_enabled: true,
    payment_mode: config.paymentMode,
    promo_bar_text: 'Free shipping across India on orders above ₹299 • Use code BOOND10 for 10% off ₹199+',
    hero_heading: 'THE FUTURE OF CLEAN IS HERE',
    hero_subheading: 'Discover a new way to carry everyday cleanliness. Different shapes, one fresh idea.',
    intro_heading: 'NOT JUST SOAP. A LITTLE IDEA THAT GOES A LONG WAY.',
    intro_text: 'BOOND brings a creative twist to everyday handwashing with uniquely shaped, portable paper soap products. Thoughtfully sized for pockets, wallets, college bags, and long train journeys — because staying fresh should feel fun, effortless, and proudly modern Indian.',
    showcase_heading: 'Different Shapes. One Fresh Idea.',
    showcase_text: 'From a gaming controller to an iconic Indian railway ticket, every BOOND case slips effortlessly into your routine while keeping 50 ultra-thin soap sheets crisp and dry inside.',
    story_heading: 'SMALL DROP. BIG IDEA.',
    cta_heading: 'READY FOR A FRESH NEW IDEA?',
    story_paragraphs: [
      'It started with a very ordinary moment on an Indian commute: dusty hands after a busy day, a crowded washbasin, and an empty soap dispenser. Carrying a bulky liquid bottle never made sense — and dull paper soap packets rarely sparked a smile.',
      'So we asked a simple question: why should something we carry every single day look boring? What if everyday handwashing felt fresh, expressive, and uniquely ours — shaped like the things young India actually loves?',
      'That spark became BOOND. Designed with compact, individual protective cases and thin, water-activated soap sheets, each edition fits right into your pocket, sling bag, or travel pouch. Small enough to forget it is there — until the exact moment you need it.',
    ],
    faq_items: [
      {
        q: 'How do I use BOOND paper soap?',
        a: 'Make sure your hands are dry, take out a single sheet from the protective case, place it on your palm, add clean water, rub your hands gently to create a smooth lather, and rinse well.',
      },
      {
        q: 'How many sheets are included in each pack?',
        a: 'Every standard single BOOND edition pack includes 50 ultra-thin, single-use paper soap sheets. Multi-packs (Duo, Trip, and Squad packs) multiply that count accordingly.',
      },
      {
        q: 'How is the product packaged?',
        a: 'Each BOOND shape comes inside its own individually wrapped, moisture-resistant rigid pocket sleeve designed to keep the paper soap sheets flat, neat, and protected inside pockets, wallets, and bags.',
      },
      {
        q: 'How should BOOND be stored?',
        a: 'Close the protective case securely after taking a sheet and store it in a cool, dry place away from direct water splashes or humid bathrooms. Always pull out sheets with dry fingers.',
      },
      {
        q: 'How do shipping and delivery work across India?',
        a: 'Orders are usually dispatched within 1–2 business days. Standard delivery takes 3–7 working days across serviceable Indian PIN codes. Flat shipping is ₹49 and free on orders above ₹299.',
      },
      {
        q: 'What is your return and refund policy?',
        a: 'For hygiene reasons, opened personal-care packs cannot be returned. However, if you receive a damaged, defective, or incorrect item, contact us within 48 hours of delivery with photos and we will arrange a replacement or refund promptly.',
      },
    ],
    contact_email: 'hello@boond.in',
    contact_phone: '+91 98765 43210',
    whatsapp_number: '919876543210',
    business_address: 'Jaipur, Rajasthan, India',
    social_links: {
      instagram: 'https://instagram.com/',
      facebook: 'https://facebook.com/',
      youtube: 'https://youtube.com/',
      whatsapp: 'https://wa.me/919876543210',
    },
    analytics_measurement_id: config.analyticsMeasurementId || '',
    featured_product_slugs: ['gamer-boond', 'travel-boond', 'aqua-boond', 'nature-boond', 'fashion-boond'],
  };

  for (const [k, v] of Object.entries(defaults)) {
    const exists = db.prepare('SELECT 1 FROM store_settings WHERE key = ?').get(k);
    if (!exists) setSetting(k, v);
  }

  // 5. Ensure at least one Admin user exists (never hardcode plain-text secret in source or print passwords to logs!)
  const adminExists = db.prepare("SELECT id, email FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!adminExists) {
    let rawPassword = config.adminPassword;
    let generated = false;
    if (!rawPassword) {
      rawPassword = `Boond#${crypto.randomBytes(6).toString('base64url')}`;
      generated = true;
    }
    const passwordHash = hashPassword(rawPassword);
    db.prepare(`
      INSERT INTO users (name, email, phone, password_hash, role, must_change_password)
      VALUES (?, ?, '', ?, 'admin', 1)
    `).run(config.adminName, config.adminEmail, passwordHash);

    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    if (generated && !config.isProd && !isServerless) {
      const noticePath = path.join(path.dirname(activeDbPath), '.admin-bootstrap.txt');
      fs.writeFileSync(
        noticePath,
        `BOOND Admin Bootstrap Credentials (delete this file after changing password!)\nEmail: ${config.adminEmail}\nPassword: ${rawPassword}\nCreated: ${new Date().toISOString()}\n`,
        { mode: 0o600 }
      );
      console.log('====================================================');
      console.log(' BOOND Initial Admin Account Created');
      console.log(` Email:    ${config.adminEmail}`);
      console.log(` Saved to: ${noticePath} (gitignored, mode 0600)`);
      console.log(' Set ADMIN_PASSWORD in .env for deterministic setup.');
      console.log('====================================================');
    } else if (generated || forceLogAdmin) {
      console.warn('[BOOND] Initial admin account created without ADMIN_PASSWORD configured. Set ADMIN_EMAIL and ADMIN_PASSWORD environment variables (and use a persistent database in production).');
    }
  }

  if (process.env.VERCEL) {
    console.warn('[BOOND] Running on Vercel with local SQLite/filesystem paths. Sessions, products, orders, and uploads are NOT shared or persistent across serverless instances. Connect a persistent external database and object storage for production.');
  }
}

export function formatProduct(row) {
  if (!row) return null;
  const price = Number(row.price_inr ?? 0);
  const compareAt = Number(row.compare_at_price_inr ?? 0);
  const storedDiscount = Number(row.discount_percent ?? 0);
  const computedDiscount = compareAt > price && compareAt > 0
    ? Math.round(((compareAt - price) / compareAt) * 1000) / 10
    : 0;
  const parsedGallery = safeJsonParse(row.gallery_json, null);
  const gallery = Array.isArray(parsedGallery) && parsedGallery.length
    ? parsedGallery
    : (row.image_url ? [row.image_url] : []);

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category_id: row.category_id,
    category_name: row.category_name || '',
    category_slug: row.category_slug || '',
    sku: row.sku,
    shape_style: row.shape_style || '',
    tagline: row.tagline || '',
    short_description: row.short_description || '',
    description: row.description || '',
    price_inr: price,
    compare_at_price_inr: compareAt,
    discount_percent: storedDiscount > 0 ? storedDiscount : computedDiscount,
    stock: Number(row.stock ?? 0),
    low_stock_threshold: row.low_stock_threshold !== null && row.low_stock_threshold !== undefined ? Number(row.low_stock_threshold) : 15,
    sheet_count: row.sheet_count !== null && row.sheet_count !== undefined ? Number(row.sheet_count) : 50,
    weight_grams: row.weight_grams !== null && row.weight_grams !== undefined ? Number(row.weight_grams) : 22,
    dimensions: row.dimensions || '',
    packaging_info: row.packaging_info || '',
    usage_notes: row.usage_notes || '',
    specifications: safeJsonParse(row.specifications_json, []),
    variants: safeJsonParse(row.variants_json, []),
    image_url: row.image_url,
    cutout_url: row.cutout_url || '',
    gallery,
    accent_color: row.accent_color || '#168BD2',
    seo_title: row.seo_title || '',
    seo_description: row.seo_description || '',
    is_featured: Boolean(row.is_featured),
    is_active: Boolean(row.is_active),
    is_archived: Boolean(row.is_archived),
    order_count: row.order_count !== undefined ? Number(row.order_count || 0) : undefined,
    rating_avg: row.rating_avg !== undefined && row.rating_avg !== null ? Number(Number(row.rating_avg).toFixed(1)) : 0,
    review_count: Number(row.review_count || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
