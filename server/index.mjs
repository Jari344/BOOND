import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './config.mjs';
import { db, activeUploadsDir, seedDatabase, getSetting, setSetting, getAllSettings, formatProduct, recordStockMovement } from './db.mjs';
import {
  hashPassword, verifyPassword, createSession, destroySession,
  getSessionUser, buildSessionCookie, clearSessionCookie, checkRateLimit,
} from './auth.mjs';
import {
  cleanStr, cleanMultiline, isValidEmail, isValidIndianPhone, normalizeIndianPhone,
  isValidPincode, toPositiveInt, toMoney, slugify, safeJsonParse, detectImageType,
  isValidUrlOrPath, ORDER_STATUSES,
} from './validators.mjs';
import {
  createPaymentIntent, verifyPaymentSignature, simulateTestGatewayCallback, generateRefundId,
} from './payment.mjs';
import { buildSeoPayload, injectSeoHtml, buildSitemapXml, buildRobotsTxt } from './seo.mjs';

// Initialize DB & seed idempotently on boot
seedDatabase();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function loadIndexTemplate() {
  const candidates = [
    path.join(config.publicDir, 'index.html'),
    path.join(process.cwd(), 'public', 'index.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  throw new Error(`index.html not found (checked: ${candidates.join(', ')})`);
}
const indexTemplate = loadIndexTemplate();

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

function sendJson(res, status, data, extraHeaders = {}) {
  setSecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function sendError(res, status, message, details = null) {
  const payload = { error: message };
  if (details) payload.details = details;
  sendJson(res, status, payload);
}

function readBodyBuffer(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req, maxBytes = 1024 * 1024) {
  const buf = await readBodyBuffer(req, maxBytes);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON payload'), { status: 400 });
  }
}

function getClientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
}

function fetchProductBySlug(slug, includeInactive = false) {
  const row = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug,
           (SELECT COUNT(*) FROM order_items oi WHERE oi.product_id = p.id) AS order_count,
           (SELECT AVG(rating) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS rating_avg,
           (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS review_count
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.slug = ? ${includeInactive ? '' : 'AND p.is_active = 1 AND p.is_archived = 0'}
  `).get(slug);
  return formatProduct(row);
}

function fetchProductById(id) {
  const row = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug,
           (SELECT COUNT(*) FROM order_items oi WHERE oi.product_id = p.id) AS order_count,
           (SELECT AVG(rating) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS rating_avg,
           (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS review_count
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.id = ?
  `).get(id);
  return formatProduct(row);
}

function generateUniqueSlug(input, excludeId = null) {
  const base = slugify(input || 'boond-edition');
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = excludeId
      ? db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM products WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

function generateUniqueSku(name) {
  const prefix = String(name || 'BND').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'BND';
  for (let i = 0; i < 20; i++) {
    const candidate = `BND-${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    if (!db.prepare('SELECT id FROM products WHERE UPPER(sku) = ?').get(candidate)) return candidate;
  }
  return `BND-${Date.now().toString(36).toUpperCase()}`;
}

function parseGalleryAndPrimary(imageUrlRaw, galleryRaw, fallbackImg = '/assets/brand/product-collection.webp') {
  const list = Array.isArray(galleryRaw)
    ? galleryRaw.map((u) => String(u || '').trim()).filter((u) => isValidUrlOrPath(u))
    : [];
  const unique = [];
  for (const u of list) {
    if (!unique.includes(u)) unique.push(u);
  }
  const cleanPrimary = typeof imageUrlRaw === 'string' && isValidUrlOrPath(imageUrlRaw.trim()) ? imageUrlRaw.trim() : '';
  const primary = cleanPrimary || unique[0] || fallbackImg;
  const finalGallery = [primary, ...unique.filter((u) => u !== primary)];
  return { primary, gallery: finalGallery };
}

function validateAndNormalizeProduct(body, existing = null) {
  const errors = {};
  const isEdit = Boolean(existing);

  const name = body.name !== undefined ? cleanStr(body.name, 120) : (existing?.name || '');
  if (!name || name.length < 2) errors.name = 'Product name must be at least 2 characters.';

  const slugInput = body.slug !== undefined ? String(body.slug || '').trim() : (existing?.slug || '');
  const slug = slugInput
    ? slugify(slugInput)
    : generateUniqueSlug(name, existing?.id || null);

  if (slugInput) {
    const slugConflict = isEdit
      ? db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?').get(slug, existing.id)
      : db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    if (slugConflict) errors.slug = `Slug "${slug}" is already used by another product.`;
  }

  const skuInput = body.sku !== undefined ? cleanStr(body.sku, 40).toUpperCase() : (existing?.sku || '');
  const sku = skuInput || generateUniqueSku(name);
  const skuConflict = isEdit
    ? db.prepare('SELECT id FROM products WHERE UPPER(sku) = ? AND id != ?').get(sku, existing.id)
    : db.prepare('SELECT id FROM products WHERE UPPER(sku) = ?').get(sku);
  if (skuConflict) errors.sku = `SKU "${sku}" is already used by another product.`;

  const shortDesc = body.short_description !== undefined ? cleanStr(body.short_description, 300) : (existing?.short_description || '');
  if (!shortDesc) errors.short_description = 'Short description is required.';

  const description = body.description !== undefined ? cleanMultiline(body.description, 4000) : (existing?.description || shortDesc);

  const rawPrice = body.price_inr !== undefined ? Number(body.price_inr) : Number(existing?.price_inr);
  if (!Number.isFinite(rawPrice) || rawPrice < 0) errors.price_inr = 'Enter a valid non-negative price (INR).';
  const priceInr = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice * 100) / 100 : 0;

  let compareAt = body.compare_at_price_inr !== undefined && body.compare_at_price_inr !== '' && body.compare_at_price_inr !== null
    ? Number(body.compare_at_price_inr)
    : Number(existing?.compare_at_price_inr || 0);
  if (!Number.isFinite(compareAt) || compareAt < 0) {
    errors.compare_at_price_inr = 'Original price must be 0 or higher.';
    compareAt = 0;
  }
  compareAt = Math.round(compareAt * 100) / 100;

  let discountPct = body.discount_percent !== undefined && body.discount_percent !== '' && body.discount_percent !== null
    ? Number(body.discount_percent)
    : null;
  if (discountPct !== null && (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 99)) {
    errors.discount_percent = 'Discount percentage must be between 0 and 99.';
    discountPct = 0;
  }
  // Keep original price & discount_percent consistent
  if (discountPct === null) {
    discountPct = compareAt > priceInr && compareAt > 0
      ? Math.round(((compareAt - priceInr) / compareAt) * 1000) / 10
      : 0;
  } else if (discountPct > 0 && compareAt <= priceInr && priceInr > 0) {
    compareAt = Math.round((priceInr / (1 - discountPct / 100)) * 100) / 100;
  } else if (discountPct === 0 && compareAt > priceInr && body.discount_percent !== undefined) {
    discountPct = Math.round(((compareAt - priceInr) / compareAt) * 1000) / 10;
  }

  const rawStock = body.stock !== undefined ? Number(body.stock) : Number(existing?.stock ?? 0);
  if (!Number.isFinite(rawStock) || rawStock < 0 || !Number.isInteger(rawStock)) {
    errors.stock = 'Stock quantity must be a whole number (0 or higher).';
  }
  const stock = Number.isFinite(rawStock) ? Math.max(0, Math.floor(rawStock)) : 0;

  const rawLow = body.low_stock_threshold !== undefined ? Number(body.low_stock_threshold) : Number(existing?.low_stock_threshold ?? 15);
  if (!Number.isFinite(rawLow) || rawLow < 0) errors.low_stock_threshold = 'Low-stock threshold must be 0 or higher.';
  const lowStock = Number.isFinite(rawLow) ? Math.max(0, Math.floor(rawLow)) : 15;

  const rawSheets = body.sheet_count !== undefined ? Number(body.sheet_count) : Number(existing?.sheet_count ?? 50);
  if (!Number.isFinite(rawSheets) || rawSheets < 1) errors.sheet_count = 'Quantity per package must be at least 1.';
  const sheetCount = Number.isFinite(rawSheets) ? Math.max(1, Math.floor(rawSheets)) : 50;

  const rawWeight = body.weight_grams !== undefined && body.weight_grams !== '' ? Number(body.weight_grams) : Number(existing?.weight_grams ?? 22);
  const weightGrams = Number.isFinite(rawWeight) && rawWeight >= 0 ? Math.round(rawWeight * 100) / 100 : 22;

  let categoryId = existing?.category_id ?? null;
  if (body.category_id !== undefined) {
    if (body.category_id === '' || body.category_id === null || body.category_id === 0) {
      categoryId = null;
    } else {
      const parsedCat = toPositiveInt(body.category_id, 0);
      const existsCat = parsedCat ? db.prepare('SELECT id FROM categories WHERE id = ?').get(parsedCat) : null;
      if (!existsCat) errors.category_id = 'Selected category does not exist.';
      else categoryId = existsCat.id;
    }
  }

  const { primary: imageUrl, gallery } = parseGalleryAndPrimary(
    body.image_url !== undefined ? body.image_url : existing?.image_url,
    body.gallery !== undefined ? body.gallery : safeJsonParse(existing?.gallery_json, []),
    existing?.image_url || '/assets/brand/product-collection.webp'
  );

  let cutoutUrl = existing?.cutout_url || '';
  if (body.cutout_url !== undefined) {
    const cu = String(body.cutout_url || '').trim();
    if (cu === '') cutoutUrl = '';
    else if (isValidUrlOrPath(cu)) cutoutUrl = cu;
    else errors.cutout_url = 'Cutout image must be a valid path or URL.';
  }

  const variants = body.variants !== undefined
    ? (Array.isArray(body.variants)
        ? body.variants
            .filter((v) => v && String(v.label || '').trim())
            .map((v) => ({
              label: cleanStr(String(v.label), 80),
              price_inr: Number.isFinite(Number(v.price_inr)) && Number(v.price_inr) >= 0 ? Math.round(Number(v.price_inr) * 100) / 100 : priceInr,
            }))
        : [])
    : safeJsonParse(existing?.variants_json, []);
  const finalVariants = variants.length ? variants : [{ label: `Single Pack (${sheetCount} Sheets)`, price_inr: priceInr }];

  const specs = body.specifications !== undefined
    ? (Array.isArray(body.specifications)
        ? body.specifications
            .filter((s) => s && String(s.label || '').trim() && String(s.value || '').trim())
            .map((s) => ({ label: cleanStr(String(s.label), 60), value: cleanStr(String(s.value), 180) }))
        : [])
    : safeJsonParse(existing?.specifications_json, []);

  const isArchived = body.is_archived !== undefined ? (body.is_archived ? 1 : 0) : (existing?.is_archived ? 1 : 0);
  const isActive = isArchived ? 0 : (body.is_active !== undefined ? (body.is_active ? 1 : 0) : (existing ? (existing.is_active ? 1 : 0) : 1));
  const isFeatured = body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : (existing?.is_featured ? 1 : 0);

  return {
    errors,
    data: {
      name,
      slug,
      category_id: categoryId,
      sku,
      shape_style: body.shape_style !== undefined ? cleanStr(body.shape_style, 80) : (existing?.shape_style || ''),
      tagline: body.tagline !== undefined ? cleanStr(body.tagline, 140) : (existing?.tagline || ''),
      short_description: shortDesc,
      description: description || shortDesc,
      price_inr: priceInr,
      compare_at_price_inr: compareAt,
      discount_percent: Math.round(discountPct * 10) / 10,
      stock,
      low_stock_threshold: lowStock,
      sheet_count: sheetCount,
      weight_grams: weightGrams,
      dimensions: body.dimensions !== undefined ? cleanStr(body.dimensions, 80) : (existing?.dimensions || ''),
      packaging_info: body.packaging_info !== undefined ? cleanMultiline(body.packaging_info, 500) : (existing?.packaging_info || ''),
      usage_notes: body.usage_notes !== undefined ? cleanMultiline(body.usage_notes, 500) : (existing?.usage_notes || ''),
      specifications_json: JSON.stringify(specs),
      variants_json: JSON.stringify(finalVariants),
      image_url: imageUrl,
      cutout_url: cutoutUrl,
      gallery_json: JSON.stringify(gallery),
      accent_color: body.accent_color !== undefined ? cleanStr(body.accent_color, 20) || '#168BD2' : (existing?.accent_color || '#168BD2'),
      seo_title: body.seo_title !== undefined ? cleanStr(body.seo_title, 160) : (existing?.seo_title || ''),
      seo_description: body.seo_description !== undefined ? cleanStr(body.seo_description, 320) : (existing?.seo_description || ''),
      is_featured: isFeatured,
      is_active: isActive,
      is_archived: isArchived,
    },
  };
}

function resolveItemPrice(product, variantLabel) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variantLabel && variants.length > 0) {
    const match = variants.find((v) => v.label === variantLabel);
    if (match && Number.isFinite(Number(match.price_inr)) && Number(match.price_inr) >= 0) {
      return { price: Number(match.price_inr), label: match.label };
    }
  }
  return { price: Number(product.price_inr), label: variantLabel || (variants[0]?.label ?? 'Standard Pack') };
}

function validateAndComputeCoupon(codeRaw, subtotal) {
  const code = cleanStr(codeRaw, 40).toUpperCase();
  if (!code) return { valid: false, error: 'Please enter a coupon code.' };
  const c = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(code);
  if (!c || !c.is_active) return { valid: false, error: 'Invalid or inactive coupon code.' };
  if (c.expires_at) {
    const exp = new Date(c.expires_at);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() < Date.now()) {
      return { valid: false, error: 'This coupon has expired.' };
    }
  }
  if (c.usage_limit > 0 && c.used_count >= c.usage_limit) {
    return { valid: false, error: 'This coupon has reached its usage limit.' };
  }
  if (subtotal < Number(c.min_order_inr || 0)) {
    return { valid: false, error: `Minimum order of ₹${Number(c.min_order_inr).toFixed(0)} required for ${c.code}.` };
  }
  let discount = 0;
  if (c.type === 'PERCENT') {
    discount = Math.round(((subtotal * Number(c.value)) / 100) * 100) / 100;
    if (Number(c.max_discount_inr) > 0) discount = Math.min(discount, Number(c.max_discount_inr));
  } else {
    discount = Math.min(subtotal, Number(c.value));
  }
  discount = Math.max(0, Math.min(subtotal, Math.round(discount * 100) / 100));
  return {
    valid: true,
    coupon: {
      id: c.id,
      code: c.code,
      description: c.description,
      type: c.type,
      value: Number(c.value),
      min_order_inr: Number(c.min_order_inr),
      max_discount_inr: Number(c.max_discount_inr || 0),
    },
    discount_inr: discount,
  };
}

function quoteCartServerSide(itemsInput, couponCode = '') {
  if (!Array.isArray(itemsInput)) return { items: [], subtotal_inr: 0, discount_inr: 0, shipping_inr: 0, total_inr: 0, errors: [] };
  const flatShipping = Number(getSetting('shipping_flat_inr', 49));
  const freeAbove = Number(getSetting('free_shipping_above_inr', 299));

  const resolvedItems = [];
  const errors = [];
  let subtotal = 0;

  for (const raw of itemsInput.slice(0, 50)) {
    const productId = toPositiveInt(raw.product_id || raw.productId, 0);
    const qty = toPositiveInt(raw.quantity, 0, 50);
    if (!productId || qty <= 0) continue;

    const row = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1 AND is_archived = 0').get(productId);
    if (!row) {
      errors.push(`A product in your cart is no longer available.`);
      continue;
    }
    const product = formatProduct(row);
    if (product.stock < qty) {
      errors.push(`Only ${product.stock} unit(s) of ${product.name} left in stock.`);
    }
    const variant = resolveItemPrice(product, cleanStr(raw.variant_label || raw.variantLabel, 80));
    const lineTotal = Math.round(variant.price * qty * 100) / 100;
    subtotal += lineTotal;
    resolvedItems.push({
      product_id: product.id,
      slug: product.slug,
      name: product.name,
      shape_style: product.shape_style,
      image_url: product.image_url,
      variant_label: variant.label,
      unit_price_inr: variant.price,
      quantity: qty,
      stock: product.stock,
      line_total_inr: lineTotal,
    });
  }

  subtotal = Math.round(subtotal * 100) / 100;
  let discount = 0;
  let appliedCoupon = null;
  let couponError = '';

  if (couponCode && subtotal > 0) {
    const res = validateAndComputeCoupon(couponCode, subtotal);
    if (res.valid) {
      discount = res.discount_inr;
      appliedCoupon = res.coupon;
    } else {
      couponError = res.error;
    }
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const shipping = resolvedItems.length === 0 ? 0 : (afterDiscount >= freeAbove ? 0 : flatShipping);
  const total = Math.round((afterDiscount + shipping) * 100) / 100;

  return {
    items: resolvedItems,
    subtotal_inr: subtotal,
    discount_inr: discount,
    shipping_inr: shipping,
    free_shipping_above_inr: freeAbove,
    flat_shipping_inr: flatShipping,
    amount_for_free_shipping: Math.max(0, Math.round((freeAbove - afterDiscount) * 100) / 100),
    total_inr: total,
    coupon: appliedCoupon,
    coupon_error: couponError,
    errors,
  };
}

function generateOrderNumber() {
  const d = new Date();
  const y = String(d.getFullYear()).slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BND-${y}${m}${day}-${rand}`;
}

function fetchOrderFull(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(order.id);
  const history = db.prepare('SELECT status, note, created_at FROM order_status_history WHERE order_id = ? ORDER BY id').all(order.id);
  const payment = db.prepare('SELECT provider, provider_order_id, provider_payment_id, amount_inr, currency, status, signature_verified, refund_id, created_at, updated_at FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(order.id);
  return { ...order, items, history, payment: payment || null };
}

function parseMultipartUpload(buffer, contentType) {
  const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) return null;
  const boundary = `--${(m[1] || m[2]).trim()}`;
  const parts = buffer.toString('latin1').split(boundary);
  for (const part of parts) {
    if (!part.includes('Content-Disposition:') || !part.includes('filename=')) continue;
    const fnMatch = part.match(/filename="([^"]*)"/i);
    if (fnMatch && !fnMatch[1].trim()) continue;
    let headerEnd = part.indexOf('\r\n\r\n');
    let sepLen = 4;
    if (headerEnd < 0) {
      headerEnd = part.indexOf('\n\n');
      sepLen = 2;
    }
    if (headerEnd < 0) continue;
    const bodyLatin1 = part.slice(headerEnd + sepLen);
    const trimmed = bodyLatin1.endsWith('\r\n')
      ? bodyLatin1.slice(0, -2)
      : (bodyLatin1.endsWith('\n') ? bodyLatin1.slice(0, -1) : bodyLatin1);
    const buf = Buffer.from(trimmed, 'latin1');
    if (buf.length > 0) return buf;
  }
  return null;
}

function getPublicSettings() {
  const all = getAllSettings();
  return {
    store_name: all.store_name || 'BOOND',
    tagline_hi: all.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।',
    tagline_secondary: all.tagline_secondary || 'Har Shape Mein Safai.',
    logo_url: all.logo_url || '/assets/brand/logo-nav.png',
    banner_url: all.banner_url || '/assets/brand/banner.webp',
    currency: all.currency || 'INR',
    currency_symbol: all.currency_symbol || '₹',
    shipping_flat_inr: Number(all.shipping_flat_inr ?? 49),
    free_shipping_above_inr: Number(all.free_shipping_above_inr ?? 299),
    cod_enabled: Boolean(all.cod_enabled ?? true),
    online_payment_test_enabled: Boolean(all.online_payment_test_enabled ?? true),
    payment_mode: config.paymentMode,
    promo_bar_text: all.promo_bar_text || '',
    hero_heading: all.hero_heading || 'Safai Ab Har Shape Mein!',
    hero_subheading: all.hero_subheading || 'Chhoti si BOOND, roz ki safai ka naya andaaz.',
    intro_heading: all.intro_heading || 'Meet BOOND',
    intro_text: all.intro_text || '',
    showcase_heading: all.showcase_heading || 'Har Shape. Same Freshness.',
    showcase_text: all.showcase_text || '',
    story_heading: all.story_heading || 'SMALL DROP. BIG IDEA.',
    cta_heading: all.cta_heading || 'READY FOR A FRESH NEW IDEA?',
    story_paragraphs: Array.isArray(all.story_paragraphs) ? all.story_paragraphs : [],
    faq_items: Array.isArray(all.faq_items) ? all.faq_items : [],
    contact_email: all.contact_email || 'hello@boond.in',
    contact_phone: all.contact_phone || '',
    whatsapp_number: all.whatsapp_number || '',
    business_address: all.business_address || '',
    social_links: all.social_links || {},
    analytics_measurement_id: all.analytics_measurement_id || '',
    featured_product_slugs: Array.isArray(all.featured_product_slugs) ? all.featured_product_slugs : [],
  };
}

function listProducts({ category = '', search = '', featured = false, sort = 'featured', includeInactive = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('p.is_active = 1 AND p.is_archived = 0');
  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }
  if (featured) where.push('p.is_featured = 1');
  if (search) {
    where.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.shape_style LIKE ? OR p.tagline LIKE ? OR p.sku LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }

  const orderMap = {
    featured: 'p.is_archived ASC, p.is_featured DESC, p.id ASC',
    price_asc: 'p.price_inr ASC, p.id ASC',
    price_desc: 'p.price_inr DESC, p.id ASC',
    newest: 'p.created_at DESC, p.id DESC',
    name: 'p.name ASC',
  };
  const orderBy = orderMap[sort] || orderMap.featured;
  const sql = `
    SELECT p.*, c.name AS category_name, c.slug AS category_slug,
           (SELECT COUNT(*) FROM order_items oi WHERE oi.product_id = p.id) AS order_count,
           (SELECT AVG(rating) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS rating_avg,
           (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.is_approved = 1) AS review_count
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${orderBy}
  `;
  return db.prepare(sql).all(...params).map(formatProduct);
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method || 'GET';
  const ip = getClientIp(req);
  const currentUser = getSessionUser(db, req);

  const requireAuth = () => {
    if (!currentUser) {
      sendError(res, 401, 'Please sign in to continue.');
      return false;
    }
    return true;
  };
  const requireAdmin = ({ allowPasswordChange = false } = {}) => {
    if (!currentUser) {
      sendError(res, 401, 'Admin sign-in required.');
      return false;
    }
    if (currentUser.role !== 'admin') {
      sendError(res, 403, 'Forbidden: Admin access required.');
      return false;
    }
    if (!allowPasswordChange && currentUser.must_change_password) {
      sendJson(res, 403, { error: 'Please change your temporary password before accessing the dashboard.', must_change_password: true });
      return false;
    }
    return true;
  };

  // --- Health ---
  if (method === 'GET' && pathname === '/api/health') {
    const dbCheck = db.prepare('SELECT 1 AS ok').get();
    return sendJson(res, 200, { status: 'ok', db: dbCheck.ok === 1, timestamp: new Date().toISOString() });
  }

  // --- Storefront bootstrap ---
  if (method === 'GET' && pathname === '/api/storefront') {
    const settings = getPublicSettings();
    const categories = db.prepare('SELECT id, name, slug, description, sort_order FROM categories ORDER BY sort_order, name').all();
    const products = listProducts({ sort: 'featured' });
    const reviews = db.prepare(`
      SELECT r.id, r.product_id, p.name AS product_name, p.slug AS product_slug,
             r.author_name, r.rating, r.title, r.comment, r.is_verified_purchase, r.created_at
      FROM reviews r
      JOIN products p ON p.id = r.product_id
      WHERE r.is_approved = 1 AND p.is_active = 1
      ORDER BY r.created_at DESC
      LIMIT 12
    `).all();
    return sendJson(res, 200, {
      settings,
      categories,
      products,
      reviews,
      user: currentUser ? { id: currentUser.id, name: currentUser.name, email: currentUser.email, phone: currentUser.phone, role: currentUser.role, must_change_password: Boolean(currentUser.must_change_password) } : null,
    });
  }

  // --- Products ---
  if (method === 'GET' && pathname === '/api/products') {
    const products = listProducts({
      category: cleanStr(searchParams.get('category') || '', 80),
      search: cleanStr(searchParams.get('search') || '', 120),
      featured: searchParams.get('featured') === '1' || searchParams.get('featured') === 'true',
      sort: cleanStr(searchParams.get('sort') || 'featured', 30),
    });
    return sendJson(res, 200, { products });
  }

  const prodMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
  if (method === 'GET' && prodMatch) {
    const slug = decodeURIComponent(prodMatch[1]);
    const product = fetchProductBySlug(slug, false);
    if (!product) return sendError(res, 404, 'Product not found.');
    const reviews = db.prepare(`
      SELECT id, author_name, rating, title, comment, is_verified_purchase, created_at
      FROM reviews WHERE product_id = ? AND is_approved = 1
      ORDER BY created_at DESC
    `).all(product.id);
    const related = listProducts({ sort: 'featured' }).filter((p) => p.id !== product.id).slice(0, 4);
    return sendJson(res, 200, { product, reviews, related });
  }

  // --- Submit genuine review ---
  const revMatch = pathname.match(/^\/api\/products\/([^/]+)\/reviews$/);
  if (method === 'POST' && revMatch) {
    if (!checkRateLimit(`review:${ip}`, 10, 60_000)) {
      return sendError(res, 429, 'Too many review submissions. Please wait a moment.');
    }
    const slug = decodeURIComponent(revMatch[1]);
    const product = fetchProductBySlug(slug, false);
    if (!product) return sendError(res, 404, 'Product not found.');
    const body = await readJson(req);
    const authorName = cleanStr(currentUser?.name || body.author_name, 80);
    const authorEmail = cleanStr(currentUser?.email || body.author_email, 120).toLowerCase();
    const rating = Math.min(5, Math.max(1, toPositiveInt(body.rating, 0, 5)));
    const title = cleanStr(body.title, 120);
    const comment = cleanMultiline(body.comment, 1200);
    if (!authorName || authorName.length < 2) return sendError(res, 400, 'Please provide your name.');
    if (!rating) return sendError(res, 400, 'Please select a star rating (1–5).');
    if (!comment || comment.length < 10) return sendError(res, 400, 'Please share at least 10 characters in your review.');

    // Check if verified purchase
    let isVerified = 0;
    if (currentUser) {
      const bought = db.prepare(`
        SELECT 1 FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        WHERE (o.user_id = ? OR LOWER(o.customer_email) = ?) AND oi.product_id = ?
          AND o.order_status NOT IN ('Cancelled')
        LIMIT 1
      `).get(currentUser.id, currentUser.email.toLowerCase(), product.id);
      if (bought) isVerified = 1;
    } else if (authorEmail && isValidEmail(authorEmail)) {
      const bought = db.prepare(`
        SELECT 1 FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        WHERE LOWER(o.customer_email) = ? AND oi.product_id = ? AND o.order_status NOT IN ('Cancelled')
        LIMIT 1
      `).get(authorEmail, product.id);
      if (bought) isVerified = 1;
    }

    const r = db.prepare(`
      INSERT INTO reviews (product_id, user_id, author_name, author_email, rating, title, comment, is_verified_purchase, is_approved)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(product.id, currentUser?.id || null, authorName, authorEmail, rating, title, comment, isVerified);
    const created = db.prepare('SELECT id, author_name, rating, title, comment, is_verified_purchase, created_at FROM reviews WHERE id = ?').get(r.lastInsertRowid);
    return sendJson(res, 201, { review: created });
  }

  // --- All approved reviews ---
  if (method === 'GET' && pathname === '/api/reviews') {
    const reviews = db.prepare(`
      SELECT r.id, r.product_id, p.name AS product_name, p.slug AS product_slug,
             r.author_name, r.rating, r.title, r.comment, r.is_verified_purchase, r.created_at
      FROM reviews r
      JOIN products p ON p.id = r.product_id
      WHERE r.is_approved = 1 AND p.is_active = 1
      ORDER BY r.created_at DESC
      LIMIT 30
    `).all();
    return sendJson(res, 200, { reviews });
  }

  // --- Cart Quote & Coupon Validation ---
  if (method === 'POST' && pathname === '/api/cart/quote') {
    const body = await readJson(req);
    const quote = quoteCartServerSide(body.items || [], body.coupon_code || '');
    return sendJson(res, 200, quote);
  }

  if (method === 'POST' && pathname === '/api/coupons/validate') {
    const body = await readJson(req);
    const subtotal = toMoney(body.subtotal_inr, 0);
    const result = validateAndComputeCoupon(body.code || '', subtotal);
    if (!result.valid) return sendError(res, 400, result.error);
    return sendJson(res, 200, result);
  }

  // --- Persisted user cart ---
  if (method === 'GET' && pathname === '/api/cart') {
    if (!requireAuth()) return;
    const rows = db.prepare(`
      SELECT ci.product_id, ci.variant_label, ci.quantity, p.slug, p.name, p.image_url, p.stock, p.price_inr, p.variants_json
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = ? AND p.is_active = 1
    `).all(currentUser.id);
    const items = rows.map((r) => {
      const variants = safeJsonParse(r.variants_json, []);
      const vMatch = variants.find((v) => v.label === r.variant_label);
      return {
        product_id: r.product_id,
        slug: r.slug,
        name: r.name,
        image_url: r.image_url,
        variant_label: r.variant_label,
        unit_price_inr: vMatch ? Number(vMatch.price_inr) : Number(r.price_inr),
        quantity: r.quantity,
        stock: r.stock,
      };
    });
    return sendJson(res, 200, { items });
  }

  if (method === 'PUT' && pathname === '/api/cart') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(currentUser.id);
      const ins = db.prepare('INSERT INTO cart_items (user_id, product_id, variant_label, quantity, updated_at) VALUES (?, ?, ?, ?, datetime(\'now\'))');
      for (const item of items) {
        const pid = toPositiveInt(item.product_id, 0);
        const qty = toPositiveInt(item.quantity, 0, 50);
        if (!pid || qty <= 0) continue;
        const exists = db.prepare('SELECT id FROM products WHERE id = ? AND is_active = 1').get(pid);
        if (exists) {
          ins.run(currentUser.id, pid, cleanStr(item.variant_label || '', 80), qty);
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return sendJson(res, 200, { ok: true });
  }

  // --- Orders: Create ---
  if (method === 'POST' && pathname === '/api/orders') {
    if (!checkRateLimit(`order:${ip}`, 15, 60_000)) {
      return sendError(res, 429, 'Too many order attempts. Please try again in a minute.');
    }
    const body = await readJson(req);
    const customerName = cleanStr(body.customer_name, 100);
    const customerEmail = cleanStr(body.customer_email, 120).toLowerCase();
    const customerPhone = normalizeIndianPhone(body.customer_phone);
    const addressLine = cleanMultiline(body.address_line, 300);
    const city = cleanStr(body.city, 80);
    const state = cleanStr(body.state, 80);
    const pincode = cleanStr(body.pincode, 10);
    const paymentMethod = body.payment_method === 'ONLINE_TEST' ? 'ONLINE_TEST' : 'COD';
    const notes = cleanMultiline(body.notes || '', 300);

    if (customerName.length < 2) return sendError(res, 400, 'Please enter your full name.');
    if (!isValidEmail(customerEmail)) return sendError(res, 400, 'Please enter a valid email address.');
    if (!isValidIndianPhone(body.customer_phone)) return sendError(res, 400, 'Please enter a valid 10-digit Indian mobile number.');
    if (addressLine.length < 6) return sendError(res, 400, 'Please enter your complete delivery address.');
    if (city.length < 2) return sendError(res, 400, 'Please enter your city.');
    if (state.length < 2) return sendError(res, 400, 'Please select your state.');
    if (!isValidPincode(pincode)) return sendError(res, 400, 'Please enter a valid 6-digit Indian PIN code.');

    const codEnabled = Boolean(getSetting('cod_enabled', true));
    const onlineEnabled = Boolean(getSetting('online_payment_test_enabled', true));
    if (paymentMethod === 'COD' && !codEnabled) {
      return sendError(res, 400, 'Cash on Delivery is currently disabled.');
    }
    if (paymentMethod === 'ONLINE_TEST' && !onlineEnabled) {
      return sendError(res, 400, 'Online payment is currently unavailable.');
    }

    const couponCode = cleanStr(body.coupon_code || '', 40).toUpperCase();
    const quote = quoteCartServerSide(body.items || [], couponCode);
    if (!quote.items.length) return sendError(res, 400, 'Your cart is empty.');
    if (quote.errors.length) return sendError(res, 400, quote.errors[0]);
    if (couponCode && quote.coupon_error) return sendError(res, 400, quote.coupon_error);

    let createdOrderId;
    let orderNumber;
    let paymentIntent = null;

    db.exec('BEGIN IMMEDIATE');
    try {
      // Re-check stock atomically inside transaction
      const pendingMovements = [];
      for (const item of quote.items) {
        const cur = db.prepare('SELECT stock, name FROM products WHERE id = ? AND is_active = 1 AND is_archived = 0').get(item.product_id);
        if (!cur || cur.stock < item.quantity) {
          throw Object.assign(new Error(`Insufficient stock for ${item.name}. Available: ${cur ? cur.stock : 0}`), { status: 409 });
        }
        db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(item.quantity, item.product_id);
        pendingMovements.push({
          productId: item.product_id,
          delta: -item.quantity,
          previousStock: cur.stock,
          newStock: cur.stock - item.quantity,
        });
      }

      if (quote.coupon) {
        const updCoupon = db.prepare(`
          UPDATE coupons SET used_count = used_count + 1
          WHERE id = ? AND (usage_limit = 0 OR used_count < usage_limit)
        `).run(quote.coupon.id);
        if (updCoupon.changes === 0) {
          throw Object.assign(new Error('Coupon usage limit reached.'), { status: 409 });
        }
      }

      orderNumber = generateOrderNumber();
      const paymentStatus = paymentMethod === 'ONLINE_TEST' ? 'AWAITING_VERIFICATION' : 'PENDING';
      const orderStatus = 'Pending';

      const insOrder = db.prepare(`
        INSERT INTO orders (
          order_number, user_id, customer_name, customer_email, customer_phone,
          address_line, city, state, pincode,
          subtotal_inr, discount_inr, shipping_inr, total_inr, coupon_code,
          payment_method, payment_status, order_status, tracking_note, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderNumber,
        currentUser?.id || null,
        customerName,
        customerEmail,
        customerPhone,
        addressLine,
        city,
        state,
        pincode,
        quote.subtotal_inr,
        quote.discount_inr,
        quote.shipping_inr,
        quote.total_inr,
        quote.coupon ? quote.coupon.code : '',
        paymentMethod,
        paymentStatus,
        orderStatus,
        paymentMethod === 'ONLINE_TEST' ? 'Awaiting verified payment confirmation.' : 'Order received — Cash on Delivery.',
        notes
      );
      createdOrderId = Number(insOrder.lastInsertRowid);

      const insItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, variant_label, unit_price_inr, quantity, line_total_inr, image_url)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const item of quote.items) {
        insItem.run(createdOrderId, item.product_id, item.name, item.variant_label, item.unit_price_inr, item.quantity, item.line_total_inr, item.image_url);
      }
      for (const mv of pendingMovements) {
        recordStockMovement({
          ...mv,
          reason: 'order_sale',
          note: `Deducted for order ${orderNumber}`,
          referenceOrder: orderNumber,
          changedBy: currentUser?.id || null,
        });
      }

      db.prepare('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)').run(
        createdOrderId,
        orderStatus,
        paymentMethod === 'ONLINE_TEST'
          ? 'Order created; waiting for verified online payment confirmation.'
          : 'Order placed with Cash on Delivery.',
        currentUser?.id || null
      );

      if (paymentMethod === 'ONLINE_TEST') {
        paymentIntent = createPaymentIntent({ orderNumber, amountInr: quote.total_inr });
        db.prepare(`
          INSERT INTO payments (order_id, provider, provider_order_id, amount_inr, currency, status, signature_verified)
          VALUES (?, ?, ?, ?, 'INR', 'CREATED', 0)
        `).run(createdOrderId, paymentIntent.provider, paymentIntent.provider_order_id, quote.total_inr);
      }

      // Clear persisted user cart if logged in
      if (currentUser) {
        db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(currentUser.id);
      }

      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const order = fetchOrderFull(createdOrderId);
    return sendJson(res, 201, { order, payment_intent: paymentIntent });
  }

  // --- Payment Verification (Test Mode) ---
  if (method === 'POST' && pathname === '/api/payments/simulate-test') {
    if (config.paymentMode !== 'test') {
      return sendError(res, 403, 'Test payment simulation is disabled in live mode.');
    }
    const body = await readJson(req);
    const providerOrderId = cleanStr(body.provider_order_id, 120);
    const outcome = body.outcome === 'failed' ? 'failed' : 'success';
    const payment = db.prepare('SELECT * FROM payments WHERE provider_order_id = ?').get(providerOrderId);
    if (!payment) return sendError(res, 404, 'Payment intent not found.');
    const callbackPayload = simulateTestGatewayCallback(providerOrderId, outcome);
    return sendJson(res, 200, { callback_payload: callbackPayload });
  }

  if (method === 'POST' && pathname === '/api/payments/verify-test') {
    const body = await readJson(req);
    const providerOrderId = cleanStr(body.provider_order_id, 120);
    const providerPaymentId = cleanStr(body.provider_payment_id, 120);
    const signature = cleanStr(body.signature, 200);
    const payment = db.prepare('SELECT * FROM payments WHERE provider_order_id = ?').get(providerOrderId);
    if (!payment) return sendError(res, 404, 'Payment record not found.');

    const verified = verifyPaymentSignature(providerOrderId, providerPaymentId, signature);

    db.exec('BEGIN IMMEDIATE');
    try {
      if (verified) {
        db.prepare(`
          UPDATE payments
          SET provider_payment_id = ?, status = 'VERIFIED', signature_verified = 1,
              raw_event_json = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(providerPaymentId, JSON.stringify({ provider_order_id: providerOrderId, provider_payment_id: providerPaymentId, verified: true }), payment.id);

        db.prepare(`
          UPDATE orders
          SET payment_status = 'VERIFIED',
              order_status = CASE WHEN order_status = 'Pending' THEN 'Confirmed' ELSE order_status END,
              tracking_note = 'Payment verified via test gateway.',
              updated_at = datetime('now')
          WHERE id = ?
        `).run(payment.order_id);

        db.prepare('INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)').run(
          payment.order_id,
          'Confirmed',
          `Online test payment verified (${providerPaymentId}).`
        );
      } else {
        db.prepare(`
          UPDATE payments
          SET provider_payment_id = ?, status = 'FAILED', signature_verified = 0,
              raw_event_json = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(providerPaymentId, JSON.stringify({ provider_order_id: providerOrderId, verified: false }), payment.id);

        db.prepare(`
          UPDATE orders
          SET payment_status = 'FAILED',
              tracking_note = 'Payment verification failed. Order remains Pending until paid.',
              updated_at = datetime('now')
          WHERE id = ?
        `).run(payment.order_id);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const order = fetchOrderFull(payment.order_id);
    if (!verified) return sendError(res, 400, 'Payment signature could not be verified. Order remains unpaid.', { order });
    return sendJson(res, 200, { verified: true, order });
  }

  // --- Track Order ---
  const trackMatch = pathname.match(/^\/api\/orders\/track\/([^/]+)$/);
  if (method === 'GET' && trackMatch) {
    const orderNumber = decodeURIComponent(trackMatch[1]).trim().toUpperCase();
    const contact = cleanStr(searchParams.get('contact') || '', 120).toLowerCase();
    const orderRow = db.prepare('SELECT id, user_id, customer_email, customer_phone FROM orders WHERE UPPER(order_number) = ?').get(orderNumber);
    if (!orderRow) return sendError(res, 404, 'Order not found. Please check your Order ID.');

    const isOwner = currentUser && (currentUser.role === 'admin' || currentUser.id === orderRow.user_id || currentUser.email.toLowerCase() === orderRow.customer_email.toLowerCase());
    const contactDigits = normalizeIndianPhone(contact);
    const contactMatches = contact && (
      contact === orderRow.customer_email.toLowerCase() ||
      (contactDigits.length === 10 && contactDigits === orderRow.customer_phone)
    );
    if (!isOwner && !contactMatches) {
      return sendError(res, 403, 'Please enter the email or mobile number used for this order to view details.');
    }
    return sendJson(res, 200, { order: fetchOrderFull(orderRow.id) });
  }

  // --- Contact & Newsletter ---
  if (method === 'POST' && pathname === '/api/contact') {
    if (!checkRateLimit(`contact:${ip}`, 8, 60_000)) {
      return sendError(res, 429, 'Too many messages sent. Please try again shortly.');
    }
    const body = await readJson(req);
    const name = cleanStr(body.name, 100);
    const email = cleanStr(body.email, 120).toLowerCase();
    const phone = cleanStr(body.phone || '', 20);
    const subject = cleanStr(body.subject || 'General Inquiry', 140);
    const message = cleanMultiline(body.message, 2000);
    if (name.length < 2) return sendError(res, 400, 'Please enter your name.');
    if (!isValidEmail(email)) return sendError(res, 400, 'Please enter a valid email address.');
    if (message.length < 8) return sendError(res, 400, 'Please write a brief message.');
    db.prepare('INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)').run(name, email, phone, subject, message);
    return sendJson(res, 201, { ok: true, message: 'Thank you for reaching out! Our team will respond shortly.' });
  }

  if (method === 'POST' && pathname === '/api/newsletter') {
    if (!checkRateLimit(`news:${ip}`, 10, 60_000)) return sendError(res, 429, 'Please wait before subscribing again.');
    const body = await readJson(req);
    const email = cleanStr(body.email, 120).toLowerCase();
    if (!isValidEmail(email)) return sendError(res, 400, 'Please enter a valid email address.');
    db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(email);
    return sendJson(res, 201, { ok: true, message: 'Welcome to the BOOND drop club!' });
  }

  // --- Auth ---
  if (method === 'POST' && pathname === '/api/auth/register') {
    if (!checkRateLimit(`reg:${ip}`, 10, 60_000)) return sendError(res, 429, 'Too many attempts. Please wait.');
    const body = await readJson(req);
    const name = cleanStr(body.name, 80);
    const email = cleanStr(body.email, 120).toLowerCase();
    const phone = normalizeIndianPhone(body.phone || '');
    const password = String(body.password || '');
    if (name.length < 2) return sendError(res, 400, 'Please enter your full name.');
    if (!isValidEmail(email)) return sendError(res, 400, 'Please enter a valid email address.');
    if (password.length < 6) return sendError(res, 400, 'Password must be at least 6 characters.');

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
    if (existing) return sendError(res, 409, 'An account with this email already exists.');

    const hash = hashPassword(password);
    const r = db.prepare("INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'customer')").run(name, email, phone, hash);
    const userId = Number(r.lastInsertRowid);
    const token = createSession(db, userId, req);
    return sendJson(
      res,
      201,
      { user: { id: userId, name, email, phone, role: 'customer' } },
      { 'Set-Cookie': buildSessionCookie(token, undefined, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    if (!checkRateLimit(`login:${ip}`, 15, 60_000)) return sendError(res, 429, 'Too many login attempts. Please wait a minute.');
    const body = await readJson(req);
    const email = cleanStr(body.email, 120).toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return sendError(res, 400, 'Please enter your email and password.');

    const user = db.prepare('SELECT id, name, email, phone, password_hash, role, must_change_password FROM users WHERE LOWER(email) = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendError(res, 401, 'Invalid email or password.');
    }
    if (body.admin_only && user.role !== 'admin') {
      return sendError(res, 403, 'This account does not have admin privileges.');
    }
    const token = createSession(db, user.id, req);
    return sendJson(
      res,
      200,
      { user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, must_change_password: Boolean(user.must_change_password) } },
      { 'Set-Cookie': buildSessionCookie(token, undefined, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    destroySession(db, req);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    if (!currentUser) return sendJson(res, 200, { user: null });
    const addresses = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC').all(currentUser.id);
    return sendJson(res, 200, {
      user: {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        phone: currentUser.phone,
        role: currentUser.role,
        must_change_password: Boolean(currentUser.must_change_password),
        created_at: currentUser.created_at,
      },
      addresses,
    });
  }

  // --- Customer Account ---
  if (method === 'PUT' && pathname === '/api/account/profile') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const name = cleanStr(body.name || currentUser.name, 80);
    const phone = normalizeIndianPhone(body.phone ?? currentUser.phone);
    if (name.length < 2) return sendError(res, 400, 'Name must be at least 2 characters.');
    db.prepare("UPDATE users SET name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?").run(name, phone, currentUser.id);

    if (body.new_password) {
      const curRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(currentUser.id);
      if (!verifyPassword(String(body.current_password || ''), curRow.password_hash)) {
        return sendError(res, 400, 'Current password is incorrect.');
      }
      if (String(body.new_password).length < 6) {
        return sendError(res, 400, 'New password must be at least 6 characters.');
      }
      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(body.new_password), currentUser.id);
    }
    return sendJson(res, 200, { user: { id: currentUser.id, name, email: currentUser.email, phone, role: currentUser.role } });
  }

  if (method === 'GET' && pathname === '/api/account/orders') {
    if (!requireAuth()) return;
    const rows = db.prepare(`
      SELECT id FROM orders WHERE user_id = ? OR LOWER(customer_email) = ? ORDER BY created_at DESC, id DESC
    `).all(currentUser.id, currentUser.email.toLowerCase());
    return sendJson(res, 200, { orders: rows.map((r) => fetchOrderFull(r.id)) });
  }

  if (method === 'POST' && pathname === '/api/account/addresses') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const fullName = cleanStr(body.full_name, 100);
    const phone = normalizeIndianPhone(body.phone);
    const addressLine = cleanMultiline(body.address_line, 300);
    const city = cleanStr(body.city, 80);
    const state = cleanStr(body.state, 80);
    const pincode = cleanStr(body.pincode, 10);
    if (!fullName || !isValidIndianPhone(body.phone) || !addressLine || !city || !state || !isValidPincode(pincode)) {
      return sendError(res, 400, 'Please fill all address fields with valid Indian phone & 6-digit PIN code.');
    }
    const isDefault = body.is_default ? 1 : 0;
    if (isDefault) db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(currentUser.id);
    const r = db.prepare(`
      INSERT INTO addresses (user_id, full_name, phone, address_line, city, state, pincode, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(currentUser.id, fullName, phone, addressLine, city, state, pincode, isDefault);
    return sendJson(res, 201, { address: db.prepare('SELECT * FROM addresses WHERE id = ?').get(r.lastInsertRowid) });
  }

  const addrMatch = pathname.match(/^\/api\/account\/addresses\/(\d+)$/);
  if (method === 'DELETE' && addrMatch) {
    if (!requireAuth()) return;
    db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(Number(addrMatch[1]), currentUser.id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== ADMIN API (STRICT RBAC) ====================
  if (pathname.startsWith('/api/admin/')) {
    // Forced first-login password change endpoint
    if (method === 'POST' && pathname === '/api/admin/change-password') {
      if (!requireAdmin({ allowPasswordChange: true })) return;
      const body = await readJson(req);
      const currentPass = String(body.current_password || '');
      const newPass = String(body.new_password || '');
      if (newPass.length < 8) {
        return sendError(res, 400, 'New password must be at least 8 characters long.');
      }
      const curRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(currentUser.id);
      if (!verifyPassword(currentPass, curRow.password_hash)) {
        return sendError(res, 400, 'Current temporary password is incorrect.');
      }
      if (verifyPassword(newPass, curRow.password_hash)) {
        return sendError(res, 400, 'Please choose a new password different from your temporary password.');
      }
      db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?").run(
        hashPassword(newPass),
        currentUser.id
      );
      return sendJson(res, 200, {
        ok: true,
        user: {
          id: currentUser.id,
          name: currentUser.name,
          email: currentUser.email,
          phone: currentUser.phone,
          role: currentUser.role,
          must_change_password: false,
        },
      });
    }

    if (!requireAdmin()) return;

    // Dashboard metrics + 14-day sales chart
    if (method === 'GET' && pathname === '/api/admin/dashboard') {
      const totalSales = Number(db.prepare("SELECT COALESCE(SUM(total_inr), 0) AS s FROM orders WHERE order_status NOT IN ('Cancelled', 'Refunded')").get().s);
      const totalOrders = Number(db.prepare('SELECT COUNT(*) AS c FROM orders').get().c);
      const totalProducts = Number(db.prepare('SELECT COUNT(*) AS c FROM products WHERE is_archived = 0').get().c);
      const totalCustomers = Number(db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'customer'").get().c);
      const pendingOrders = Number(db.prepare("SELECT COUNT(*) AS c FROM orders WHERE order_status = 'Pending'").get().c);
      const unreadMessages = Number(db.prepare("SELECT COUNT(*) AS c FROM contact_messages WHERE status = 'New'").get().c);
      const newsletterCount = Number(db.prepare('SELECT COUNT(*) AS c FROM newsletter_subscribers').get().c);
      const lowPackagingCount = Number(db.prepare('SELECT COUNT(*) AS c FROM packaging_materials WHERE stock_qty <= reorder_level').get().c);
      const openReturnsCount = Number(db.prepare("SELECT COUNT(*) AS c FROM returns WHERE status IN ('Requested', 'Approved', 'Processing')").get().c);
      const supplierCount = Number(db.prepare("SELECT COUNT(*) AS c FROM suppliers WHERE status = 'Active'").get().c);
      const totalExpenses = Number(db.prepare('SELECT COALESCE(SUM(amount_inr), 0) AS s FROM expenses').get().s);
      const totalRefunded = Number(db.prepare("SELECT COALESCE(SUM(total_inr), 0) AS s FROM orders WHERE order_status = 'Refunded'").get().s);
      const lowStockProducts = db.prepare('SELECT id, name, sku, stock, low_stock_threshold, image_url FROM products WHERE is_archived = 0 AND stock <= low_stock_threshold ORDER BY stock ASC').all();
      const recentOrders = db.prepare('SELECT id, order_number, customer_name, customer_email, total_inr, payment_method, payment_status, order_status, courier_name, tracking_number, created_at FROM orders ORDER BY id DESC LIMIT 8').all();

      // Build last 14 days revenue series
      const salesRows = db.prepare(`
        SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS orders, COALESCE(SUM(total_inr), 0) AS revenue
        FROM orders
        WHERE order_status NOT IN ('Cancelled', 'Refunded')
          AND date(created_at) >= date('now', '-13 days')
        GROUP BY day
        ORDER BY day ASC
      `).all();
      const rowMap = Object.fromEntries(salesRows.map((r) => [r.day, r]));
      const chartSeries = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        const key = d.toISOString().slice(0, 10);
        chartSeries.push({
          day: key,
          label: `${d.getDate()}/${d.getMonth() + 1}`,
          revenue: Number(rowMap[key]?.revenue || 0),
          orders: Number(rowMap[key]?.orders || 0),
        });
      }

      return sendJson(res, 200, {
        stats: {
          totalSales,
          totalOrders,
          totalProducts,
          totalCustomers,
          pendingOrders,
          lowStockCount: lowStockProducts.length,
          lowPackagingCount,
          openReturnsCount,
          supplierCount,
          totalExpenses,
          totalRefunded,
          netProfitEstimate: Math.round((totalSales - totalExpenses) * 100) / 100,
          unreadMessages,
          newsletterCount,
        },
        lowStockProducts,
        recentOrders,
        chartSeries,
      });
    }

    // Categories
    if (method === 'GET' && pathname === '/api/admin/categories') {
      const categories = db.prepare(`
        SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
        FROM categories c ORDER BY c.sort_order, c.name
      `).all();
      return sendJson(res, 200, { categories });
    }
    if (method === 'POST' && pathname === '/api/admin/categories') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 80);
      if (!name) return sendError(res, 400, 'Category name is required.');
      const slug = slugify(body.slug || name);
      const desc = cleanStr(body.description || '', 240);
      const sortOrder = toPositiveInt(body.sort_order, 10, 999);
      try {
        const r = db.prepare('INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)').run(name, slug, desc, sortOrder);
        return sendJson(res, 201, { category: db.prepare('SELECT * FROM categories WHERE id = ?').get(r.lastInsertRowid) });
      } catch {
        return sendError(res, 409, 'Category with that name or slug already exists.');
      }
    }
    const adminCatMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
    if (method === 'DELETE' && adminCatMatch) {
      db.prepare('DELETE FROM categories WHERE id = ?').run(Number(adminCatMatch[1]));
      return sendJson(res, 200, { ok: true });
    }

    // Image Upload (supports multipart/form-data OR JSON base64 dataUrl)
    if (method === 'POST' && pathname === '/api/admin/upload') {
      const ct = String(req.headers['content-type'] || '');
      let fileBuf = null;
      if (ct.includes('multipart/form-data')) {
        const raw = await readBodyBuffer(req, 5 * 1024 * 1024);
        fileBuf = parseMultipartUpload(raw, ct);
      } else {
        const body = await readJson(req, 6 * 1024 * 1024);
        const dataUrl = String(body.dataUrl || '');
        const match = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (match) {
          fileBuf = Buffer.from(match[1], 'base64');
        }
      }
      if (!fileBuf || !fileBuf.length) return sendError(res, 400, 'No valid image file uploaded.');
      if (fileBuf.length > 4 * 1024 * 1024) return sendError(res, 413, 'Image must be 4 MB or smaller.');
      const detected = detectImageType(fileBuf);
      if (!detected) return sendError(res, 400, 'Unsupported file format. Please upload PNG, JPG, WEBP, or GIF.');
      const filename = `boond-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${detected.ext}`;
      fs.writeFileSync(path.join(activeUploadsDir, filename), fileBuf);
      return sendJson(res, 201, { url: `/uploads/${filename}`, filename, mime: detected.mime });
    }

    // Admin Products CRUD (Full field support, strict validation, safe archiving & stock history)
    if (method === 'GET' && pathname === '/api/admin/products') {
      return sendJson(res, 200, { products: listProducts({ includeInactive: true, sort: 'featured' }) });
    }
    if (method === 'POST' && pathname === '/api/admin/products') {
      const body = await readJson(req);
      const { errors, data } = validateAndNormalizeProduct(body, null);
      if (Object.keys(errors).length > 0) {
        const firstMsg = Object.values(errors)[0];
        return sendError(res, 400, firstMsg, { fields: errors });
      }

      let createdId;
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = db.prepare(`
          INSERT INTO products (
            name, slug, category_id, sku, shape_style, tagline, short_description, description,
            price_inr, compare_at_price_inr, discount_percent, stock, low_stock_threshold, sheet_count,
            weight_grams, dimensions, packaging_info, usage_notes,
            specifications_json, variants_json, image_url, cutout_url, gallery_json,
            accent_color, seo_title, seo_description, is_featured, is_active, is_archived
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          data.name, data.slug, data.category_id, data.sku, data.shape_style, data.tagline,
          data.short_description, data.description, data.price_inr, data.compare_at_price_inr,
          data.discount_percent, data.stock, data.low_stock_threshold, data.sheet_count,
          data.weight_grams, data.dimensions, data.packaging_info, data.usage_notes,
          data.specifications_json, data.variants_json, data.image_url, data.cutout_url,
          data.gallery_json, data.accent_color, data.seo_title, data.seo_description,
          data.is_featured, data.is_active, data.is_archived
        );
        createdId = Number(r.lastInsertRowid);
        recordStockMovement({
          productId: createdId,
          delta: data.stock,
          previousStock: 0,
          newStock: data.stock,
          reason: 'initial_stock',
          note: 'Opening stock when product was created',
          changedBy: currentUser.id,
        });
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        if (String(e.message).includes('UNIQUE')) {
          return sendError(res, 409, 'A product with that slug or SKU already exists.');
        }
        throw e;
      }
      return sendJson(res, 201, { product: fetchProductById(createdId) });
    }

    const adminProdStockMovMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/stock-movements$/);
    if (method === 'GET' && adminProdStockMovMatch) {
      const id = Number(adminProdStockMovMatch[1]);
      const product = fetchProductById(id);
      if (!product) return sendError(res, 404, 'Product not found.');
      const movements = db.prepare(`
        SELECT sm.*, u.name AS changed_by_name, u.email AS changed_by_email
        FROM stock_movements sm
        LEFT JOIN users u ON u.id = sm.changed_by
        WHERE sm.product_id = ?
        ORDER BY sm.id DESC
        LIMIT 100
      `).all(id);
      return sendJson(res, 200, { product, movements });
    }

    const adminProdStockMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/stock$/);
    if (method === 'POST' && adminProdStockMatch) {
      const id = Number(adminProdStockMatch[1]);
      const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Product not found.');
      const body = await readJson(req);
      const mode = String(body.mode || 'set');
      const note = cleanStr(body.note || '', 260);
      const prevStock = Number(existing.stock);
      let nextStock = prevStock;
      let reason = 'adjustment';

      if (mode === 'out_of_stock') {
        nextStock = 0;
        reason = 'marked_out_of_stock';
      } else if (mode === 'restock') {
        const amt = Number(body.quantity);
        if (!Number.isInteger(amt) || amt <= 0) return sendError(res, 400, 'Restock quantity must be a positive whole number.');
        nextStock = prevStock + amt;
        reason = 'restock';
      } else if (mode === 'adjust') {
        const delta = Number(body.delta);
        if (!Number.isInteger(delta) || delta === 0) return sendError(res, 400, 'Adjustment must be a non-zero whole number.');
        nextStock = Math.max(0, prevStock + delta);
        reason = delta > 0 ? 'restock' : 'manual_deduction';
      } else {
        const exact = Number(body.stock);
        if (!Number.isInteger(exact) || exact < 0) return sendError(res, 400, 'Stock quantity must be a whole number (0 or higher).');
        nextStock = exact;
        reason = 'stock_set';
      }

      const nextLow = body.low_stock_threshold !== undefined && body.low_stock_threshold !== ''
        ? Math.max(0, Math.floor(Number(body.low_stock_threshold)))
        : existing.low_stock_threshold;
      if (!Number.isFinite(nextLow) || nextLow < 0) {
        return sendError(res, 400, 'Low-stock threshold must be 0 or higher.');
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare("UPDATE products SET stock = ?, low_stock_threshold = ?, updated_at = datetime('now') WHERE id = ?")
          .run(nextStock, nextLow, id);
        if (nextStock !== prevStock || mode === 'out_of_stock') {
          recordStockMovement({
            productId: id,
            delta: nextStock - prevStock,
            previousStock: prevStock,
            newStock: nextStock,
            reason,
            note: note || (mode === 'out_of_stock' ? 'Marked out of stock by admin' : `Stock updated via ${mode}`),
            changedBy: currentUser.id,
          });
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      const movements = db.prepare(`
        SELECT sm.*, u.name AS changed_by_name
        FROM stock_movements sm LEFT JOIN users u ON u.id = sm.changed_by
        WHERE sm.product_id = ? ORDER BY sm.id DESC LIMIT 50
      `).all(id);
      return sendJson(res, 200, { product: fetchProductById(id), movements });
    }

    const adminProdRestoreMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/restore$/);
    if (method === 'POST' && adminProdRestoreMatch) {
      const id = Number(adminProdRestoreMatch[1]);
      const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Product not found.');
      db.prepare("UPDATE products SET is_archived = 0, is_active = 1, updated_at = datetime('now') WHERE id = ?").run(id);
      return sendJson(res, 200, { product: fetchProductById(id) });
    }

    const adminProdMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
    if (adminProdMatch) {
      const id = Number(adminProdMatch[1]);
      const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Product not found.');

      if (method === 'GET') {
        const movements = db.prepare(`
          SELECT sm.*, u.name AS changed_by_name
          FROM stock_movements sm LEFT JOIN users u ON u.id = sm.changed_by
          WHERE sm.product_id = ? ORDER BY sm.id DESC LIMIT 30
        `).all(id);
        return sendJson(res, 200, { product: fetchProductById(id), stock_movements: movements });
      }

      if (method === 'PUT') {
        const body = await readJson(req);
        const { errors, data } = validateAndNormalizeProduct(body, existing);
        if (Object.keys(errors).length > 0) {
          const firstMsg = Object.values(errors)[0];
          return sendError(res, 400, firstMsg, { fields: errors });
        }

        const prevStock = Number(existing.stock);
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`
            UPDATE products SET
              name = ?, slug = ?, category_id = ?, sku = ?, shape_style = ?, tagline = ?,
              short_description = ?, description = ?, price_inr = ?, compare_at_price_inr = ?,
              discount_percent = ?, stock = ?, low_stock_threshold = ?, sheet_count = ?, weight_grams = ?,
              dimensions = ?, packaging_info = ?, usage_notes = ?,
              specifications_json = ?, variants_json = ?, image_url = ?, cutout_url = ?, gallery_json = ?,
              accent_color = ?, seo_title = ?, seo_description = ?,
              is_featured = ?, is_active = ?, is_archived = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(
            data.name, data.slug, data.category_id, data.sku, data.shape_style, data.tagline,
            data.short_description, data.description, data.price_inr, data.compare_at_price_inr,
            data.discount_percent, data.stock, data.low_stock_threshold, data.sheet_count, data.weight_grams,
            data.dimensions, data.packaging_info, data.usage_notes,
            data.specifications_json, data.variants_json, data.image_url, data.cutout_url, data.gallery_json,
            data.accent_color, data.seo_title, data.seo_description,
            data.is_featured, data.is_active, data.is_archived,
            id
          );
          if (data.stock !== prevStock) {
            recordStockMovement({
              productId: id,
              delta: data.stock - prevStock,
              previousStock: prevStock,
              newStock: data.stock,
              reason: data.stock > prevStock ? 'restock' : 'adjustment',
              note: cleanStr(body.stock_note || 'Stock updated from Edit Product', 240),
              changedBy: currentUser.id,
            });
          }
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          if (String(e.message).includes('UNIQUE')) {
            return sendError(res, 409, 'Another product already uses that slug or SKU.');
          }
          throw e;
        }
        return sendJson(res, 200, { product: fetchProductById(id) });
      }

      if (method === 'DELETE') {
        const orderCount = Number(db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE product_id = ?').get(id).c);
        const mode = String(searchParams.get('mode') || '').toLowerCase();

        // Always archive when order history references this product (or when explicitly requested)
        if (mode === 'archive' || orderCount > 0) {
          db.prepare("UPDATE products SET is_archived = 1, is_active = 0, is_featured = 0, updated_at = datetime('now') WHERE id = ?").run(id);
          return sendJson(res, 200, {
            ok: true,
            archived: true,
            order_count: orderCount,
            message: orderCount > 0
              ? `Archived safely because ${orderCount} order item(s) reference this product. Order history remains intact.`
              : 'Product archived successfully.',
            product: fetchProductById(id),
          });
        }
        db.prepare('DELETE FROM products WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true, deleted: true, archived: false, message: 'Product permanently deleted.' });
      }
    }

    // Admin Orders
    if (method === 'GET' && pathname === '/api/admin/orders') {
      const status = cleanStr(searchParams.get('status') || '', 40);
      const search = cleanStr(searchParams.get('search') || '', 120);
      const where = [];
      const params = [];
      if (status && ORDER_STATUSES.includes(status)) {
        where.push('order_status = ?');
        params.push(status);
      }
      if (search) {
        where.push('(order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ? OR customer_phone LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      const rows = db.prepare(`SELECT id FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC`).all(...params);
      return sendJson(res, 200, { orders: rows.map((r) => fetchOrderFull(r.id)) });
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
    if (method === 'GET' && adminOrderMatch) {
      const order = fetchOrderFull(Number(adminOrderMatch[1]));
      if (!order) return sendError(res, 404, 'Order not found.');
      return sendJson(res, 200, { order });
    }

    const adminOrderStatusMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
    if (method === 'PATCH' && adminOrderStatusMatch) {
      const orderId = Number(adminOrderStatusMatch[1]);
      const body = await readJson(req);
      const nextStatus = cleanStr(body.status, 30);
      const note = cleanStr(body.note || '', 260);
      if (!ORDER_STATUSES.includes(nextStatus)) {
        return sendError(res, 400, 'Invalid order status.');
      }
      const cur = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!cur) return sendError(res, 404, 'Order not found.');

      db.exec('BEGIN IMMEDIATE');
      try {
        // Restore stock if cancelling a previously active order
        if (nextStatus === 'Cancelled' && cur.order_status !== 'Cancelled' && cur.order_status !== 'Refunded') {
          const items = db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(orderId);
          for (const it of items) {
            if (it.product_id) {
              const pRow = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id);
              if (pRow) {
                db.prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?").run(it.quantity, it.product_id);
                recordStockMovement({
                  productId: it.product_id,
                  delta: it.quantity,
                  previousStock: pRow.stock,
                  newStock: pRow.stock + it.quantity,
                  reason: 'order_cancel_restore',
                  note: `Restored after cancelling order ${cur.order_number}`,
                  referenceOrder: cur.order_number,
                  changedBy: currentUser.id,
                });
              }
            }
          }
        }
        // Handle test-mode refund record when marking Refunded
        let paymentStatusUpdate = cur.payment_status;
        if (nextStatus === 'Refunded') {
          const pay = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(orderId);
          if (pay && pay.status === 'VERIFIED') {
            const rfndId = generateRefundId();
            db.prepare("UPDATE payments SET status = 'REFUNDED', refund_id = ?, updated_at = datetime('now') WHERE id = ?").run(rfndId, pay.id);
            paymentStatusUpdate = 'REFUNDED';
          }
        }
        if (nextStatus === 'Delivered' && cur.payment_method === 'COD' && body.mark_cod_paid) {
          paymentStatusUpdate = 'VERIFIED';
        }

        const courierName = body.courier_name !== undefined ? cleanStr(body.courier_name, 80) : (cur.courier_name || '');
        const trackingNumber = body.tracking_number !== undefined ? cleanStr(body.tracking_number, 100) : (cur.tracking_number || '');
        const shippedAt = nextStatus === 'Shipped' && !cur.shipped_at ? new Date().toISOString() : (cur.shipped_at || '');
        const deliveredAt = nextStatus === 'Delivered' && !cur.delivered_at ? new Date().toISOString() : (cur.delivered_at || '');

        db.prepare(`
          UPDATE orders
          SET order_status = ?, payment_status = ?, courier_name = ?, tracking_number = ?,
              shipped_at = ?, delivered_at = ?, tracking_note = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(nextStatus, paymentStatusUpdate, courierName, trackingNumber, shippedAt, deliveredAt, note || cur.tracking_note, orderId);

        db.prepare('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)').run(
          orderId, nextStatus, note || `Status updated to ${nextStatus}.`, currentUser.id
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      return sendJson(res, 200, { order: fetchOrderFull(orderId) });
    }

    // Admin Customers
    if (method === 'GET' && pathname === '/api/admin/customers') {
      const users = db.prepare(`
        SELECT u.id, u.name, u.email, u.phone, u.created_at,
               (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id OR LOWER(o.customer_email) = LOWER(u.email)) AS order_count,
               (SELECT COALESCE(SUM(o.total_inr), 0) FROM orders o WHERE (o.user_id = u.id OR LOWER(o.customer_email) = LOWER(u.email)) AND o.order_status NOT IN ('Cancelled','Refunded')) AS total_spent
        FROM users u
        WHERE u.role = 'customer'
        ORDER BY u.created_at DESC
      `).all();

      // Also include guest buyers from orders who haven't registered
      const guests = db.prepare(`
        SELECT NULL AS id, customer_name AS name, LOWER(customer_email) AS email, customer_phone AS phone,
               MIN(created_at) AS created_at, COUNT(*) AS order_count,
               COALESCE(SUM(CASE WHEN order_status NOT IN ('Cancelled','Refunded') THEN total_inr ELSE 0 END), 0) AS total_spent
        FROM orders
        WHERE LOWER(customer_email) NOT IN (SELECT LOWER(email) FROM users)
        GROUP BY LOWER(customer_email)
      `).all();

      return sendJson(res, 200, { customers: [...users, ...guests] });
    }

    if (method === 'GET' && pathname === '/api/admin/customer-orders') {
      const email = cleanStr(searchParams.get('email') || '', 120).toLowerCase();
      if (!email) return sendError(res, 400, 'Customer email required.');
      const rows = db.prepare('SELECT id FROM orders WHERE LOWER(customer_email) = ? ORDER BY id DESC').all(email);
      return sendJson(res, 200, { orders: rows.map((r) => fetchOrderFull(r.id)) });
    }

    // Admin Coupons CRUD
    if (method === 'GET' && pathname === '/api/admin/coupons') {
      return sendJson(res, 200, { coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() });
    }
    if (method === 'POST' && pathname === '/api/admin/coupons') {
      const body = await readJson(req);
      const code = cleanStr(body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const type = body.type === 'FIXED' ? 'FIXED' : 'PERCENT';
      const value = toMoney(body.value, 0);
      if (!code || value <= 0) return sendError(res, 400, 'Valid coupon code and discount value required.');
      if (type === 'PERCENT' && value > 90) return sendError(res, 400, 'Percentage discount cannot exceed 90%.');
      try {
        const r = db.prepare(`
          INSERT INTO coupons (code, description, type, value, min_order_inr, max_discount_inr, expires_at, usage_limit, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          code,
          cleanStr(body.description || '', 180),
          type,
          value,
          toMoney(body.min_order_inr, 0),
          toMoney(body.max_discount_inr, 0),
          cleanStr(body.expires_at || '', 40),
          toPositiveInt(body.usage_limit, 0, 1000000),
          body.is_active === false ? 0 : 1
        );
        return sendJson(res, 201, { coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(r.lastInsertRowid) });
      } catch {
        return sendError(res, 409, 'Coupon code already exists.');
      }
    }
    const adminCouponMatch = pathname.match(/^\/api\/admin\/coupons\/(\d+)$/);
    if (adminCouponMatch) {
      const id = Number(adminCouponMatch[1]);
      if (method === 'PUT') {
        const body = await readJson(req);
        const cur = db.prepare('SELECT * FROM coupons WHERE id = ?').get(id);
        if (!cur) return sendError(res, 404, 'Coupon not found.');
        db.prepare(`
          UPDATE coupons SET description = ?, type = ?, value = ?, min_order_inr = ?, max_discount_inr = ?, expires_at = ?, usage_limit = ?, is_active = ?
          WHERE id = ?
        `).run(
          cleanStr(body.description ?? cur.description, 180),
          body.type === 'FIXED' || body.type === 'PERCENT' ? body.type : cur.type,
          body.value !== undefined ? toMoney(body.value, cur.value) : cur.value,
          body.min_order_inr !== undefined ? toMoney(body.min_order_inr, 0) : cur.min_order_inr,
          body.max_discount_inr !== undefined ? toMoney(body.max_discount_inr, 0) : cur.max_discount_inr,
          cleanStr(body.expires_at ?? cur.expires_at, 40),
          body.usage_limit !== undefined ? toPositiveInt(body.usage_limit, 0, 1000000) : cur.usage_limit,
          body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
          id
        );
        return sendJson(res, 200, { coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // Admin Reviews Moderation
    if (method === 'GET' && pathname === '/api/admin/reviews') {
      const reviews = db.prepare(`
        SELECT r.*, p.name AS product_name, p.slug AS product_slug
        FROM reviews r JOIN products p ON p.id = r.product_id
        ORDER BY r.id DESC
      `).all();
      return sendJson(res, 200, { reviews });
    }
    const adminRevMatch = pathname.match(/^\/api\/admin\/reviews\/(\d+)$/);
    if (adminRevMatch) {
      const id = Number(adminRevMatch[1]);
      if (method === 'PATCH') {
        const body = await readJson(req);
        db.prepare('UPDATE reviews SET is_approved = ? WHERE id = ?').run(body.is_approved ? 1 : 0, id);
        return sendJson(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // Admin Store Settings & CMS
    if (method === 'GET' && pathname === '/api/admin/settings') {
      return sendJson(res, 200, { settings: getPublicSettings() });
    }
    if (method === 'PUT' && pathname === '/api/admin/settings') {
      const body = await readJson(req);
      const allowedKeys = [
        'store_name', 'tagline_hi', 'tagline_secondary', 'logo_url', 'banner_url',
        'shipping_flat_inr', 'free_shipping_above_inr', 'cod_enabled', 'online_payment_test_enabled',
        'promo_bar_text', 'hero_heading', 'hero_subheading', 'intro_heading', 'intro_text',
        'showcase_heading', 'showcase_text', 'story_heading', 'cta_heading', 'story_paragraphs',
        'faq_items', 'contact_email', 'contact_phone', 'whatsapp_number', 'business_address',
        'social_links', 'analytics_measurement_id', 'featured_product_slugs',
      ];
      for (const k of allowedKeys) {
        if (body[k] !== undefined) {
          if (k === 'shipping_flat_inr' || k === 'free_shipping_above_inr') {
            setSetting(k, toMoney(body[k], 0));
          } else if (k === 'cod_enabled' || k === 'online_payment_test_enabled') {
            setSetting(k, Boolean(body[k]));
          } else if (k === 'logo_url' || k === 'banner_url') {
            if (isValidUrlOrPath(body[k])) setSetting(k, body[k].trim());
          } else {
            setSetting(k, body[k]);
          }
        }
      }
      return sendJson(res, 200, { settings: getPublicSettings() });
    }

    // Admin Messages & Newsletter
    if (method === 'GET' && pathname === '/api/admin/messages') {
      return sendJson(res, 200, { messages: db.prepare('SELECT * FROM contact_messages ORDER BY id DESC').all() });
    }
    const adminMsgMatch = pathname.match(/^\/api\/admin\/messages\/(\d+)$/);
    if (method === 'PATCH' && adminMsgMatch) {
      const body = await readJson(req);
      const status = ['New', 'Read', 'Resolved'].includes(body.status) ? body.status : 'Read';
      db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, Number(adminMsgMatch[1]));
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/admin/newsletter') {
      return sendJson(res, 200, { subscribers: db.prepare('SELECT * FROM newsletter_subscribers ORDER BY id DESC').all() });
    }

    // ==================== SUPPLIERS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/suppliers') {
      const suppliers = db.prepare(`
        SELECT s.*, (SELECT COUNT(*) FROM packaging_materials pm WHERE pm.supplier_id = s.id) AS material_count
        FROM suppliers s ORDER BY s.id DESC
      `).all();
      return sendJson(res, 200, { suppliers });
    }
    if (method === 'POST' && pathname === '/api/admin/suppliers') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 120);
      if (!name) return sendError(res, 400, 'Supplier name is required.');
      const status = ['Active', 'Paused', 'Archived'].includes(body.status) ? body.status : 'Active';
      const r = db.prepare(`
        INSERT INTO suppliers (name, contact_person, email, phone, city, category, lead_time_days, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name,
        cleanStr(body.contact_person || '', 100),
        cleanStr(body.email || '', 120),
        cleanStr(body.phone || '', 30),
        cleanStr(body.city || '', 80),
        cleanStr(body.category || 'Packaging', 60),
        toPositiveInt(body.lead_time_days, 7, 365),
        status,
        cleanMultiline(body.notes || '', 600)
      );
      return sendJson(res, 201, { supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(r.lastInsertRowid) });
    }
    const supMatch = pathname.match(/^\/api\/admin\/suppliers\/(\d+)$/);
    if (supMatch) {
      const id = Number(supMatch[1]);
      const cur = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
      if (!cur) return sendError(res, 404, 'Supplier not found.');
      if (method === 'PUT') {
        const body = await readJson(req);
        const status = ['Active', 'Paused', 'Archived'].includes(body.status) ? body.status : cur.status;
        db.prepare(`
          UPDATE suppliers SET name = ?, contact_person = ?, email = ?, phone = ?, city = ?, category = ?, lead_time_days = ?, status = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          cleanStr(body.name ?? cur.name, 120),
          cleanStr(body.contact_person ?? cur.contact_person, 100),
          cleanStr(body.email ?? cur.email, 120),
          cleanStr(body.phone ?? cur.phone, 30),
          cleanStr(body.city ?? cur.city, 80),
          cleanStr(body.category ?? cur.category, 60),
          body.lead_time_days !== undefined ? toPositiveInt(body.lead_time_days, cur.lead_time_days, 365) : cur.lead_time_days,
          status,
          cleanMultiline(body.notes ?? cur.notes, 600),
          id
        );
        return sendJson(res, 200, { supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== PACKAGING MATERIALS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/packaging') {
      const materials = db.prepare(`
        SELECT pm.*, s.name AS supplier_name
        FROM packaging_materials pm
        LEFT JOIN suppliers s ON s.id = pm.supplier_id
        ORDER BY pm.id DESC
      `).all();
      return sendJson(res, 200, { materials });
    }
    if (method === 'POST' && pathname === '/api/admin/packaging') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 120);
      const sku = cleanStr(body.sku || `PKG-${crypto.randomBytes(2).toString('hex').toUpperCase()}`, 40).toUpperCase();
      if (!name) return sendError(res, 400, 'Material name is required.');
      const supplierId = body.supplier_id ? toPositiveInt(body.supplier_id, null) : null;
      try {
        const r = db.prepare(`
          INSERT INTO packaging_materials (name, sku, category, unit, stock_qty, reorder_level, unit_cost_inr, supplier_id, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          name, sku,
          cleanStr(body.category || 'Sleeve', 60),
          cleanStr(body.unit || 'pcs', 24),
          toPositiveInt(body.stock_qty, 0, 10000000),
          toPositiveInt(body.reorder_level, 100, 1000000),
          toMoney(body.unit_cost_inr, 0),
          supplierId || null,
          cleanMultiline(body.notes || '', 500)
        );
        return sendJson(res, 201, { material: db.prepare('SELECT * FROM packaging_materials WHERE id = ?').get(r.lastInsertRowid) });
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return sendError(res, 409, 'Packaging SKU already exists.');
        throw e;
      }
    }
    const pkgMatch = pathname.match(/^\/api\/admin\/packaging\/(\d+)$/);
    if (pkgMatch) {
      const id = Number(pkgMatch[1]);
      const cur = db.prepare('SELECT * FROM packaging_materials WHERE id = ?').get(id);
      if (!cur) return sendError(res, 404, 'Packaging material not found.');
      if (method === 'PUT') {
        const body = await readJson(req);
        const supplierId = body.supplier_id !== undefined ? (body.supplier_id ? toPositiveInt(body.supplier_id, null) : null) : cur.supplier_id;
        try {
          db.prepare(`
            UPDATE packaging_materials SET name = ?, sku = ?, category = ?, unit = ?, stock_qty = ?, reorder_level = ?, unit_cost_inr = ?, supplier_id = ?, notes = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(
            cleanStr(body.name ?? cur.name, 120),
            cleanStr(body.sku ?? cur.sku, 40).toUpperCase(),
            cleanStr(body.category ?? cur.category, 60),
            cleanStr(body.unit ?? cur.unit, 24),
            body.stock_qty !== undefined ? toPositiveInt(body.stock_qty, cur.stock_qty, 10000000) : cur.stock_qty,
            body.reorder_level !== undefined ? toPositiveInt(body.reorder_level, cur.reorder_level, 1000000) : cur.reorder_level,
            body.unit_cost_inr !== undefined ? toMoney(body.unit_cost_inr, cur.unit_cost_inr) : cur.unit_cost_inr,
            supplierId || null,
            cleanMultiline(body.notes ?? cur.notes, 500),
            id
          );
          return sendJson(res, 200, { material: db.prepare('SELECT * FROM packaging_materials WHERE id = ?').get(id) });
        } catch (e) {
          if (String(e.message).includes('UNIQUE')) return sendError(res, 409, 'Another material already uses that SKU.');
          throw e;
        }
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM packaging_materials WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== EXPENSES CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/expenses') {
      const expenses = db.prepare('SELECT * FROM expenses ORDER BY incurred_on DESC, id DESC').all();
      const total = Number(db.prepare('SELECT COALESCE(SUM(amount_inr), 0) AS s FROM expenses').get().s);
      return sendJson(res, 200, { expenses, total_inr: total });
    }
    if (method === 'POST' && pathname === '/api/admin/expenses') {
      const body = await readJson(req);
      const title = cleanStr(body.title, 140);
      const amount = toMoney(body.amount_inr, -1);
      if (!title || amount < 0) return sendError(res, 400, 'Expense title and valid amount are required.');
      const r = db.prepare(`
        INSERT INTO expenses (title, category, amount_inr, incurred_on, vendor, payment_mode, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        title,
        cleanStr(body.category || 'Operations', 60),
        amount,
        cleanStr(body.incurred_on || new Date().toISOString().slice(0, 10), 20),
        cleanStr(body.vendor || '', 100),
        cleanStr(body.payment_mode || 'UPI', 40),
        cleanMultiline(body.notes || '', 500)
      );
      return sendJson(res, 201, { expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid) });
    }
    const expMatch = pathname.match(/^\/api\/admin\/expenses\/(\d+)$/);
    if (expMatch) {
      const id = Number(expMatch[1]);
      if (method === 'PUT') {
        const cur = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
        if (!cur) return sendError(res, 404, 'Expense not found.');
        const body = await readJson(req);
        db.prepare(`
          UPDATE expenses SET title = ?, category = ?, amount_inr = ?, incurred_on = ?, vendor = ?, payment_mode = ?, notes = ?
          WHERE id = ?
        `).run(
          cleanStr(body.title ?? cur.title, 140),
          cleanStr(body.category ?? cur.category, 60),
          body.amount_inr !== undefined ? toMoney(body.amount_inr, cur.amount_inr) : cur.amount_inr,
          cleanStr(body.incurred_on ?? cur.incurred_on, 20),
          cleanStr(body.vendor ?? cur.vendor, 100),
          cleanStr(body.payment_mode ?? cur.payment_mode, 40),
          cleanMultiline(body.notes ?? cur.notes, 500),
          id
        );
        return sendJson(res, 200, { expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== RETURNS & REFUNDS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/returns') {
      const returns = db.prepare(`
        SELECT rt.*, o.customer_name, o.customer_email, o.total_inr AS order_total_inr, o.payment_status, o.order_status
        FROM returns rt
        JOIN orders o ON o.id = rt.order_id
        ORDER BY rt.id DESC
      `).all();
      return sendJson(res, 200, { returns });
    }
    if (method === 'POST' && pathname === '/api/admin/returns') {
      const body = await readJson(req);
      const orderNum = cleanStr(body.order_number || '', 40).toUpperCase();
      const orderIdInput = toPositiveInt(body.order_id, 0);
      const order = orderIdInput
        ? db.prepare('SELECT * FROM orders WHERE id = ?').get(orderIdInput)
        : db.prepare('SELECT * FROM orders WHERE UPPER(order_number) = ?').get(orderNum);
      if (!order) return sendError(res, 404, 'Matching order not found.');
      const reason = cleanMultiline(body.reason || '', 500);
      if (!reason) return sendError(res, 400, 'Return reason is required.');
      const resolution = ['Refund', 'Replacement', 'Store Credit'].includes(body.resolution) ? body.resolution : 'Refund';
      const refundAmt = body.refund_amount_inr !== undefined ? Math.min(Number(order.total_inr), toMoney(body.refund_amount_inr, 0)) : Number(order.total_inr);
      const r = db.prepare(`
        INSERT INTO returns (order_id, order_number, reason, resolution, refund_amount_inr, status, admin_note)
        VALUES (?, ?, ?, ?, ?, 'Requested', ?)
      `).run(order.id, order.order_number, reason, resolution, refundAmt, cleanMultiline(body.admin_note || '', 400));
      return sendJson(res, 201, { return_request: db.prepare('SELECT * FROM returns WHERE id = ?').get(r.lastInsertRowid) });
    }
    const retMatch = pathname.match(/^\/api\/admin\/returns\/(\d+)$/);
    if (retMatch) {
      const id = Number(retMatch[1]);
      const cur = db.prepare('SELECT * FROM returns WHERE id = ?').get(id);
      if (!cur) return sendError(res, 404, 'Return request not found.');
      if (method === 'PATCH') {
        const body = await readJson(req);
        const nextStatus = ['Requested', 'Approved', 'Processing', 'Completed', 'Rejected'].includes(body.status) ? body.status : cur.status;
        const adminNote = cleanMultiline(body.admin_note ?? cur.admin_note, 400);
        const refundAmt = body.refund_amount_inr !== undefined ? toMoney(body.refund_amount_inr, cur.refund_amount_inr) : cur.refund_amount_inr;

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`
            UPDATE returns SET status = ?, admin_note = ?, refund_amount_inr = ?, updated_at = datetime('now') WHERE id = ?
          `).run(nextStatus, adminNote, refundAmt, id);

          if (nextStatus === 'Completed' && cur.resolution === 'Refund' && body.sync_order_refund !== false) {
            const ord = db.prepare('SELECT * FROM orders WHERE id = ?').get(cur.order_id);
            if (ord && ord.order_status !== 'Refunded') {
              const pay = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(ord.id);
              let payStatus = ord.payment_status;
              if (pay && pay.status === 'VERIFIED') {
                const rfndId = generateRefundId();
                db.prepare("UPDATE payments SET status = 'REFUNDED', refund_id = ?, updated_at = datetime('now') WHERE id = ?").run(rfndId, pay.id);
                payStatus = 'REFUNDED';
              }
              db.prepare("UPDATE orders SET order_status = 'Refunded', payment_status = ?, updated_at = datetime('now') WHERE id = ?").run(payStatus, ord.id);
              db.prepare('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)').run(
                ord.id, 'Refunded', `Return #${id} completed: ₹${refundAmt}`, currentUser.id
              );
            }
          }
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
        return sendJson(res, 200, { return_request: db.prepare('SELECT * FROM returns WHERE id = ?').get(id) });
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM returns WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== BUSINESS REPORTS & ANALYTICS ====================
    if (method === 'GET' && pathname === '/api/admin/reports') {
      const salesAgg = db.prepare(`
        SELECT
          COUNT(*) AS active_orders,
          COALESCE(SUM(subtotal_inr), 0) AS gross_sales,
          COALESCE(SUM(discount_inr), 0) AS total_discounts,
          COALESCE(SUM(shipping_inr), 0) AS shipping_collected,
          COALESCE(SUM(total_inr), 0) AS net_sales
        FROM orders
        WHERE order_status NOT IN ('Cancelled', 'Refunded')
      `).get();
      const refundedAmt = Number(db.prepare("SELECT COALESCE(SUM(total_inr), 0) AS s FROM orders WHERE order_status = 'Refunded'").get().s);
      const totalExpenses = Number(db.prepare('SELECT COALESCE(SUM(amount_inr), 0) AS s FROM expenses').get().s);
      const packagingValue = Number(db.prepare('SELECT COALESCE(SUM(stock_qty * unit_cost_inr), 0) AS s FROM packaging_materials').get().s);
      const inventoryRetailValue = Number(db.prepare('SELECT COALESCE(SUM(stock * price_inr), 0) AS s FROM products WHERE is_active = 1').get().s);
      const avgOrderValue = salesAgg.active_orders > 0 ? Math.round((Number(salesAgg.net_sales) / Number(salesAgg.active_orders)) * 100) / 100 : 0;

      const byStatus = db.prepare('SELECT order_status AS status, COUNT(*) AS count, COALESCE(SUM(total_inr), 0) AS amount FROM orders GROUP BY order_status ORDER BY count DESC').all();
      const byProduct = db.prepare(`
        SELECT oi.product_name, SUM(oi.quantity) AS units_sold, COALESCE(SUM(oi.line_total_inr), 0) AS revenue
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.order_status NOT IN ('Cancelled', 'Refunded')
        GROUP BY oi.product_name
        ORDER BY revenue DESC
      `).all();
      const expensesByCategory = db.prepare(`
        SELECT category, COUNT(*) AS count, COALESCE(SUM(amount_inr), 0) AS total
        FROM expenses
        GROUP BY category
        ORDER BY total DESC
      `).all();
      const topCustomers = db.prepare(`
        SELECT customer_name AS name, LOWER(customer_email) AS email, COUNT(*) AS orders, COALESCE(SUM(total_inr), 0) AS spent
        FROM orders
        WHERE order_status NOT IN ('Cancelled', 'Refunded')
        GROUP BY LOWER(customer_email)
        ORDER BY spent DESC
        LIMIT 8
      `).all();

      return sendJson(res, 200, {
        summary: {
          active_orders: Number(salesAgg.active_orders),
          gross_sales: Number(salesAgg.gross_sales),
          total_discounts: Number(salesAgg.total_discounts),
          shipping_collected: Number(salesAgg.shipping_collected),
          net_sales: Number(salesAgg.net_sales),
          refunded_amount: refundedAmt,
          total_expenses: totalExpenses,
          net_profit_estimate: Math.round((Number(salesAgg.net_sales) - totalExpenses) * 100) / 100,
          avg_order_value: avgOrderValue,
          packaging_stock_value: Math.round(packagingValue * 100) / 100,
          inventory_retail_value: Math.round(inventoryRetailValue * 100) / 100,
        },
        byStatus,
        byProduct,
        expensesByCategory,
        topCustomers,
      });
    }

    // ==================== CSV EXPORTS ====================
    const exportMatch = pathname.match(/^\/api\/admin\/export\/([a-z]+)$/);
    if (method === 'GET' && exportMatch) {
      const type = exportMatch[1];
      const csvCell = (val) => {
        let s = String(val ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replaceAll('"', '""')}"`;
      };
      const toCsv = (headers, rows) => [headers.map(csvCell).join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\r\n');

      let csv = '';
      if (type === 'orders') {
        const rows = db.prepare('SELECT order_number, customer_name, customer_email, customer_phone, city, state, pincode, subtotal_inr, discount_inr, shipping_inr, total_inr, coupon_code, payment_method, payment_status, order_status, courier_name, tracking_number, created_at FROM orders ORDER BY id DESC').all();
        csv = toCsv(['order_number', 'customer_name', 'customer_email', 'customer_phone', 'city', 'state', 'pincode', 'subtotal_inr', 'discount_inr', 'shipping_inr', 'total_inr', 'coupon_code', 'payment_method', 'payment_status', 'order_status', 'courier_name', 'tracking_number', 'created_at'], rows);
      } else if (type === 'products') {
        const rows = db.prepare('SELECT sku, name, shape_style, price_inr, compare_at_price_inr, stock, low_stock_threshold, sheet_count, is_active FROM products ORDER BY id').all();
        csv = toCsv(['sku', 'name', 'shape_style', 'price_inr', 'compare_at_price_inr', 'stock', 'low_stock_threshold', 'sheet_count', 'is_active'], rows);
      } else if (type === 'packaging') {
        const rows = db.prepare("SELECT pm.sku, pm.name, pm.category, pm.unit, pm.stock_qty, pm.reorder_level, pm.unit_cost_inr, COALESCE(s.name, '') AS supplier_name FROM packaging_materials pm LEFT JOIN suppliers s ON s.id = pm.supplier_id ORDER BY pm.id").all();
        csv = toCsv(['sku', 'name', 'category', 'unit', 'stock_qty', 'reorder_level', 'unit_cost_inr', 'supplier_name'], rows);
      } else if (type === 'expenses') {
        const rows = db.prepare('SELECT incurred_on, title, category, amount_inr, vendor, payment_mode, notes FROM expenses ORDER BY incurred_on DESC').all();
        csv = toCsv(['incurred_on', 'title', 'category', 'amount_inr', 'vendor', 'payment_mode', 'notes'], rows);
      } else if (type === 'suppliers') {
        const rows = db.prepare('SELECT name, contact_person, email, phone, city, category, lead_time_days, status FROM suppliers ORDER BY id').all();
        csv = toCsv(['name', 'contact_person', 'email', 'phone', 'city', 'category', 'lead_time_days', 'status'], rows);
      } else if (type === 'returns') {
        const rows = db.prepare('SELECT order_number, resolution, refund_amount_inr, status, reason, admin_note, created_at FROM returns ORDER BY id DESC').all();
        csv = toCsv(['order_number', 'resolution', 'refund_amount_inr', 'status', 'reason', 'admin_note', 'created_at'], rows);
      } else {
        return sendError(res, 404, 'Unknown export type.');
      }
      setSecurityHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="boond-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      });
      res.end(csv);
      return;
    }

    return sendError(res, 404, 'Admin endpoint not found.');
  }

  return sendError(res, 404, 'API endpoint not found.');
}

function serveFileSafe(res, baseDir, relPath, cacheHeader = 'public, max-age=86400') {
  const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, safeRel);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return false;
  }
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  setSecurityHeaders(res);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheHeader,
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

export async function handleRequest(req, res) {
  try {
    const host = req.headers.host || `localhost:${config.port}`;
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() || 'http';
    const url = new URL(req.url || '/', `${proto}://${host}`);
    const pathname = decodeURIComponent(url.pathname);

    // 1. SEO Routes
    if (req.method === 'GET' && pathname === '/sitemap.xml') {
      setSecurityHeaders(res);
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
      res.end(buildSitemapXml(db));
      return;
    }
    if (req.method === 'GET' && pathname === '/robots.txt') {
      setSecurityHeaders(res);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(buildRobotsTxt());
      return;
    }

    // 2. API Routes
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    // 3. Uploaded media
    if (pathname.startsWith('/uploads/')) {
      const file = pathname.slice('/uploads/'.length);
      if (serveFileSafe(res, activeUploadsDir, file, 'public, max-age=604800')) return;
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    // 4. Static assets from public/
    if (pathname !== '/' && path.extname(pathname)) {
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=604800' : 'no-cache';
      if (serveFileSafe(res, config.publicDir, pathname.slice(1), cache)) return;
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    // 5. SPA fallback with dynamic server-side SEO meta + JSON-LD
    const seo = buildSeoPayload(db, pathname);
    const html = injectSeoHtml(indexTemplate, seo);
    setSecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(html);
  } catch (err) {
    const status = err?.status && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[BOOND Server Error]', err);
    if (!res.headersSent) {
      sendError(res, status, status >= 500 ? 'Something went wrong on our server. Please try again.' : err.message);
    } else {
      res.end();
    }
  }
}

export const server = http.createServer(handleRequest);

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule && !process.env.VERCEL) {
  server.listen(config.port, config.host, () => {
    console.log(`BOOND E-Commerce running at http://localhost:${config.port}`);
  });
}
