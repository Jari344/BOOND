import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './config.mjs';
import { initDatabase, getPersistenceMeta } from './db/client.mjs';
import { createRepositories, seedDocumentDatabase } from './repositories/index.mjs';
import {
  uploadImageAsset,
  deleteManagedImage,
  getStorageStatus,
  isManagedMediaUrl,
} from './services/blob-storage.mjs';
import {
  hashPassword, verifyPassword, createSession, destroySession,
  getSessionUser, buildSessionCookie, clearSessionCookie, checkRateLimit,
} from './auth.mjs';
import {
  cleanStr, cleanMultiline, isValidEmail, isValidIndianPhone, normalizeIndianPhone,
  isValidPincode, toPositiveInt, toMoney, slugify, isValidUrlOrPath, ORDER_STATUSES,
} from './validators.mjs';
import {
  createPaymentIntent, verifyPaymentSignature, simulateTestGatewayCallback, generateRefundId,
} from './payment.mjs';
import { buildSeoPayload, injectSeoHtml, buildSitemapXml, buildRobotsTxt } from './seo.mjs';

let reposPromise = null;
async function getRepos() {
  if (!reposPromise) {
    reposPromise = (async () => {
      const adapter = await initDatabase();
      const repos = await createRepositories(adapter);
      await seedDocumentDatabase(repos);
      return repos;
    })().catch((err) => {
      reposPromise = null;
      throw err;
    });
  }
  return reposPromise;
}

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
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https:",
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join('; ')
  );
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

function parseMultipartFiles(buffer, contentType) {
  const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) return { files: [], fields: {} };
  const boundary = `--${(m[1] || m[2]).trim()}`;
  const parts = buffer.toString('latin1').split(boundary);
  const files = [];
  const fields = {};

  for (const part of parts) {
    if (!part.includes('Content-Disposition:')) continue;
    let headerEnd = part.indexOf('\r\n\r\n');
    let sepLen = 4;
    if (headerEnd < 0) {
      headerEnd = part.indexOf('\n\n');
      sepLen = 2;
    }
    if (headerEnd < 0) continue;

    const rawHeaders = part.slice(0, headerEnd);
    const bodyLatin1 = part.slice(headerEnd + sepLen);
    const trimmed = bodyLatin1.endsWith('\r\n')
      ? bodyLatin1.slice(0, -2)
      : (bodyLatin1.endsWith('\n') ? bodyLatin1.slice(0, -1) : bodyLatin1);

    const fnMatch = rawHeaders.match(/filename="([^"]*)"/i);
    const nameMatch = rawHeaders.match(/name="([^"]*)"/i);
    if (fnMatch) {
      if (!fnMatch[1].trim()) continue;
      const buf = Buffer.from(trimmed, 'latin1');
      if (buf.length > 0) files.push({ buffer: buf, filename: fnMatch[1] });
    } else if (nameMatch) {
      fields[nameMatch[1]] = Buffer.from(trimmed, 'latin1').toString('utf8').trim();
    }
  }
  return { files, fields };
}

async function generateUniqueSlug(repos, input, excludeId = null) {
  const base = slugify(input || 'boond-edition');
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = await repos.products.findRawBySlug(candidate);
    if (!row || (excludeId && Number(row.id) === Number(excludeId))) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

async function generateUniqueSku(repos, name) {
  const prefix = String(name || 'BND').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'BND';
  for (let i = 0; i < 20; i++) {
    const candidate = `BND-${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    if (!(await repos.products.findRawBySku(candidate))) return candidate;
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

async function validateAndNormalizeProduct(repos, body, existing = null) {
  const errors = {};
  const isEdit = Boolean(existing);

  const name = body.name !== undefined ? cleanStr(body.name, 120) : (existing?.name || '');
  if (!name || name.length < 2) errors.name = 'Product name must be at least 2 characters.';

  const slugInput = body.slug !== undefined ? String(body.slug || '').trim() : (existing?.slug || '');
  const slug = slugInput
    ? slugify(slugInput)
    : await generateUniqueSlug(repos, name, existing?.id || null);

  if (slugInput) {
    const slugConflict = await repos.products.findRawBySlug(slug);
    if (slugConflict && (!isEdit || Number(slugConflict.id) !== Number(existing.id))) {
      errors.slug = `Slug "${slug}" is already used by another product.`;
    }
  }

  const skuInput = body.sku !== undefined ? cleanStr(body.sku, 40).toUpperCase() : (existing?.sku || '');
  const sku = skuInput || await generateUniqueSku(repos, name);
  const skuConflict = await repos.products.findRawBySku(sku);
  if (skuConflict && (!isEdit || Number(skuConflict.id) !== Number(existing.id))) {
    errors.sku = `SKU "${sku}" is already used by another product.`;
  }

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
      const existsCat = parsedCat ? await repos.categories.findById(parsedCat) : null;
      if (!existsCat) errors.category_id = 'Selected category does not exist.';
      else categoryId = Number(existsCat.id);
    }
  }

  const { primary: imageUrl, gallery } = parseGalleryAndPrimary(
    body.image_url !== undefined ? body.image_url : existing?.image_url,
    body.gallery !== undefined ? body.gallery : (existing?.gallery || []),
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
    : (existing?.variants || []);
  const finalVariants = variants.length ? variants : [{ label: `Single Pack (${sheetCount} Sheets)`, price_inr: priceInr }];

  const specs = body.specifications !== undefined
    ? (Array.isArray(body.specifications)
        ? body.specifications
            .filter((s) => s && String(s.label || '').trim() && String(s.value || '').trim())
            .map((s) => ({ label: cleanStr(String(s.label), 60), value: cleanStr(String(s.value), 180) }))
        : [])
    : (existing?.specifications || []);

  const isArchived = body.is_archived !== undefined ? Boolean(body.is_archived) : Boolean(existing?.is_archived);
  const isActive = isArchived ? false : (body.is_active !== undefined ? Boolean(body.is_active) : (existing ? Boolean(existing.is_active) : true));
  const isFeatured = body.is_featured !== undefined ? Boolean(body.is_featured) : Boolean(existing?.is_featured);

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
      specifications: specs,
      variants: finalVariants,
      image_url: imageUrl,
      cutout_url: cutoutUrl,
      gallery,
      accent_color: body.accent_color !== undefined ? (cleanStr(body.accent_color, 20) || '#168BD2') : (existing?.accent_color || '#168BD2'),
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

async function validateAndComputeCoupon(repos, codeRaw, subtotal) {
  const code = cleanStr(codeRaw, 40).toUpperCase();
  if (!code) return { valid: false, error: 'Please enter a coupon code.' };
  const c = await repos.coupons.findByCode(code);
  if (!c || !c.is_active) return { valid: false, error: 'Invalid or inactive coupon code.' };
  if (c.expires_at) {
    const exp = new Date(c.expires_at);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() < Date.now()) {
      return { valid: false, error: 'This coupon has expired.' };
    }
  }
  if (Number(c.usage_limit) > 0 && Number(c.used_count) >= Number(c.usage_limit)) {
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
      id: Number(c.id),
      code: c.code,
      description: c.description || '',
      type: c.type,
      value: Number(c.value),
      min_order_inr: Number(c.min_order_inr || 0),
      max_discount_inr: Number(c.max_discount_inr || 0),
    },
    discount_inr: discount,
  };
}

async function quoteCartServerSide(repos, itemsInput, couponCode = '') {
  if (!Array.isArray(itemsInput)) {
    return { items: [], subtotal_inr: 0, discount_inr: 0, shipping_inr: 0, total_inr: 0, errors: [] };
  }
  const flatShipping = Number(await repos.settings.get('shipping_flat_inr', 49));
  const freeAbove = Number(await repos.settings.get('free_shipping_above_inr', 299));

  const resolvedItems = [];
  const errors = [];
  let subtotal = 0;

  for (const raw of itemsInput.slice(0, 50)) {
    const productId = toPositiveInt(raw.product_id || raw.productId, 0);
    const qty = toPositiveInt(raw.quantity, 0, 50);
    if (!productId || qty <= 0) continue;

    const product = await repos.products.findById(productId);
    if (!product || !product.is_active || product.is_archived) {
      errors.push('A product in your cart is no longer available.');
      continue;
    }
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
    const res = await validateAndComputeCoupon(repos, couponCode, subtotal);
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

async function getPublicSettings(repos) {
  const all = await repos.settings.getAll();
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
    hero_heading: all.hero_heading || 'The Future of Clean Is Here.',
    hero_subheading: all.hero_subheading || 'Sculpted pocket paper soap crafted for everyday Indian carry.',
    intro_heading: all.intro_heading || 'Not just soap. A quiet ritual engineered for your pocket.',
    intro_text: all.intro_text || '',
    showcase_heading: all.showcase_heading || 'Different Shapes. One Fresh Idea.',
    showcase_text: all.showcase_text || '',
    story_heading: all.story_heading || 'Small Drop. Big Idea.',
    cta_heading: all.cta_heading || 'Ready to Carry Clean Differently?',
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

function sanitizeFaqItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .filter((f) => f && String(f.q || '').trim() && String(f.a || '').trim())
    .map((f) => ({ q: cleanStr(String(f.q), 220), a: cleanMultiline(String(f.a), 1000) }));
}

function sanitizeParagraphs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).map((p) => cleanMultiline(String(p || ''), 1200)).filter(Boolean);
}

function sanitizeSocialLinks(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const key of ['instagram', 'facebook', 'youtube', 'whatsapp']) {
    const val = String(raw[key] || '').trim();
    if (!val) continue;
    if (isValidUrlOrPath(val)) out[key] = val.slice(0, 300);
  }
  return out;
}

async function handleApi(repos, req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method || 'GET';
  const ip = getClientIp(req);
  const currentUser = await getSessionUser(repos, req);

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
    const ok = await repos.adapter.ping();
    return sendJson(res, 200, {
      status: 'ok',
      db: ok,
      persistence: getPersistenceMeta(),
      timestamp: new Date().toISOString(),
    });
  }

  // --- Storefront Bootstrap ---
  if (method === 'GET' && pathname === '/api/storefront') {
    const [settings, categories, products, reviews, wishlistIds] = await Promise.all([
      getPublicSettings(repos),
      repos.categories.list(),
      repos.products.list({ sort: 'featured' }),
      repos.reviews.listApproved({ limit: 12 }),
      currentUser ? repos.wishlist.listProductIds(currentUser.id) : Promise.resolve([]),
    ]);
    return sendJson(res, 200, {
      settings,
      categories,
      products,
      reviews,
      wishlist_ids: wishlistIds,
      user: currentUser
        ? {
            id: currentUser.id,
            name: currentUser.name,
            email: currentUser.email,
            phone: currentUser.phone,
            role: currentUser.role,
            must_change_password: Boolean(currentUser.must_change_password),
          }
        : null,
    });
  }

  // --- Products ---
  if (method === 'GET' && pathname === '/api/products') {
    const products = await repos.products.list({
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
    const product = await repos.products.findBySlug(slug, { includeInactive: false });
    if (!product) return sendError(res, 404, 'Product not found.');
    const [reviews, allActive] = await Promise.all([
      repos.reviews.listByProduct(product.id),
      repos.products.list({ sort: 'featured' }),
    ]);
    const related = allActive.filter((p) => p.id !== product.id).slice(0, 4);
    return sendJson(res, 200, { product, reviews, related });
  }

  // --- Submit genuine review ---
  const revMatch = pathname.match(/^\/api\/products\/([^/]+)\/reviews$/);
  if (method === 'POST' && revMatch) {
    if (!checkRateLimit(`review:${ip}`, 10, 60_000)) {
      return sendError(res, 429, 'Too many review submissions. Please wait a moment.');
    }
    const slug = decodeURIComponent(revMatch[1]);
    const product = await repos.products.findBySlug(slug, { includeInactive: false });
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

    let isVerified = false;
    const allOrders = await repos.adapter.find('orders', {});
    const matchOrder = allOrders.some((o) => {
      if (o.order_status === 'Cancelled') return false;
      const emailMatch = authorEmail && isValidEmail(authorEmail) && String(o.customer_email || '').toLowerCase() === authorEmail;
      const userMatch = currentUser && Number(o.user_id) === Number(currentUser.id);
      if (!emailMatch && !userMatch) return false;
      return Array.isArray(o.items) && o.items.some((it) => Number(it.product_id) === Number(product.id));
    });
    if (matchOrder) isVerified = true;

    const created = await repos.reviews.create({
      product_id: product.id,
      user_id: currentUser?.id || null,
      author_name: authorName,
      author_email: authorEmail,
      rating,
      title,
      comment,
      is_verified_purchase: isVerified,
      is_approved: true,
    });
    return sendJson(res, 201, {
      review: {
        id: created.id,
        author_name: created.author_name,
        rating: created.rating,
        title: created.title,
        comment: created.comment,
        is_verified_purchase: created.is_verified_purchase ? 1 : 0,
        created_at: created.created_at,
      },
    });
  }

  // --- All approved reviews ---
  if (method === 'GET' && pathname === '/api/reviews') {
    const reviews = await repos.reviews.listApproved({ limit: 30 });
    return sendJson(res, 200, { reviews });
  }

  // --- Cart Quote & Coupon Validation ---
  if (method === 'POST' && pathname === '/api/cart/quote') {
    if (!checkRateLimit(`quote:${ip}`, 60, 60_000)) {
      return sendError(res, 429, 'Too many quote requests. Please slow down.');
    }
    const body = await readJson(req);
    const quote = await quoteCartServerSide(repos, body.items || [], body.coupon_code || '');
    return sendJson(res, 200, quote);
  }

  if (method === 'POST' && pathname === '/api/coupons/validate') {
    if (!checkRateLimit(`coupon:${ip}`, 30, 60_000)) {
      return sendError(res, 429, 'Too many coupon attempts. Please wait a moment.');
    }
    const body = await readJson(req);
    const subtotal = toMoney(body.subtotal_inr, 0);
    const result = await validateAndComputeCoupon(repos, body.code || '', subtotal);
    if (!result.valid) return sendError(res, 400, result.error);
    return sendJson(res, 200, result);
  }

  // --- Persisted User Cart ---
  if (method === 'GET' && pathname === '/api/cart') {
    if (!requireAuth()) return;
    const items = await repos.cart.listByUser(currentUser.id);
    return sendJson(res, 200, { items });
  }

  if (method === 'PUT' && pathname === '/api/cart') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
    const normalized = rawItems
      .map((i) => ({
        product_id: toPositiveInt(i.product_id, 0),
        quantity: toPositiveInt(i.quantity, 0, 50),
        variant_label: cleanStr(i.variant_label || '', 80),
      }))
      .filter((i) => i.product_id > 0 && i.quantity > 0);
    await repos.withTransaction(() => repos.cart.replaceForUser(currentUser.id, normalized));
    return sendJson(res, 200, { ok: true });
  }

  // --- Persisted Wishlist ---
  if (method === 'GET' && pathname === '/api/wishlist') {
    if (!requireAuth()) return;
    const products = await repos.wishlist.listByUser(currentUser.id);
    return sendJson(res, 200, { products, product_ids: products.map((p) => p.id) });
  }

  if (method === 'POST' && pathname === '/api/wishlist') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const pid = toPositiveInt(body.product_id, 0);
    const prod = pid ? await repos.products.findRawById(pid) : null;
    if (!prod || !prod.is_active || prod.is_archived) {
      return sendError(res, 404, 'Product not found.');
    }
    await repos.wishlist.add(currentUser.id, pid);
    const ids = await repos.wishlist.listProductIds(currentUser.id);
    return sendJson(res, 201, { ok: true, product_ids: ids });
  }

  const wishMatch = pathname.match(/^\/api\/wishlist\/(\d+)$/);
  if (method === 'DELETE' && wishMatch) {
    if (!requireAuth()) return;
    await repos.wishlist.remove(currentUser.id, Number(wishMatch[1]));
    const ids = await repos.wishlist.listProductIds(currentUser.id);
    return sendJson(res, 200, { ok: true, product_ids: ids });
  }

  // --- Orders: Create (transactional atomic stock decrement) ---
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

    const codEnabled = Boolean(await repos.settings.get('cod_enabled', true));
    const onlineEnabled = Boolean(await repos.settings.get('online_payment_test_enabled', true));
    if (paymentMethod === 'COD' && !codEnabled) return sendError(res, 400, 'Cash on Delivery is currently disabled.');
    if (paymentMethod === 'ONLINE_TEST' && !onlineEnabled) return sendError(res, 400, 'Online payment is currently unavailable.');

    const couponCode = cleanStr(body.coupon_code || '', 40).toUpperCase();
    const quote = await quoteCartServerSide(repos, body.items || [], couponCode);
    if (!quote.items.length) return sendError(res, 400, 'Your cart is empty.');
    if (quote.errors.length) return sendError(res, 400, quote.errors[0]);
    if (couponCode && quote.coupon_error) return sendError(res, 400, quote.coupon_error);

    const { order, paymentIntent } = await repos.withTransaction(async () => {
      const pendingMovements = [];
      for (const item of quote.items) {
        const before = await repos.products.findRawById(item.product_id);
        const updated = await repos.products.atomicDecrementStock(item.product_id, item.quantity);
        if (!updated) {
          const avail = before ? Number(before.stock) : 0;
          throw Object.assign(new Error(`Insufficient stock for ${item.name}. Available: ${avail}`), { status: 409 });
        }
        pendingMovements.push({
          productId: item.product_id,
          delta: -item.quantity,
          previousStock: Number(before.stock),
          newStock: Number(updated.stock),
        });
      }

      if (quote.coupon) {
        const consumed = await repos.coupons.atomicConsume(quote.coupon.id);
        if (!consumed) {
          throw Object.assign(new Error('Coupon usage limit reached.'), { status: 409 });
        }
      }

      const orderNumber = generateOrderNumber();
      const paymentStatus = paymentMethod === 'ONLINE_TEST' ? 'AWAITING_VERIFICATION' : 'PENDING';
      const orderStatus = 'Pending';

      const createdOrder = await repos.orders.create({
        order_number: orderNumber,
        user_id: currentUser?.id || null,
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: customerPhone,
        address_line: addressLine,
        city,
        state,
        pincode,
        subtotal_inr: quote.subtotal_inr,
        discount_inr: quote.discount_inr,
        shipping_inr: quote.shipping_inr,
        total_inr: quote.total_inr,
        coupon_code: quote.coupon ? quote.coupon.code : '',
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        order_status: orderStatus,
        courier_name: '',
        tracking_number: '',
        shipped_at: '',
        delivered_at: '',
        tracking_note: paymentMethod === 'ONLINE_TEST' ? 'Awaiting verified payment confirmation.' : 'Order received — Cash on Delivery.',
        notes,
        items: quote.items.map((it) => ({
          product_id: it.product_id,
          product_name: it.name,
          variant_label: it.variant_label,
          unit_price_inr: it.unit_price_inr,
          quantity: it.quantity,
          line_total_inr: it.line_total_inr,
          image_url: it.image_url,
        })),
        history: [
          {
            status: orderStatus,
            note: paymentMethod === 'ONLINE_TEST'
              ? 'Order created; waiting for verified online payment confirmation.'
              : 'Order placed with Cash on Delivery.',
            changed_by: currentUser?.id || null,
            created_at: new Date().toISOString(),
          },
        ],
      });

      for (const mv of pendingMovements) {
        await repos.stockMovements.record({
          ...mv,
          reason: 'order_sale',
          note: `Deducted for order ${orderNumber}`,
          referenceOrder: orderNumber,
          changedBy: currentUser?.id || null,
        });
      }

      let intent = null;
      if (paymentMethod === 'ONLINE_TEST') {
        intent = createPaymentIntent({ orderNumber, amountInr: quote.total_inr });
        await repos.payments.create({
          order_id: createdOrder.id,
          provider: intent.provider,
          provider_order_id: intent.provider_order_id,
          amount_inr: quote.total_inr,
          currency: 'INR',
          status: 'CREATED',
        });
      }

      if (currentUser) {
        await repos.cart.clearForUser(currentUser.id);
      }

      const full = await repos.orders.findById(createdOrder.id);
      return { order: full, paymentIntent: intent };
    });

    return sendJson(res, 201, { order, payment_intent: paymentIntent });
  }

  // --- Payment Verification (Test Mode with rate limit & ownership check) ---
  if (method === 'POST' && pathname === '/api/payments/simulate-test') {
    if (config.paymentMode !== 'test') {
      return sendError(res, 403, 'Test payment simulation is disabled in live mode.');
    }
    if (!checkRateLimit(`pay-sim:${ip}`, 25, 60_000)) {
      return sendError(res, 429, 'Too many payment attempts. Please wait a moment.');
    }
    const body = await readJson(req);
    const providerOrderId = cleanStr(body.provider_order_id, 120);
    const outcome = body.outcome === 'failed' ? 'failed' : 'success';
    const payment = await repos.payments.findByProviderOrderId(providerOrderId);
    if (!payment) return sendError(res, 404, 'Payment intent not found.');
    const ord = await repos.orders.findRawById(payment.order_id);
    if (ord?.user_id && currentUser && currentUser.role !== 'admin' && Number(ord.user_id) !== Number(currentUser.id)) {
      return sendError(res, 403, 'Forbidden: order belongs to another account.');
    }
    const callbackPayload = simulateTestGatewayCallback(providerOrderId, outcome);
    return sendJson(res, 200, { callback_payload: callbackPayload });
  }

  if (method === 'POST' && pathname === '/api/payments/verify-test') {
    if (!checkRateLimit(`pay-ver:${ip}`, 30, 60_000)) {
      return sendError(res, 429, 'Too many payment verification attempts. Please wait a moment.');
    }
    const body = await readJson(req);
    const providerOrderId = cleanStr(body.provider_order_id, 120);
    const providerPaymentId = cleanStr(body.provider_payment_id, 120);
    const signature = cleanStr(body.signature, 200);
    const payment = await repos.payments.findByProviderOrderId(providerOrderId);
    if (!payment) return sendError(res, 404, 'Payment record not found.');

    const verified = verifyPaymentSignature(providerOrderId, providerPaymentId, signature);
    const order = await repos.withTransaction(async () => {
      const curOrder = await repos.orders.findRawById(payment.order_id);
      if (verified) {
        await repos.payments.update(payment.id, {
          provider_payment_id: providerPaymentId,
          status: 'VERIFIED',
          signature_verified: true,
          raw_event: { provider_order_id: providerOrderId, provider_payment_id: providerPaymentId, verified: true },
        });
        await repos.orders.update(
          payment.order_id,
          {
            payment_status: 'VERIFIED',
            order_status: curOrder?.order_status === 'Pending' ? 'Confirmed' : curOrder?.order_status,
            tracking_note: 'Payment verified via test gateway.',
          },
          { status: 'Confirmed', note: `Online test payment verified (${providerPaymentId}).` }
        );
      } else {
        await repos.payments.update(payment.id, {
          provider_payment_id: providerPaymentId,
          status: 'FAILED',
          signature_verified: false,
          raw_event: { provider_order_id: providerOrderId, verified: false },
        });
        await repos.orders.update(payment.order_id, {
          payment_status: 'FAILED',
          tracking_note: 'Payment verification failed. Order remains Pending until paid.',
        });
      }
      return repos.orders.findById(payment.order_id);
    });

    if (!verified) {
      return sendError(res, 400, 'Payment signature could not be verified. Order remains unpaid.', { order });
    }
    return sendJson(res, 200, { verified: true, order });
  }

  // --- Track Order ---
  const trackMatch = pathname.match(/^\/api\/orders\/track\/([^/]+)$/);
  if (method === 'GET' && trackMatch) {
    if (!checkRateLimit(`track:${ip}`, 40, 60_000)) {
      return sendError(res, 429, 'Too many tracking lookups. Please wait a moment.');
    }
    const orderNumber = decodeURIComponent(trackMatch[1]).trim().toUpperCase();
    const contact = cleanStr(searchParams.get('contact') || '', 120).toLowerCase();
    const orderRow = await repos.orders.findRawByNumber(orderNumber);
    if (!orderRow) return sendError(res, 404, 'Order not found. Please check your Order ID.');

    const isOwner = currentUser && (
      currentUser.role === 'admin' ||
      Number(currentUser.id) === Number(orderRow.user_id) ||
      currentUser.email.toLowerCase() === String(orderRow.customer_email || '').toLowerCase()
    );
    const contactDigits = normalizeIndianPhone(contact);
    const contactMatches = contact && (
      contact === String(orderRow.customer_email || '').toLowerCase() ||
      (contactDigits.length === 10 && contactDigits === orderRow.customer_phone)
    );
    if (!isOwner && !contactMatches) {
      return sendError(res, 403, 'Please enter the email or mobile number used for this order to view details.');
    }
    return sendJson(res, 200, { order: await repos.orders.findById(orderRow.id) });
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
    await repos.messages.create({ name, email, phone, subject, message });
    return sendJson(res, 201, { ok: true, message: 'Thank you for reaching out! Our team will respond shortly.' });
  }

  if (method === 'POST' && pathname === '/api/newsletter') {
    if (!checkRateLimit(`news:${ip}`, 10, 60_000)) return sendError(res, 429, 'Please wait before subscribing again.');
    const body = await readJson(req);
    const email = cleanStr(body.email, 120).toLowerCase();
    if (!isValidEmail(email)) return sendError(res, 400, 'Please enter a valid email address.');
    await repos.newsletter.subscribe(email);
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

    const existing = await repos.users.findByEmail(email);
    if (existing) return sendError(res, 409, 'An account with this email already exists.');

    const user = await repos.users.create({
      name,
      email,
      phone,
      password_hash: hashPassword(password),
      role: 'customer',
      must_change_password: false,
    });
    const token = await createSession(repos, user.id, req);
    return sendJson(
      res,
      201,
      { user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: 'customer' } },
      { 'Set-Cookie': buildSessionCookie(token, undefined, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    if (!checkRateLimit(`login:${ip}`, 15, 60_000)) return sendError(res, 429, 'Too many login attempts. Please wait a minute.');
    const body = await readJson(req);
    const email = cleanStr(body.email, 120).toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return sendError(res, 400, 'Please enter your email and password.');

    const user = await repos.users.findByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendError(res, 401, 'Invalid email or password.');
    }
    if (body.admin_only && user.role !== 'admin') {
      return sendError(res, 403, 'This account does not have admin privileges.');
    }
    const token = await createSession(repos, user.id, req);
    return sendJson(
      res,
      200,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
          role: user.role,
          must_change_password: Boolean(user.must_change_password),
        },
      },
      { 'Set-Cookie': buildSessionCookie(token, undefined, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    await destroySession(repos, req);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    if (!currentUser) return sendJson(res, 200, { user: null });
    const [addresses, wishlistIds] = await Promise.all([
      repos.addresses.listByUser(currentUser.id),
      repos.wishlist.listProductIds(currentUser.id),
    ]);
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
      wishlist_ids: wishlistIds,
    });
  }

  // --- Customer Account ---
  if (method === 'PUT' && pathname === '/api/account/profile') {
    if (!requireAuth()) return;
    const body = await readJson(req);
    const name = cleanStr(body.name || currentUser.name, 80);
    const phone = normalizeIndianPhone(body.phone ?? currentUser.phone);
    if (name.length < 2) return sendError(res, 400, 'Name must be at least 2 characters.');

    const patch = { name, phone };
    if (body.new_password) {
      const curRow = await repos.users.findById(currentUser.id);
      if (!verifyPassword(String(body.current_password || ''), curRow.password_hash)) {
        return sendError(res, 400, 'Current password is incorrect.');
      }
      if (String(body.new_password).length < 6) {
        return sendError(res, 400, 'New password must be at least 6 characters.');
      }
      patch.password_hash = hashPassword(body.new_password);
    }
    await repos.users.update(currentUser.id, patch);
    return sendJson(res, 200, { user: { id: currentUser.id, name, email: currentUser.email, phone, role: currentUser.role } });
  }

  if (method === 'GET' && pathname === '/api/account/orders') {
    if (!requireAuth()) return;
    const orders = await repos.orders.listByUser(currentUser.id, currentUser.email);
    return sendJson(res, 200, { orders });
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
    const address = await repos.addresses.create(currentUser.id, {
      full_name: fullName,
      phone,
      address_line: addressLine,
      city,
      state,
      pincode,
      is_default: Boolean(body.is_default),
    });
    return sendJson(res, 201, { address });
  }

  const addrMatch = pathname.match(/^\/api\/account\/addresses\/(\d+)$/);
  if (method === 'DELETE' && addrMatch) {
    if (!requireAuth()) return;
    await repos.addresses.remove(Number(addrMatch[1]), currentUser.id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== ADMIN API (STRICT RBAC + AUDIT LOGS) ====================
  if (pathname.startsWith('/api/admin/')) {
    if (method === 'POST' && pathname === '/api/admin/change-password') {
      if (!requireAdmin({ allowPasswordChange: true })) return;
      const body = await readJson(req);
      const currentPass = String(body.current_password || '');
      const newPass = String(body.new_password || '');
      if (newPass.length < 8) return sendError(res, 400, 'New password must be at least 8 characters long.');
      const curRow = await repos.users.findById(currentUser.id);
      if (!verifyPassword(currentPass, curRow.password_hash)) {
        return sendError(res, 400, 'Current temporary password is incorrect.');
      }
      if (verifyPassword(newPass, curRow.password_hash)) {
        return sendError(res, 400, 'Please choose a new password different from your temporary password.');
      }
      await repos.users.update(currentUser.id, { password_hash: hashPassword(newPass), must_change_password: false });
      await repos.auditLogs.log({
        action: 'admin.password_changed',
        entityType: 'user',
        entityId: currentUser.id,
        summary: `Admin ${currentUser.email} updated their password.`,
        actor: currentUser,
      });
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

    // Storage status (safe metadata — NEVER exposes tokens)
    if (method === 'GET' && pathname === '/api/admin/storage-status') {
      return sendJson(res, 200, {
        storage: getStorageStatus(),
        database: getPersistenceMeta(),
      });
    }

    // Audit history
    if (method === 'GET' && pathname === '/api/admin/audit-logs') {
      const entityType = cleanStr(searchParams.get('entity_type') || '', 40);
      const limit = Math.min(250, Math.max(10, toPositiveInt(searchParams.get('limit'), 100, 250)));
      const logs = await repos.auditLogs.list({ limit, entityType });
      return sendJson(res, 200, { logs });
    }

    // Dashboard metrics + 14-day sales chart
    if (method === 'GET' && pathname === '/api/admin/dashboard') {
      const [allOrders, allProducts, customerCount, unreadMessages, newsletterCount, packaging, returnsList, supplierCount, expenses, mediaAssets] = await Promise.all([
        repos.adapter.find('orders', {}, { sort: { id: -1 } }),
        repos.products.list({ includeInactive: true, sort: 'featured' }),
        repos.users.countCustomers(),
        repos.messages.countNew(),
        repos.newsletter.count(),
        repos.adapter.find('packaging_materials', {}),
        repos.adapter.find('returns', {}),
        repos.suppliers.countActive(),
        repos.expenses.list(),
        repos.media.list({ limit: 500 }),
      ]);

      const activeOrders = allOrders.filter((o) => !['Cancelled', 'Refunded'].includes(o.order_status));
      const totalSales = Math.round(activeOrders.reduce((s, o) => s + Number(o.total_inr || 0), 0) * 100) / 100;
      const totalRefunded = Math.round(allOrders.filter((o) => o.order_status === 'Refunded').reduce((s, o) => s + Number(o.total_inr || 0), 0) * 100) / 100;
      const totalExpenses = Math.round(expenses.reduce((s, e) => s + Number(e.amount_inr || 0), 0) * 100) / 100;
      const nonArchived = allProducts.filter((p) => !p.is_archived);
      const lowStockProducts = nonArchived
        .filter((p) => p.stock <= p.low_stock_threshold)
        .sort((a, b) => a.stock - b.stock)
        .map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          stock: p.stock,
          low_stock_threshold: p.low_stock_threshold,
          image_url: p.image_url,
        }));
      const lowPackagingCount = packaging.filter((m) => Number(m.stock_qty) <= Number(m.reorder_level)).length;
      const openReturnsCount = returnsList.filter((r) => ['Requested', 'Approved', 'Processing'].includes(r.status)).length;
      const pendingOrders = allOrders.filter((o) => o.order_status === 'Pending').length;

      const salesByDay = new Map();
      for (const o of activeOrders) {
        const day = String(o.created_at || '').slice(0, 10);
        const cur = salesByDay.get(day) || { orders: 0, revenue: 0 };
        cur.orders += 1;
        cur.revenue += Number(o.total_inr || 0);
        salesByDay.set(day, cur);
      }
      const chartSeries = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        const key = d.toISOString().slice(0, 10);
        const row = salesByDay.get(key);
        chartSeries.push({
          day: key,
          label: `${d.getDate()}/${d.getMonth() + 1}`,
          revenue: Math.round(Number(row?.revenue || 0) * 100) / 100,
          orders: Number(row?.orders || 0),
        });
      }

      const recentOrders = allOrders.slice(0, 8).map((o) => ({
        id: o.id,
        order_number: o.order_number,
        customer_name: o.customer_name,
        customer_email: o.customer_email,
        total_inr: Number(o.total_inr || 0),
        payment_method: o.payment_method,
        payment_status: o.payment_status,
        order_status: o.order_status,
        courier_name: o.courier_name || '',
        tracking_number: o.tracking_number || '',
        created_at: o.created_at,
      }));

      return sendJson(res, 200, {
        stats: {
          totalSales,
          totalOrders: allOrders.length,
          totalProducts: nonArchived.length,
          totalCustomers: customerCount,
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
          mediaCount: mediaAssets.length,
        },
        lowStockProducts,
        recentOrders,
        chartSeries,
        persistence: getPersistenceMeta(),
      });
    }

    // Categories
    if (method === 'GET' && pathname === '/api/admin/categories') {
      return sendJson(res, 200, { categories: await repos.categories.listWithCounts() });
    }
    if (method === 'POST' && pathname === '/api/admin/categories') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 80);
      if (!name) return sendError(res, 400, 'Category name is required.');
      const slug = slugify(body.slug || name);
      const desc = cleanStr(body.description || '', 240);
      const sortOrder = toPositiveInt(body.sort_order, 10, 999);
      try {
        const category = await repos.categories.create({ name, slug, description: desc, sort_order: sortOrder });
        await repos.auditLogs.log({
          action: 'category.created',
          entityType: 'category',
          entityId: category.id,
          summary: `Created category "${category.name}".`,
          actor: currentUser,
        });
        return sendJson(res, 201, { category });
      } catch (err) {
        if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'Category with that name or slug already exists.');
        throw err;
      }
    }
    const adminCatMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
    if (method === 'DELETE' && adminCatMatch) {
      const id = Number(adminCatMatch[1]);
      const cat = await repos.categories.findById(id);
      if (!cat) return sendError(res, 404, 'Category not found.');
      await repos.categories.remove(id);
      await repos.auditLogs.log({
        action: 'category.deleted',
        entityType: 'category',
        entityId: id,
        summary: `Deleted category "${cat.name}".`,
        actor: currentUser,
      });
      return sendJson(res, 200, { ok: true });
    }

    // ==================== VERCEL BLOB / MEDIA MANAGEMENT ====================
    if (method === 'GET' && pathname === '/api/admin/media') {
      const assets = await repos.media.list({ limit: 200 });
      const enriched = [];
      for (const a of assets) {
        const referenced = await repos.products.isMediaUrlReferenced(a.url);
        enriched.push({ ...a, in_use: referenced });
      }
      return sendJson(res, 200, {
        assets: enriched,
        storage: getStorageStatus(),
      });
    }

    if (method === 'POST' && pathname === '/api/admin/upload') {
      if (!checkRateLimit(`upload:${currentUser.id}`, 40, 60_000)) {
        return sendError(res, 429, 'Upload rate limit reached. Please wait a moment.');
      }
      const ct = String(req.headers['content-type'] || '');
      let fileBuf = null;
      let originalName = 'boond-image';
      let folder = cleanStr(searchParams.get('folder') || 'products', 30);

      if (ct.includes('multipart/form-data')) {
        const raw = await readBodyBuffer(req, 6 * 1024 * 1024);
        const parsed = parseMultipartFiles(raw, ct);
        if (parsed.files[0]) {
          fileBuf = parsed.files[0].buffer;
          originalName = parsed.files[0].filename || originalName;
        }
        if (parsed.fields.folder) folder = parsed.fields.folder;
      } else {
        const body = await readJson(req, 6 * 1024 * 1024);
        const dataUrl = String(body.dataUrl || '');
        originalName = cleanStr(body.filename || originalName, 120);
        if (body.folder) folder = cleanStr(body.folder, 30);
        const match = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (match) {
          fileBuf = Buffer.from(match[1], 'base64');
        }
      }
      const uploaded = await uploadImageAsset({ buffer: fileBuf, originalName, folder });
      const record = await repos.media.create({
        ...uploaded,
        uploaded_by: currentUser.id,
      });
      await repos.auditLogs.log({
        action: 'media.uploaded',
        entityType: 'media',
        entityId: record.id,
        summary: `Uploaded "${originalName}" (${uploaded.storage}).`,
        metadata: { url: uploaded.url, size_bytes: uploaded.size_bytes, mime: uploaded.mime },
        actor: currentUser,
      });
      return sendJson(res, 201, { ...uploaded, id: record.id });
    }

    if (method === 'POST' && pathname === '/api/admin/upload/batch') {
      if (!checkRateLimit(`upload-batch:${currentUser.id}`, 15, 60_000)) {
        return sendError(res, 429, 'Batch upload rate limit reached. Please wait a moment.');
      }
      const ct = String(req.headers['content-type'] || '');
      if (!ct.includes('multipart/form-data')) {
        return sendError(res, 400, 'Batch upload expects multipart/form-data.');
      }
      const raw = await readBodyBuffer(req, 18 * 1024 * 1024);
      const parsed = parseMultipartFiles(raw, ct);
      const folder = cleanStr(parsed.fields.folder || searchParams.get('folder') || 'products', 30);
      if (!parsed.files.length) return sendError(res, 400, 'No valid image files provided.');
      if (parsed.files.length > 8) return sendError(res, 400, 'Maximum 8 images per batch upload.');

      const results = [];
      for (const f of parsed.files) {
        const up = await uploadImageAsset({ buffer: f.buffer, originalName: f.filename, folder });
        const rec = await repos.media.create({ ...up, uploaded_by: currentUser.id });
        results.push({ ...up, id: rec.id });
      }
      await repos.auditLogs.log({
        action: 'media.batch_uploaded',
        entityType: 'media',
        summary: `Batch uploaded ${results.length} images.`,
        metadata: { urls: results.map((r) => r.url) },
        actor: currentUser,
      });
      return sendJson(res, 201, { assets: results });
    }

    if (method === 'POST' && pathname === '/api/admin/media/replace') {
      if (!checkRateLimit(`upload:${currentUser.id}`, 40, 60_000)) {
        return sendError(res, 429, 'Upload rate limit reached. Please wait a moment.');
      }
      const ct = String(req.headers['content-type'] || '');
      let fileBuf = null;
      let originalName = 'replacement';
      let oldUrl = '';
      let folder = 'products';

      if (ct.includes('multipart/form-data')) {
        const raw = await readBodyBuffer(req, 6 * 1024 * 1024);
        const parsed = parseMultipartFiles(raw, ct);
        if (parsed.files[0]) {
          fileBuf = parsed.files[0].buffer;
          originalName = parsed.files[0].filename || originalName;
        }
        oldUrl = parsed.fields.old_url || '';
        folder = parsed.fields.folder || folder;
      } else {
        const body = await readJson(req, 6 * 1024 * 1024);
        oldUrl = cleanStr(body.old_url || '', 600);
        folder = cleanStr(body.folder || folder, 30);
        originalName = cleanStr(body.filename || originalName, 120);
        const match = String(body.dataUrl || '').match(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (match) fileBuf = Buffer.from(match[1], 'base64');
      }

      const uploaded = await uploadImageAsset({ buffer: fileBuf, originalName, folder });
      const rec = await repos.media.create({
        ...uploaded,
        uploaded_by: currentUser.id,
        replaced_from_url: oldUrl,
      });
      await repos.auditLogs.log({
        action: 'media.replaced',
        entityType: 'media',
        entityId: rec.id,
        summary: `Uploaded replacement image for ${oldUrl || 'asset'}.`,
        metadata: { old_url: oldUrl, new_url: uploaded.url },
        actor: currentUser,
      });
      return sendJson(res, 201, { ...uploaded, id: rec.id, replaced_from_url: oldUrl });
    }

    if (method === 'DELETE' && pathname === '/api/admin/media') {
      const body = await readJson(req);
      const urlToDelete = cleanStr(body.url || searchParams.get('url') || '', 600);
      const force = Boolean(body.force || searchParams.get('force') === '1');
      if (!urlToDelete) return sendError(res, 400, 'Media URL is required.');
      if (!isManagedMediaUrl(urlToDelete)) {
        return sendError(res, 400, 'Only uploaded managed media assets can be deleted.');
      }
      const inUse = await repos.products.isMediaUrlReferenced(urlToDelete);
      if (inUse && !force) {
        return sendError(res, 409, 'This image is currently referenced by a product or storefront banner. Remove it from the product first before deleting.');
      }
      const delRes = await deleteManagedImage(urlToDelete);
      await repos.media.removeByUrl(urlToDelete);
      await repos.auditLogs.log({
        action: 'media.deleted',
        entityType: 'media',
        summary: `Deleted managed media asset.`,
        metadata: { url: urlToDelete, ...delRes },
        actor: currentUser,
      });
      return sendJson(res, 200, { ok: true, ...delRes });
    }

    // ==================== ADMIN PRODUCTS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/products') {
      return sendJson(res, 200, { products: await repos.products.list({ includeInactive: true, sort: 'featured' }) });
    }
    if (method === 'POST' && pathname === '/api/admin/products') {
      const body = await readJson(req);
      const { errors, data } = await validateAndNormalizeProduct(repos, body, null);
      if (Object.keys(errors).length > 0) {
        return sendError(res, 400, Object.values(errors)[0], { fields: errors });
      }
      let product;
      try {
        product = await repos.withTransaction(async () => {
          const created = await repos.products.create(data);
          await repos.stockMovements.record({
            productId: created.id,
            delta: data.stock,
            previousStock: 0,
            newStock: data.stock,
            reason: 'initial_stock',
            note: 'Opening stock when product was created',
            changedBy: currentUser.id,
          });
          return created;
        });
      } catch (err) {
        if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'A product with that slug or SKU already exists.');
        throw err;
      }
      await repos.auditLogs.log({
        action: 'product.created',
        entityType: 'product',
        entityId: product.id,
        summary: `Created product "${product.name}" (${product.sku}, ₹${product.price_inr}, stock ${product.stock}).`,
        actor: currentUser,
      });
      return sendJson(res, 201, { product });
    }

    const adminProdStockMovMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/stock-movements$/);
    if (method === 'GET' && adminProdStockMovMatch) {
      const id = Number(adminProdStockMovMatch[1]);
      const product = await repos.products.findById(id);
      if (!product) return sendError(res, 404, 'Product not found.');
      const movements = await repos.stockMovements.listByProduct(id, 100);
      return sendJson(res, 200, { product, movements });
    }

    const adminProdStockMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/stock$/);
    if (method === 'POST' && adminProdStockMatch) {
      const id = Number(adminProdStockMatch[1]);
      const existing = await repos.products.findRawById(id);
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
        : Number(existing.low_stock_threshold ?? 15);
      if (!Number.isFinite(nextLow) || nextLow < 0) {
        return sendError(res, 400, 'Low-stock threshold must be 0 or higher.');
      }

      const product = await repos.withTransaction(async () => {
        const upd = await repos.products.update(id, { stock: nextStock, low_stock_threshold: nextLow });
        if (nextStock !== prevStock || mode === 'out_of_stock') {
          await repos.stockMovements.record({
            productId: id,
            delta: nextStock - prevStock,
            previousStock: prevStock,
            newStock: nextStock,
            reason,
            note: note || (mode === 'out_of_stock' ? 'Marked out of stock by admin' : `Stock updated via ${mode}`),
            changedBy: currentUser.id,
          });
        }
        return upd;
      });
      await repos.auditLogs.log({
        action: 'product.stock_updated',
        entityType: 'product',
        entityId: id,
        summary: `Stock for "${existing.name}" updated: ${prevStock} → ${nextStock} (${mode}).`,
        actor: currentUser,
      });
      const movements = await repos.stockMovements.listByProduct(id, 50);
      return sendJson(res, 200, { product, movements });
    }

    const adminProdRestoreMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/restore$/);
    if (method === 'POST' && adminProdRestoreMatch) {
      const id = Number(adminProdRestoreMatch[1]);
      const existing = await repos.products.findRawById(id);
      if (!existing) return sendError(res, 404, 'Product not found.');
      const product = await repos.products.update(id, { is_archived: false, is_active: true });
      await repos.auditLogs.log({
        action: 'product.restored',
        entityType: 'product',
        entityId: id,
        summary: `Restored product "${existing.name}" to active catalog.`,
        actor: currentUser,
      });
      return sendJson(res, 200, { product });
    }

    const adminProdMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
    if (adminProdMatch) {
      const id = Number(adminProdMatch[1]);
      const existing = await repos.products.findRawById(id);
      if (!existing) return sendError(res, 404, 'Product not found.');

      if (method === 'GET') {
        const [product, movements] = await Promise.all([
          repos.products.findById(id),
          repos.stockMovements.listByProduct(id, 30),
        ]);
        return sendJson(res, 200, { product, stock_movements: movements });
      }

      if (method === 'PUT') {
        const body = await readJson(req);
        const { errors, data } = await validateAndNormalizeProduct(repos, body, existing);
        if (Object.keys(errors).length > 0) {
          return sendError(res, 400, Object.values(errors)[0], { fields: errors });
        }
        const prevStock = Number(existing.stock);
        const prevPrice = Number(existing.price_inr);
        let updated;
        try {
          updated = await repos.withTransaction(async () => {
            const p = await repos.products.update(id, data);
            if (data.stock !== prevStock) {
              await repos.stockMovements.record({
                productId: id,
                delta: data.stock - prevStock,
                previousStock: prevStock,
                newStock: data.stock,
                reason: data.stock > prevStock ? 'restock' : 'adjustment',
                note: cleanStr(body.stock_note || 'Stock updated from Edit Product', 240),
                changedBy: currentUser.id,
              });
            }
            return p;
          });
        } catch (err) {
          if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'Another product already uses that slug or SKU.');
          throw err;
        }
        const priceNote = prevPrice !== data.price_inr ? ` (price ₹${prevPrice} → ₹${data.price_inr})` : '';
        await repos.auditLogs.log({
          action: 'product.updated',
          entityType: 'product',
          entityId: id,
          summary: `Updated product "${updated.name}"${priceNote}.`,
          actor: currentUser,
        });
        return sendJson(res, 200, { product: updated });
      }

      if (method === 'DELETE') {
        const orderCount = await repos.products.countOrderReferences(id);
        const mode = String(searchParams.get('mode') || '').toLowerCase();
        if (mode === 'archive' || orderCount > 0) {
          const archivedProd = await repos.products.update(id, { is_archived: true, is_active: false, is_featured: false });
          await repos.auditLogs.log({
            action: 'product.archived',
            entityType: 'product',
            entityId: id,
            summary: `Archived product "${existing.name}" (${orderCount} order item refs preserved).`,
            actor: currentUser,
          });
          return sendJson(res, 200, {
            ok: true,
            archived: true,
            order_count: orderCount,
            message: orderCount > 0
              ? `Archived safely because ${orderCount} order item(s) reference this product. Order history remains intact.`
              : 'Product archived successfully.',
            product: archivedProd,
          });
        }
        await repos.products.hardDelete(id);
        await repos.auditLogs.log({
          action: 'product.deleted',
          entityType: 'product',
          entityId: id,
          summary: `Permanently deleted product "${existing.name}".`,
          actor: currentUser,
        });
        return sendJson(res, 200, { ok: true, deleted: true, archived: false, message: 'Product permanently deleted.' });
      }
    }

    // ==================== ADMIN ORDERS ====================
    if (method === 'GET' && pathname === '/api/admin/orders') {
      const orders = await repos.orders.list({
        status: ORDER_STATUSES.includes(cleanStr(searchParams.get('status') || '', 40)) ? cleanStr(searchParams.get('status') || '', 40) : '',
        search: cleanStr(searchParams.get('search') || '', 120),
      });
      return sendJson(res, 200, { orders });
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
    if (method === 'GET' && adminOrderMatch) {
      const order = await repos.orders.findById(Number(adminOrderMatch[1]));
      if (!order) return sendError(res, 404, 'Order not found.');
      return sendJson(res, 200, { order });
    }

    const adminOrderStatusMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
    if (method === 'PATCH' && adminOrderStatusMatch) {
      const orderId = Number(adminOrderStatusMatch[1]);
      const body = await readJson(req);
      const nextStatus = cleanStr(body.status, 30);
      const note = cleanStr(body.note || '', 260);
      if (!ORDER_STATUSES.includes(nextStatus)) return sendError(res, 400, 'Invalid order status.');

      const cur = await repos.orders.findRawById(orderId);
      if (!cur) return sendError(res, 404, 'Order not found.');

      const updated = await repos.withTransaction(async () => {
        let stockRestored = Boolean(cur.stock_restored);
        // Restore stock ONLY ONCE on transition to Cancelled from an active order
        if (nextStatus === 'Cancelled' && !stockRestored && cur.order_status !== 'Cancelled' && cur.order_status !== 'Refunded') {
          for (const it of cur.items || []) {
            if (it.product_id) {
              const pRow = await repos.products.findRawById(it.product_id);
              if (pRow) {
                const after = await repos.products.atomicIncrementStock(it.product_id, it.quantity);
                await repos.stockMovements.record({
                  productId: it.product_id,
                  delta: Number(it.quantity),
                  previousStock: Number(pRow.stock),
                  newStock: Number(after.stock),
                  reason: 'order_cancel_restore',
                  note: `Restored after cancelling order ${cur.order_number}`,
                  referenceOrder: cur.order_number,
                  changedBy: currentUser.id,
                });
              }
            }
          }
          stockRestored = true;
        }

        let paymentStatusUpdate = cur.payment_status;
        if (nextStatus === 'Refunded') {
          const pay = await repos.payments.findLatestByOrderId(orderId);
          if (pay && pay.status === 'VERIFIED') {
            await repos.payments.update(pay.id, { status: 'REFUNDED', refund_id: generateRefundId() });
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

        return repos.orders.update(
          orderId,
          {
            order_status: nextStatus,
            payment_status: paymentStatusUpdate,
            courier_name: courierName,
            tracking_number: trackingNumber,
            shipped_at: shippedAt,
            delivered_at: deliveredAt,
            tracking_note: note || cur.tracking_note,
            stock_restored: stockRestored,
          },
          { status: nextStatus, note: note || `Status updated to ${nextStatus}.`, changed_by: currentUser.id }
        );
      });

      await repos.auditLogs.log({
        action: 'order.status_updated',
        entityType: 'order',
        entityId: cur.order_number,
        summary: `Order ${cur.order_number}: ${cur.order_status} → ${nextStatus}.`,
        actor: currentUser,
      });

      return sendJson(res, 200, { order: updated });
    }

    // ==================== ADMIN CUSTOMERS ====================
    if (method === 'GET' && pathname === '/api/admin/customers') {
      const [users, allOrders, allUsers] = await Promise.all([
        repos.users.listCustomers(),
        repos.adapter.find('orders', {}),
        repos.users.listAll(),
      ]);
      const userEmails = new Set(allUsers.map((u) => String(u.email || '').toLowerCase()));
      const regList = users.map((u) => {
        const emailLower = String(u.email || '').toLowerCase();
        const mine = allOrders.filter((o) => Number(o.user_id) === Number(u.id) || String(o.customer_email || '').toLowerCase() === emailLower);
        const spent = mine.filter((o) => !['Cancelled', 'Refunded'].includes(o.order_status)).reduce((s, o) => s + Number(o.total_inr || 0), 0);
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone || '',
          created_at: u.created_at,
          order_count: mine.length,
          total_spent: Math.round(spent * 100) / 100,
        };
      });

      const guestMap = new Map();
      for (const o of allOrders) {
        const em = String(o.customer_email || '').toLowerCase();
        if (!em || userEmails.has(em)) continue;
        const cur = guestMap.get(em) || { id: null, name: o.customer_name, email: em, phone: o.customer_phone, created_at: o.created_at, order_count: 0, total_spent: 0 };
        cur.order_count += 1;
        if (!['Cancelled', 'Refunded'].includes(o.order_status)) cur.total_spent += Number(o.total_inr || 0);
        guestMap.set(em, cur);
      }

      return sendJson(res, 200, { customers: [...regList, ...guestMap.values()] });
    }

    if (method === 'GET' && pathname === '/api/admin/customer-orders') {
      const email = cleanStr(searchParams.get('email') || '', 120).toLowerCase();
      if (!email) return sendError(res, 400, 'Customer email required.');
      return sendJson(res, 200, { orders: await repos.orders.listByEmail(email) });
    }

    // ==================== ADMIN COUPONS ====================
    if (method === 'GET' && pathname === '/api/admin/coupons') {
      return sendJson(res, 200, { coupons: await repos.coupons.list() });
    }
    if (method === 'POST' && pathname === '/api/admin/coupons') {
      const body = await readJson(req);
      const code = cleanStr(body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const type = body.type === 'FIXED' ? 'FIXED' : 'PERCENT';
      const value = toMoney(body.value, 0);
      if (!code || value <= 0) return sendError(res, 400, 'Valid coupon code and discount value required.');
      if (type === 'PERCENT' && value > 90) return sendError(res, 400, 'Percentage discount cannot exceed 90%.');
      try {
        const coupon = await repos.coupons.create({
          code,
          description: cleanStr(body.description || '', 180),
          type,
          value,
          min_order_inr: toMoney(body.min_order_inr, 0),
          max_discount_inr: toMoney(body.max_discount_inr, 0),
          expires_at: cleanStr(body.expires_at || '', 40),
          usage_limit: toPositiveInt(body.usage_limit, 0, 1000000),
          is_active: body.is_active !== false,
        });
        await repos.auditLogs.log({
          action: 'coupon.created',
          entityType: 'coupon',
          entityId: coupon.id,
          summary: `Created coupon ${coupon.code} (${type} ${value}).`,
          actor: currentUser,
        });
        return sendJson(res, 201, { coupon });
      } catch (err) {
        if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'Coupon code already exists.');
        throw err;
      }
    }
    const adminCouponMatch = pathname.match(/^\/api\/admin\/coupons\/(\d+)$/);
    if (adminCouponMatch) {
      const id = Number(adminCouponMatch[1]);
      if (method === 'PUT') {
        const body = await readJson(req);
        const cur = await repos.coupons.findById(id);
        if (!cur) return sendError(res, 404, 'Coupon not found.');
        const coupon = await repos.coupons.update(id, {
          description: cleanStr(body.description ?? cur.description, 180),
          type: body.type === 'FIXED' || body.type === 'PERCENT' ? body.type : cur.type,
          value: body.value !== undefined ? toMoney(body.value, cur.value) : cur.value,
          min_order_inr: body.min_order_inr !== undefined ? toMoney(body.min_order_inr, 0) : cur.min_order_inr,
          max_discount_inr: body.max_discount_inr !== undefined ? toMoney(body.max_discount_inr, 0) : cur.max_discount_inr,
          expires_at: cleanStr(body.expires_at ?? cur.expires_at, 40),
          usage_limit: body.usage_limit !== undefined ? toPositiveInt(body.usage_limit, 0, 1000000) : cur.usage_limit,
          is_active: body.is_active !== undefined ? Boolean(body.is_active) : Boolean(cur.is_active),
        });
        await repos.auditLogs.log({
          action: 'coupon.updated',
          entityType: 'coupon',
          entityId: id,
          summary: `Updated coupon ${cur.code} (active: ${coupon.is_active}).`,
          actor: currentUser,
        });
        return sendJson(res, 200, { coupon });
      }
      if (method === 'DELETE') {
        const cur = await repos.coupons.findById(id);
        await repos.coupons.remove(id);
        if (cur) {
          await repos.auditLogs.log({
            action: 'coupon.deleted',
            entityType: 'coupon',
            entityId: id,
            summary: `Deleted coupon ${cur.code}.`,
            actor: currentUser,
          });
        }
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== ADMIN REVIEWS ====================
    if (method === 'GET' && pathname === '/api/admin/reviews') {
      return sendJson(res, 200, { reviews: await repos.reviews.listAllAdmin() });
    }
    const adminRevMatch = pathname.match(/^\/api\/admin\/reviews\/(\d+)$/);
    if (adminRevMatch) {
      const id = Number(adminRevMatch[1]);
      if (method === 'PATCH') {
        const body = await readJson(req);
        await repos.reviews.setApproved(id, Boolean(body.is_approved));
        await repos.auditLogs.log({
          action: 'review.moderated',
          entityType: 'review',
          entityId: id,
          summary: `Review #${id} ${body.is_approved ? 'approved' : 'hidden'}.`,
          actor: currentUser,
        });
        return sendJson(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        await repos.reviews.remove(id);
        await repos.auditLogs.log({
          action: 'review.deleted',
          entityType: 'review',
          entityId: id,
          summary: `Deleted review #${id}.`,
          actor: currentUser,
        });
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== ADMIN SETTINGS & CMS ====================
    if (method === 'GET' && pathname === '/api/admin/settings') {
      return sendJson(res, 200, { settings: await getPublicSettings(repos) });
    }
    if (method === 'PUT' && pathname === '/api/admin/settings') {
      const body = await readJson(req);
      const changed = [];
      const stringLimits = {
        store_name: 80,
        tagline_hi: 120,
        tagline_secondary: 120,
        promo_bar_text: 240,
        hero_heading: 160,
        hero_subheading: 320,
        intro_heading: 200,
        intro_text: 1200,
        showcase_heading: 160,
        showcase_text: 600,
        story_heading: 160,
        cta_heading: 160,
        contact_email: 120,
        contact_phone: 40,
        whatsapp_number: 24,
        business_address: 240,
        analytics_measurement_id: 40,
      };
      for (const [k, maxLen] of Object.entries(stringLimits)) {
        if (body[k] !== undefined) {
          if (k === 'contact_email' && body[k] && !isValidEmail(body[k])) {
            return sendError(res, 400, 'Contact email must be a valid email address.');
          }
          if (k === 'analytics_measurement_id' && body[k] && !/^G-[A-Z0-9-]+$/i.test(String(body[k]).trim())) {
            return sendError(res, 400, 'GA4 Measurement ID must look like G-XXXXXXXXXX.');
          }
          await repos.settings.set(k, cleanMultiline(String(body[k] ?? ''), maxLen));
          changed.push(k);
        }
      }
      for (const k of ['shipping_flat_inr', 'free_shipping_above_inr']) {
        if (body[k] !== undefined) {
          await repos.settings.set(k, toMoney(body[k], 0));
          changed.push(k);
        }
      }
      for (const k of ['cod_enabled', 'online_payment_test_enabled']) {
        if (body[k] !== undefined) {
          await repos.settings.set(k, Boolean(body[k]));
          changed.push(k);
        }
      }
      for (const k of ['logo_url', 'banner_url']) {
        if (body[k] !== undefined && isValidUrlOrPath(String(body[k]).trim())) {
          await repos.settings.set(k, String(body[k]).trim());
          changed.push(k);
        }
      }
      if (body.story_paragraphs !== undefined) {
        await repos.settings.set('story_paragraphs', sanitizeParagraphs(body.story_paragraphs));
        changed.push('story_paragraphs');
      }
      if (body.faq_items !== undefined) {
        await repos.settings.set('faq_items', sanitizeFaqItems(body.faq_items));
        changed.push('faq_items');
      }
      if (body.social_links !== undefined) {
        await repos.settings.set('social_links', sanitizeSocialLinks(body.social_links));
        changed.push('social_links');
      }
      if (body.featured_product_slugs !== undefined && Array.isArray(body.featured_product_slugs)) {
        await repos.settings.set('featured_product_slugs', body.featured_product_slugs.slice(0, 20).map((s) => slugify(s)));
        changed.push('featured_product_slugs');
      }
      if (changed.length) {
        await repos.auditLogs.log({
          action: 'settings.updated',
          entityType: 'settings',
          summary: `Updated store settings (${changed.join(', ')}).`,
          actor: currentUser,
        });
      }
      return sendJson(res, 200, { settings: await getPublicSettings(repos) });
    }

    // ==================== MESSAGES & NEWSLETTER ====================
    if (method === 'GET' && pathname === '/api/admin/messages') {
      return sendJson(res, 200, { messages: await repos.messages.list() });
    }
    const adminMsgMatch = pathname.match(/^\/api\/admin\/messages\/(\d+)$/);
    if (method === 'PATCH' && adminMsgMatch) {
      const body = await readJson(req);
      const status = ['New', 'Read', 'Resolved'].includes(body.status) ? body.status : 'Read';
      await repos.messages.setStatus(Number(adminMsgMatch[1]), status);
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/admin/newsletter') {
      return sendJson(res, 200, { subscribers: await repos.newsletter.list() });
    }

    // ==================== SUPPLIERS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/suppliers') {
      return sendJson(res, 200, { suppliers: await repos.suppliers.listWithCounts() });
    }
    if (method === 'POST' && pathname === '/api/admin/suppliers') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 120);
      if (!name) return sendError(res, 400, 'Supplier name is required.');
      const supplier = await repos.suppliers.create({
        name,
        contact_person: cleanStr(body.contact_person || '', 100),
        email: cleanStr(body.email || '', 120),
        phone: cleanStr(body.phone || '', 30),
        city: cleanStr(body.city || '', 80),
        category: cleanStr(body.category || 'Packaging', 60),
        lead_time_days: toPositiveInt(body.lead_time_days, 7, 365),
        status: ['Active', 'Paused', 'Archived'].includes(body.status) ? body.status : 'Active',
        notes: cleanMultiline(body.notes || '', 600),
      });
      await repos.auditLogs.log({ action: 'supplier.created', entityType: 'supplier', entityId: supplier.id, summary: `Added supplier "${name}".`, actor: currentUser });
      return sendJson(res, 201, { supplier });
    }
    const supMatch = pathname.match(/^\/api\/admin\/suppliers\/(\d+)$/);
    if (supMatch) {
      const id = Number(supMatch[1]);
      const cur = await repos.suppliers.findById(id);
      if (!cur) return sendError(res, 404, 'Supplier not found.');
      if (method === 'PUT') {
        const body = await readJson(req);
        const supplier = await repos.suppliers.update(id, {
          name: cleanStr(body.name ?? cur.name, 120),
          contact_person: cleanStr(body.contact_person ?? cur.contact_person, 100),
          email: cleanStr(body.email ?? cur.email, 120),
          phone: cleanStr(body.phone ?? cur.phone, 30),
          city: cleanStr(body.city ?? cur.city, 80),
          category: cleanStr(body.category ?? cur.category, 60),
          lead_time_days: body.lead_time_days !== undefined ? toPositiveInt(body.lead_time_days, cur.lead_time_days, 365) : cur.lead_time_days,
          status: ['Active', 'Paused', 'Archived'].includes(body.status) ? body.status : cur.status,
          notes: cleanMultiline(body.notes ?? cur.notes, 600),
        });
        return sendJson(res, 200, { supplier });
      }
      if (method === 'DELETE') {
        await repos.suppliers.remove(id);
        await repos.auditLogs.log({ action: 'supplier.deleted', entityType: 'supplier', entityId: id, summary: `Deleted supplier "${cur.name}".`, actor: currentUser });
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== PACKAGING MATERIALS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/packaging') {
      return sendJson(res, 200, { materials: await repos.packaging.listWithSuppliers() });
    }
    if (method === 'POST' && pathname === '/api/admin/packaging') {
      const body = await readJson(req);
      const name = cleanStr(body.name, 120);
      const sku = cleanStr(body.sku || `PKG-${crypto.randomBytes(2).toString('hex').toUpperCase()}`, 40).toUpperCase();
      if (!name) return sendError(res, 400, 'Material name is required.');
      try {
        const material = await repos.packaging.create({
          name,
          sku,
          category: cleanStr(body.category || 'Sleeve', 60),
          unit: cleanStr(body.unit || 'pcs', 24),
          stock_qty: toPositiveInt(body.stock_qty, 0, 10000000),
          reorder_level: toPositiveInt(body.reorder_level, 100, 1000000),
          unit_cost_inr: toMoney(body.unit_cost_inr, 0),
          supplier_id: body.supplier_id ? toPositiveInt(body.supplier_id, null) : null,
          notes: cleanMultiline(body.notes || '', 500),
        });
        return sendJson(res, 201, { material });
      } catch (err) {
        if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'Packaging SKU already exists.');
        throw err;
      }
    }
    const pkgMatch = pathname.match(/^\/api\/admin\/packaging\/(\d+)$/);
    if (pkgMatch) {
      const id = Number(pkgMatch[1]);
      const cur = await repos.packaging.findById(id);
      if (!cur) return sendError(res, 404, 'Packaging material not found.');
      if (method === 'PUT') {
        const body = await readJson(req);
        try {
          const material = await repos.packaging.update(id, {
            name: cleanStr(body.name ?? cur.name, 120),
            sku: cleanStr(body.sku ?? cur.sku, 40).toUpperCase(),
            category: cleanStr(body.category ?? cur.category, 60),
            unit: cleanStr(body.unit ?? cur.unit, 24),
            stock_qty: body.stock_qty !== undefined ? toPositiveInt(body.stock_qty, cur.stock_qty, 10000000) : cur.stock_qty,
            reorder_level: body.reorder_level !== undefined ? toPositiveInt(body.reorder_level, cur.reorder_level, 1000000) : cur.reorder_level,
            unit_cost_inr: body.unit_cost_inr !== undefined ? toMoney(body.unit_cost_inr, cur.unit_cost_inr) : cur.unit_cost_inr,
            supplier_id: body.supplier_id !== undefined ? (body.supplier_id ? toPositiveInt(body.supplier_id, null) : null) : cur.supplier_id,
            notes: cleanMultiline(body.notes ?? cur.notes, 500),
          });
          return sendJson(res, 200, { material });
        } catch (err) {
          if (err.code === 'DUPLICATE_KEY') return sendError(res, 409, 'Another material already uses that SKU.');
          throw err;
        }
      }
      if (method === 'DELETE') {
        await repos.packaging.remove(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== EXPENSES CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/expenses') {
      const expenses = await repos.expenses.list();
      const total = Math.round(expenses.reduce((s, e) => s + Number(e.amount_inr || 0), 0) * 100) / 100;
      return sendJson(res, 200, { expenses, total_inr: total });
    }
    if (method === 'POST' && pathname === '/api/admin/expenses') {
      const body = await readJson(req);
      const title = cleanStr(body.title, 140);
      const amount = toMoney(body.amount_inr, -1);
      if (!title || amount < 0) return sendError(res, 400, 'Expense title and valid amount are required.');
      const expense = await repos.expenses.create({
        title,
        category: cleanStr(body.category || 'Operations', 60),
        amount_inr: amount,
        incurred_on: cleanStr(body.incurred_on || new Date().toISOString().slice(0, 10), 20),
        vendor: cleanStr(body.vendor || '', 100),
        payment_mode: cleanStr(body.payment_mode || 'UPI', 40),
        notes: cleanMultiline(body.notes || '', 500),
      });
      await repos.auditLogs.log({ action: 'expense.created', entityType: 'expense', entityId: expense.id, summary: `Logged expense "${title}" (₹${amount}).`, actor: currentUser });
      return sendJson(res, 201, { expense });
    }
    const expMatch = pathname.match(/^\/api\/admin\/expenses\/(\d+)$/);
    if (expMatch) {
      const id = Number(expMatch[1]);
      if (method === 'PUT') {
        const cur = await repos.expenses.findById(id);
        if (!cur) return sendError(res, 404, 'Expense not found.');
        const body = await readJson(req);
        const expense = await repos.expenses.update(id, {
          title: cleanStr(body.title ?? cur.title, 140),
          category: cleanStr(body.category ?? cur.category, 60),
          amount_inr: body.amount_inr !== undefined ? toMoney(body.amount_inr, cur.amount_inr) : cur.amount_inr,
          incurred_on: cleanStr(body.incurred_on ?? cur.incurred_on, 20),
          vendor: cleanStr(body.vendor ?? cur.vendor, 100),
          payment_mode: cleanStr(body.payment_mode ?? cur.payment_mode, 40),
          notes: cleanMultiline(body.notes ?? cur.notes, 500),
        });
        return sendJson(res, 200, { expense });
      }
      if (method === 'DELETE') {
        await repos.expenses.remove(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== RETURNS & REFUNDS CRUD ====================
    if (method === 'GET' && pathname === '/api/admin/returns') {
      return sendJson(res, 200, { returns: await repos.returns.listWithOrders() });
    }
    if (method === 'POST' && pathname === '/api/admin/returns') {
      const body = await readJson(req);
      const orderNum = cleanStr(body.order_number || '', 40).toUpperCase();
      const orderIdInput = toPositiveInt(body.order_id, 0);
      const order = orderIdInput ? await repos.orders.findRawById(orderIdInput) : await repos.orders.findRawByNumber(orderNum);
      if (!order) return sendError(res, 404, 'Matching order not found.');
      const reason = cleanMultiline(body.reason || '', 500);
      if (!reason) return sendError(res, 400, 'Return reason is required.');
      const resolution = ['Refund', 'Replacement', 'Store Credit'].includes(body.resolution) ? body.resolution : 'Refund';
      const refundAmt = body.refund_amount_inr !== undefined
        ? Math.min(Number(order.total_inr), toMoney(body.refund_amount_inr, 0))
        : Number(order.total_inr);
      const ret = await repos.returns.create({
        order_id: order.id,
        order_number: order.order_number,
        reason,
        resolution,
        refund_amount_inr: refundAmt,
        admin_note: cleanMultiline(body.admin_note || '', 400),
      });
      await repos.auditLogs.log({ action: 'return.created', entityType: 'return', entityId: ret.id, summary: `Logged return for ${order.order_number} (${resolution}).`, actor: currentUser });
      return sendJson(res, 201, { return_request: ret });
    }
    const retMatch = pathname.match(/^\/api\/admin\/returns\/(\d+)$/);
    if (retMatch) {
      const id = Number(retMatch[1]);
      const cur = await repos.returns.findById(id);
      if (!cur) return sendError(res, 404, 'Return request not found.');
      if (method === 'PATCH') {
        const body = await readJson(req);
        const nextStatus = ['Requested', 'Approved', 'Processing', 'Completed', 'Rejected'].includes(body.status) ? body.status : cur.status;
        const adminNote = cleanMultiline(body.admin_note ?? cur.admin_note, 400);
        const refundAmt = body.refund_amount_inr !== undefined ? toMoney(body.refund_amount_inr, cur.refund_amount_inr) : cur.refund_amount_inr;

        const ret = await repos.withTransaction(async () => {
          const upd = await repos.returns.update(id, { status: nextStatus, admin_note: adminNote, refund_amount_inr: refundAmt });
          if (nextStatus === 'Completed' && cur.resolution === 'Refund' && body.sync_order_refund !== false) {
            const ord = await repos.orders.findRawById(cur.order_id);
            if (ord && ord.order_status !== 'Refunded') {
              const pay = await repos.payments.findLatestByOrderId(ord.id);
              let payStatus = ord.payment_status;
              if (pay && pay.status === 'VERIFIED') {
                await repos.payments.update(pay.id, { status: 'REFUNDED', refund_id: generateRefundId() });
                payStatus = 'REFUNDED';
              }
              await repos.orders.update(
                ord.id,
                { order_status: 'Refunded', payment_status: payStatus },
                { status: 'Refunded', note: `Return #${id} completed: ₹${refundAmt}`, changed_by: currentUser.id }
              );
            }
          }
          return upd;
        });
        return sendJson(res, 200, { return_request: ret });
      }
      if (method === 'DELETE') {
        await repos.returns.remove(id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ==================== BUSINESS REPORTS & ANALYTICS ====================
    if (method === 'GET' && pathname === '/api/admin/reports') {
      const [allOrders, allProducts, expenses, packaging] = await Promise.all([
        repos.adapter.find('orders', {}),
        repos.adapter.find('products', {}),
        repos.expenses.list(),
        repos.adapter.find('packaging_materials', {}),
      ]);

      const activeOrders = allOrders.filter((o) => !['Cancelled', 'Refunded'].includes(o.order_status));
      const grossSales = activeOrders.reduce((s, o) => s + Number(o.subtotal_inr || 0), 0);
      const totalDiscounts = activeOrders.reduce((s, o) => s + Number(o.discount_inr || 0), 0);
      const shippingCollected = activeOrders.reduce((s, o) => s + Number(o.shipping_inr || 0), 0);
      const netSales = activeOrders.reduce((s, o) => s + Number(o.total_inr || 0), 0);
      const refundedAmt = allOrders.filter((o) => o.order_status === 'Refunded').reduce((s, o) => s + Number(o.total_inr || 0), 0);
      const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount_inr || 0), 0);
      const packagingValue = packaging.reduce((s, m) => s + Number(m.stock_qty || 0) * Number(m.unit_cost_inr || 0), 0);
      const inventoryRetailValue = allProducts.filter((p) => p.is_active && !p.is_archived).reduce((s, p) => s + Number(p.stock || 0) * Number(p.price_inr || 0), 0);
      const avgOrderValue = activeOrders.length > 0 ? netSales / activeOrders.length : 0;

      const statusMap = new Map();
      for (const o of allOrders) {
        const c = statusMap.get(o.order_status) || { status: o.order_status, count: 0, amount: 0 };
        c.count += 1;
        c.amount += Number(o.total_inr || 0);
        statusMap.set(o.order_status, c);
      }

      const prodMap = new Map();
      for (const o of activeOrders) {
        for (const it of o.items || []) {
          const c = prodMap.get(it.product_name) || { product_name: it.product_name, units_sold: 0, revenue: 0 };
          c.units_sold += Number(it.quantity || 0);
          c.revenue += Number(it.line_total_inr || 0);
          prodMap.set(it.product_name, c);
        }
      }

      const expMap = new Map();
      for (const ex of expenses) {
        const c = expMap.get(ex.category) || { category: ex.category, count: 0, total: 0 };
        c.count += 1;
        c.total += Number(ex.amount_inr || 0);
        expMap.set(ex.category, c);
      }

      const custMap = new Map();
      for (const o of activeOrders) {
        const em = String(o.customer_email || '').toLowerCase();
        const c = custMap.get(em) || { name: o.customer_name, email: em, orders: 0, spent: 0 };
        c.orders += 1;
        c.spent += Number(o.total_inr || 0);
        custMap.set(em, c);
      }

      const r2 = (n) => Math.round(n * 100) / 100;
      return sendJson(res, 200, {
        summary: {
          active_orders: activeOrders.length,
          gross_sales: r2(grossSales),
          total_discounts: r2(totalDiscounts),
          shipping_collected: r2(shippingCollected),
          net_sales: r2(netSales),
          refunded_amount: r2(refundedAmt),
          total_expenses: r2(totalExpenses),
          net_profit_estimate: r2(netSales - totalExpenses),
          avg_order_value: r2(avgOrderValue),
          packaging_stock_value: r2(packagingValue),
          inventory_retail_value: r2(inventoryRetailValue),
        },
        byStatus: [...statusMap.values()].sort((a, b) => b.count - a.count),
        byProduct: [...prodMap.values()].sort((a, b) => b.revenue - a.revenue),
        expensesByCategory: [...expMap.values()].sort((a, b) => b.total - a.total),
        topCustomers: [...custMap.values()].sort((a, b) => b.spent - a.spent).slice(0, 8),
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
        const rows = await repos.adapter.find('orders', {}, { sort: { id: -1 } });
        csv = toCsv(['order_number', 'customer_name', 'customer_email', 'customer_phone', 'city', 'state', 'pincode', 'subtotal_inr', 'discount_inr', 'shipping_inr', 'total_inr', 'coupon_code', 'payment_method', 'payment_status', 'order_status', 'courier_name', 'tracking_number', 'created_at'], rows);
      } else if (type === 'products') {
        const rows = await repos.adapter.find('products', {}, { sort: { id: 1 } });
        csv = toCsv(['sku', 'name', 'shape_style', 'price_inr', 'compare_at_price_inr', 'stock', 'low_stock_threshold', 'sheet_count', 'is_active'], rows);
      } else if (type === 'packaging') {
        const rows = await repos.packaging.listWithSuppliers();
        csv = toCsv(['sku', 'name', 'category', 'unit', 'stock_qty', 'reorder_level', 'unit_cost_inr', 'supplier_name'], rows);
      } else if (type === 'expenses') {
        const rows = await repos.expenses.list();
        csv = toCsv(['incurred_on', 'title', 'category', 'amount_inr', 'vendor', 'payment_mode', 'notes'], rows);
      } else if (type === 'suppliers') {
        const rows = await repos.suppliers.listWithCounts();
        csv = toCsv(['name', 'contact_person', 'email', 'phone', 'city', 'category', 'lead_time_days', 'status'], rows);
      } else if (type === 'returns') {
        const rows = await repos.returns.listWithOrders();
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

    // Static assets (fast path without DB init)
    if (pathname.startsWith('/uploads/')) {
      const file = path.basename(pathname.slice('/uploads/'.length));
      if (serveFileSafe(res, config.uploadsDir, file, 'public, max-age=604800')) return;
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (pathname !== '/' && pathname !== '/sitemap.xml' && pathname !== '/robots.txt' && path.extname(pathname)) {
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=604800' : 'no-cache';
      if (serveFileSafe(res, config.publicDir, pathname.slice(1), cache)) return;
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const repos = await getRepos();

    // SEO Routes
    if (req.method === 'GET' && pathname === '/sitemap.xml') {
      setSecurityHeaders(res);
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
      res.end(await buildSitemapXml(repos));
      return;
    }
    if (req.method === 'GET' && pathname === '/robots.txt') {
      setSecurityHeaders(res);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(buildRobotsTxt());
      return;
    }

    // API Routes
    if (pathname.startsWith('/api/')) {
      await handleApi(repos, req, res, url);
      return;
    }

    // SPA fallback with dynamic SSR SEO meta + JSON-LD
    const seo = await buildSeoPayload(repos, pathname);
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
  getRepos()
    .then(() => {
      server.listen(config.port, config.host, () => {
        const meta = getPersistenceMeta();
        console.log(`BOOND E-Commerce running at http://localhost:${config.port} [db=${meta.engine}, media=${meta.media_storage}]`);
      });
    })
    .catch((err) => {
      console.error('[BOOND Startup Error]', err);
      process.exit(1);
    });
}
