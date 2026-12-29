/**
 * BOOND Document Database Repository Layer
 * ----------------------------------------
 * All structured persistence lives behind these async repositories.
 * Route handlers and SSR helpers NEVER issue raw SQL or touch disk directly.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { getDbAdapter, initDatabase } from '../db/client.mjs';
import { hashPassword } from '../auth.mjs';

export const nowIso = () => new Date().toISOString();

function computeAvailability(stock, lowThreshold) {
  const s = Number(stock ?? 0);
  const low = Number(lowThreshold ?? 15);
  if (s <= 0) return 'out_of_stock';
  if (s <= low) return 'low_stock';
  return 'in_stock';
}

export async function createRepositories(adapterOverride = null) {
  const adapter = adapterOverride || await initDatabase();

  async function enrichProduct(p, { categoriesMap = null, includeCounts = true } = {}) {
    if (!p) return null;
    const cat = categoriesMap
      ? categoriesMap.get(p.category_id)
      : (p.category_id ? await adapter.findOne('categories', { id: p.category_id }) : null);

    let ratingAvg = 0;
    let reviewCount = 0;
    let orderCount = 0;

    if (includeCounts) {
      const revs = await adapter.find('reviews', { product_id: p.id, is_approved: true });
      reviewCount = revs.length;
      if (reviewCount > 0) {
        const sum = revs.reduce((s, r) => s + Number(r.rating || 0), 0);
        ratingAvg = Number((sum / reviewCount).toFixed(1));
      }
      const allOrders = await adapter.find('orders', {});
      for (const ord of allOrders) {
        if (Array.isArray(ord.items)) {
          orderCount += ord.items.filter((it) => Number(it.product_id) === Number(p.id)).length;
        }
      }
    }

    const price = Number(p.price_inr ?? 0);
    const compareAt = Number(p.compare_at_price_inr ?? 0);
    const isOnSale = compareAt > price && compareAt > 0;
    const computedDiscount = isOnSale ? Math.round(((compareAt - price) / compareAt) * 1000) / 10 : 0;
    const storedDiscount = Number(p.discount_percent ?? 0);
    const rawGallery = Array.isArray(p.gallery) ? p.gallery.filter(Boolean) : [];
    const gallery = p.image_url
      ? [p.image_url, ...rawGallery.filter((u) => u !== p.image_url)]
      : rawGallery;
    const stock = Number(p.stock ?? 0);
    const lowStockThreshold = p.low_stock_threshold !== null && p.low_stock_threshold !== undefined
      ? Number(p.low_stock_threshold)
      : 15;

    return {
      id: Number(p.id),
      name: p.name,
      slug: p.slug,
      category_id: p.category_id ? Number(p.category_id) : null,
      category_name: cat?.name || '',
      category_slug: cat?.slug || '',
      sku: p.sku,
      shape_style: p.shape_style || '',
      tagline: p.tagline || '',
      short_description: p.short_description || '',
      description: p.description || '',
      price_inr: price,
      sale_price_inr: isOnSale ? price : null,
      compare_at_price_inr: compareAt,
      is_on_sale: isOnSale,
      discount_percent: storedDiscount > 0 ? storedDiscount : computedDiscount,
      stock,
      low_stock_threshold: lowStockThreshold,
      availability: computeAvailability(stock, lowStockThreshold),
      sheet_count: p.sheet_count !== null && p.sheet_count !== undefined ? Number(p.sheet_count) : 50,
      weight_grams: p.weight_grams !== null && p.weight_grams !== undefined ? Number(p.weight_grams) : 22,
      dimensions: p.dimensions || '',
      packaging_info: p.packaging_info || '',
      usage_notes: p.usage_notes || '',
      specifications: Array.isArray(p.specifications) ? p.specifications : [],
      variants: Array.isArray(p.variants) ? p.variants : [],
      image_url: p.image_url || gallery[0] || '/assets/brand/product-collection.webp',
      cutout_url: p.cutout_url || '',
      gallery,
      accent_color: p.accent_color || '#168BD2',
      seo_title: p.seo_title || '',
      seo_description: p.seo_description || '',
      is_featured: Boolean(p.is_featured),
      is_active: Boolean(p.is_active),
      is_archived: Boolean(p.is_archived),
      order_count: includeCounts ? orderCount : undefined,
      rating_avg: ratingAvg,
      review_count: reviewCount,
      created_at: p.created_at || '',
      updated_at: p.updated_at || '',
    };
  }

  async function hydrateOrder(order) {
    if (!order) return null;
    const payment = await adapter.findOne('payments', { order_id: Number(order.id) });
    const safePayment = payment
      ? {
          provider: payment.provider,
          provider_order_id: payment.provider_order_id,
          provider_payment_id: payment.provider_payment_id || '',
          amount_inr: Number(payment.amount_inr),
          currency: payment.currency || 'INR',
          status: payment.status,
          signature_verified: Boolean(payment.signature_verified),
          refund_id: payment.refund_id || '',
          created_at: payment.created_at,
          updated_at: payment.updated_at,
        }
      : null;

    return {
      ...order,
      id: Number(order.id),
      user_id: order.user_id ? Number(order.user_id) : null,
      subtotal_inr: Number(order.subtotal_inr || 0),
      discount_inr: Number(order.discount_inr || 0),
      shipping_inr: Number(order.shipping_inr || 0),
      total_inr: Number(order.total_inr || 0),
      items: Array.isArray(order.items) ? order.items : [],
      history: Array.isArray(order.history) ? order.history : [],
      stock_restored: Boolean(order.stock_restored),
      payment: safePayment,
    };
  }

  const repos = {
    adapter,
    withTransaction: (fn) => adapter.withTransaction(fn),

    // ---------------- SETTINGS ----------------
    settings: {
      async get(key, fallback = null) {
        const doc = await adapter.findOne('store_settings', { key });
        return doc ? doc.value : fallback;
      },
      async set(key, value) {
        return adapter.upsertOne(
          'store_settings',
          { key },
          { key, value, updated_at: nowIso() }
        );
      },
      async getAll() {
        const rows = await adapter.find('store_settings', {});
        const out = {};
        for (const r of rows) out[r.key] = r.value;
        return out;
      },
    },

    // ---------------- USERS & SESSIONS ----------------
    users: {
      findById: (id) => adapter.findOne('users', { id: Number(id) }),
      findByEmail: (email) => adapter.findOne('users', { email: { $eqi: String(email || '').trim() } }),
      findAdmins: () => adapter.find('users', { role: 'admin' }),
      listCustomers: () => adapter.find('users', { role: 'customer' }, { sort: { created_at: -1 } }),
      listAll: () => adapter.find('users', {}),
      async create({ name, email, phone = '', password_hash, role = 'customer', must_change_password = false }) {
        const id = await adapter.nextId('users');
        const ts = nowIso();
        return adapter.insertOne('users', {
          id,
          name,
          email: String(email).toLowerCase(),
          phone,
          password_hash,
          role,
          must_change_password: Boolean(must_change_password),
          created_at: ts,
          updated_at: ts,
        });
      },
      async update(id, patch) {
        const res = await adapter.updateOne(
          'users',
          { id: Number(id) },
          { $set: { ...patch, updated_at: nowIso() } }
        );
        return res.doc;
      },
      countCustomers: () => adapter.count('users', { role: 'customer' }),
    },

    sessions: {
      findByTokenHash: (tokenHash) => adapter.findOne('sessions', { token_hash: tokenHash }),
      async create({ token_hash, user_id, user_agent = '', ip_address = '', expires_at }) {
        const id = await adapter.nextId('sessions');
        return adapter.insertOne('sessions', {
          id,
          token_hash,
          user_id: Number(user_id),
          user_agent,
          ip_address,
          expires_at,
          created_at: nowIso(),
        });
      },
      deleteById: (id) => adapter.deleteOne('sessions', { id: Number(id) }),
      deleteByTokenHash: (tokenHash) => adapter.deleteOne('sessions', { token_hash: tokenHash }),
      async pruneExpired() {
        const all = await adapter.find('sessions', {});
        const now = Date.now();
        let removed = 0;
        for (const s of all) {
          if (new Date(s.expires_at).getTime() <= now) {
            removed += await adapter.deleteOne('sessions', { id: s.id });
          }
        }
        return removed;
      },
    },

    // ---------------- CATEGORIES ----------------
    categories: {
      findById: (id) => adapter.findOne('categories', { id: Number(id) }),
      findBySlug: (slug) => adapter.findOne('categories', { slug: { $eqi: String(slug || '').trim() } }),
      list: () => adapter.find('categories', {}, { sort: { sort_order: 1, name: 1 } }),
      async listWithCounts() {
        const [cats, prods] = await Promise.all([
          adapter.find('categories', {}, { sort: { sort_order: 1, name: 1 } }),
          adapter.find('products', {}),
        ]);
        return cats.map((c) => ({
          ...c,
          product_count: prods.filter((p) => Number(p.category_id) === Number(c.id)).length,
        }));
      },
      async create({ name, slug, description = '', sort_order = 10 }) {
        const id = await adapter.nextId('categories');
        return adapter.insertOne('categories', {
          id,
          name,
          slug,
          description,
          sort_order: Number(sort_order),
          created_at: nowIso(),
        });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('categories', { id: Number(id) }, { $set: patch });
        return res.doc;
      },
      async remove(id) {
        const cid = Number(id);
        const affected = await adapter.find('products', { category_id: cid });
        for (const p of affected) {
          await adapter.updateOne('products', { id: p.id }, { $set: { category_id: null, updated_at: nowIso() } });
        }
        return adapter.deleteOne('categories', { id: cid });
      },
    },

    // ---------------- PRODUCTS ----------------
    products: {
      findRawById: (id) => adapter.findOne('products', { id: Number(id) }),
      findRawBySlug: (slug) => adapter.findOne('products', { slug: { $eqi: String(slug || '').trim() } }),
      findRawBySku: (sku) => adapter.findOne('products', { sku: { $eqi: String(sku || '').trim() } }),
      countActive: () => adapter.count('products', { is_archived: false }),
      async findById(id) {
        const row = await adapter.findOne('products', { id: Number(id) });
        return row ? enrichProduct(row) : null;
      },
      async findBySlug(slug, { includeInactive = false } = {}) {
        const row = await adapter.findOne('products', { slug: { $eqi: String(slug || '').trim() } });
        if (!row) return null;
        if (!includeInactive && (!row.is_active || row.is_archived)) return null;
        return enrichProduct(row);
      },
      async list({ category = '', search = '', featured = false, sort = 'featured', includeInactive = false } = {}) {
        const [cats, all] = await Promise.all([
          adapter.find('categories', {}),
          adapter.find('products', {}),
        ]);
        const catsMap = new Map(cats.map((c) => [Number(c.id), c]));
        let filtered = all;
        if (!includeInactive) {
          filtered = filtered.filter((p) => p.is_active && !p.is_archived);
        }
        if (category) {
          const catDoc = cats.find((c) => c.slug.toLowerCase() === String(category).toLowerCase());
          filtered = catDoc ? filtered.filter((p) => Number(p.category_id) === Number(catDoc.id)) : [];
        }
        if (featured) {
          filtered = filtered.filter((p) => Boolean(p.is_featured));
        }
        if (search) {
          const term = String(search).toLowerCase();
          filtered = filtered.filter((p) =>
            String(p.name || '').toLowerCase().includes(term) ||
            String(p.short_description || '').toLowerCase().includes(term) ||
            String(p.shape_style || '').toLowerCase().includes(term) ||
            String(p.tagline || '').toLowerCase().includes(term) ||
            String(p.sku || '').toLowerCase().includes(term)
          );
        }
        if (sort === 'price_asc') {
          filtered.sort((a, b) => Number(a.price_inr) - Number(b.price_inr) || Number(a.id) - Number(b.id));
        } else if (sort === 'price_desc') {
          filtered.sort((a, b) => Number(b.price_inr) - Number(a.price_inr) || Number(a.id) - Number(b.id));
        } else if (sort === 'newest') {
          filtered.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || Number(b.id) - Number(a.id));
        } else if (sort === 'name') {
          filtered.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        } else {
          filtered.sort((a, b) => {
            const archDiff = Number(Boolean(a.is_archived)) - Number(Boolean(b.is_archived));
            if (archDiff !== 0) return archDiff;
            const featDiff = Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured));
            if (featDiff !== 0) return featDiff;
            return Number(a.id) - Number(b.id);
          });
        }

        const out = [];
        for (const p of filtered) {
          out.push(await enrichProduct(p, { categoriesMap: catsMap, includeCounts: true }));
        }
        return out;
      },
      async create(data) {
        const id = await adapter.nextId('products');
        const ts = nowIso();
        const doc = await adapter.insertOne('products', {
          ...data,
          id,
          is_featured: Boolean(data.is_featured),
          is_active: Boolean(data.is_active),
          is_archived: Boolean(data.is_archived),
          created_at: ts,
          updated_at: ts,
        });
        return enrichProduct(doc);
      },
      async update(id, patch) {
        const nextPatch = { ...patch, updated_at: nowIso() };
        if (nextPatch.is_featured !== undefined) nextPatch.is_featured = Boolean(nextPatch.is_featured);
        if (nextPatch.is_active !== undefined) nextPatch.is_active = Boolean(nextPatch.is_active);
        if (nextPatch.is_archived !== undefined) nextPatch.is_archived = Boolean(nextPatch.is_archived);
        const res = await adapter.updateOne('products', { id: Number(id) }, { $set: nextPatch });
        return res.doc ? enrichProduct(res.doc) : null;
      },
      async atomicDecrementStock(id, quantity) {
        const qty = Number(quantity);
        const res = await adapter.updateOne(
          'products',
          { id: Number(id), is_active: true, is_archived: false, stock: { $gte: qty } },
          { $inc: { stock: -qty }, $set: { updated_at: nowIso() } }
        );
        return res.doc;
      },
      async atomicIncrementStock(id, quantity) {
        const qty = Number(quantity);
        const res = await adapter.updateOne(
          'products',
          { id: Number(id) },
          { $inc: { stock: qty }, $set: { updated_at: nowIso() } }
        );
        return res.doc;
      },
      async hardDelete(id) {
        const pid = Number(id);
        await adapter.deleteMany('reviews', { product_id: pid });
        await adapter.deleteMany('cart_items', { product_id: pid });
        await adapter.deleteMany('wishlist_items', { product_id: pid });
        await adapter.deleteMany('stock_movements', { product_id: pid });
        return adapter.deleteOne('products', { id: pid });
      },
      async countOrderReferences(id) {
        const orders = await adapter.find('orders', {});
        let count = 0;
        for (const o of orders) {
          if (Array.isArray(o.items)) {
            count += o.items.filter((it) => Number(it.product_id) === Number(id)).length;
          }
        }
        return count;
      },
      async isMediaUrlReferenced(url, { excludeProductId = null } = {}) {
        const target = String(url || '').trim();
        if (!target) return false;
        const prods = await adapter.find('products', {});
        for (const p of prods) {
          if (excludeProductId && Number(p.id) === Number(excludeProductId)) continue;
          if (p.image_url === target || p.cutout_url === target) return true;
          if (Array.isArray(p.gallery) && p.gallery.includes(target)) return true;
        }
        const settings = await repos.settings.getAll();
        if (settings.banner_url === target || settings.logo_url === target) return true;
        return false;
      },
    },

    // ---------------- STOCK MOVEMENTS ----------------
    stockMovements: {
      async record({ productId, delta, previousStock, newStock, reason = 'adjustment', note = '', referenceOrder = '', changedBy = null }) {
        const id = await adapter.nextId('stock_movements');
        return adapter.insertOne('stock_movements', {
          id,
          product_id: Number(productId),
          delta: Number(delta),
          previous_stock: Number(previousStock),
          new_stock: Number(newStock),
          reason: String(reason || 'adjustment'),
          note: String(note || ''),
          reference_order: String(referenceOrder || ''),
          changed_by: changedBy ? Number(changedBy) : null,
          created_at: nowIso(),
        });
      },
      async listByProduct(productId, limit = 100) {
        const [rows, users] = await Promise.all([
          adapter.find('stock_movements', { product_id: Number(productId) }, { sort: { id: -1 }, limit }),
          adapter.find('users', {}),
        ]);
        const userMap = new Map(users.map((u) => [Number(u.id), u]));
        return rows.map((m) => {
          const u = m.changed_by ? userMap.get(Number(m.changed_by)) : null;
          return {
            ...m,
            changed_by_name: u?.name || '',
            changed_by_email: u?.email || '',
          };
        });
      },
    },

    // ---------------- ADDRESSES ----------------
    addresses: {
      listByUser: (userId) => adapter.find('addresses', { user_id: Number(userId) }, { sort: { is_default: -1, id: -1 } }),
      async create(userId, data) {
        const uid = Number(userId);
        if (data.is_default) {
          const existing = await adapter.find('addresses', { user_id: uid, is_default: true });
          for (const a of existing) {
            await adapter.updateOne('addresses', { id: a.id }, { $set: { is_default: false } });
          }
        }
        const id = await adapter.nextId('addresses');
        return adapter.insertOne('addresses', {
          id,
          user_id: uid,
          full_name: data.full_name,
          phone: data.phone,
          address_line: data.address_line,
          city: data.city,
          state: data.state,
          pincode: data.pincode,
          is_default: Boolean(data.is_default),
          created_at: nowIso(),
        });
      },
      remove: (id, userId) => adapter.deleteOne('addresses', { id: Number(id), user_id: Number(userId) }),
    },

    // ---------------- CART ----------------
    cart: {
      async listByUser(userId) {
        const rows = await adapter.find('cart_items', { user_id: Number(userId) });
        const items = [];
        for (const r of rows) {
          const p = await adapter.findOne('products', { id: Number(r.product_id), is_active: true, is_archived: false });
          if (!p) continue;
          const variants = Array.isArray(p.variants) ? p.variants : [];
          const vMatch = variants.find((v) => v.label === r.variant_label);
          items.push({
            product_id: Number(p.id),
            slug: p.slug,
            name: p.name,
            image_url: p.image_url,
            variant_label: r.variant_label || '',
            unit_price_inr: vMatch ? Number(vMatch.price_inr) : Number(p.price_inr),
            quantity: Number(r.quantity),
            stock: Number(p.stock),
          });
        }
        return items;
      },
      async replaceForUser(userId, items) {
        const uid = Number(userId);
        await adapter.deleteMany('cart_items', { user_id: uid });
        const seen = new Set();
        for (const it of items) {
          const pid = Number(it.product_id);
          const qty = Number(it.quantity);
          const variantLabel = String(it.variant_label || '');
          const key = `${pid}|${variantLabel}`;
          if (!pid || qty <= 0 || seen.has(key)) continue;
          const exists = await adapter.findOne('products', { id: pid, is_active: true, is_archived: false });
          if (!exists) continue;
          seen.add(key);
          const id = await adapter.nextId('cart_items');
          await adapter.insertOne('cart_items', {
            id,
            user_id: uid,
            product_id: pid,
            variant_label: variantLabel,
            quantity: qty,
            updated_at: nowIso(),
          });
        }
      },
      clearForUser: (userId) => adapter.deleteMany('cart_items', { user_id: Number(userId) }),
    },

    // ---------------- WISHLIST ----------------
    wishlist: {
      async listByUser(userId) {
        const rows = await adapter.find('wishlist_items', { user_id: Number(userId) }, { sort: { id: -1 } });
        const items = [];
        for (const r of rows) {
          const p = await repos.products.findById(r.product_id);
          if (p && p.is_active && !p.is_archived) items.push(p);
        }
        return items;
      },
      async listProductIds(userId) {
        const rows = await adapter.find('wishlist_items', { user_id: Number(userId) });
        return rows.map((r) => Number(r.product_id));
      },
      async add(userId, productId) {
        const uid = Number(userId);
        const pid = Number(productId);
        const existing = await adapter.findOne('wishlist_items', { user_id: uid, product_id: pid });
        if (existing) return existing;
        const id = await adapter.nextId('wishlist_items');
        return adapter.insertOne('wishlist_items', {
          id,
          user_id: uid,
          product_id: pid,
          created_at: nowIso(),
        });
      },
      remove: (userId, productId) => adapter.deleteOne('wishlist_items', { user_id: Number(userId), product_id: Number(productId) }),
    },

    // ---------------- COUPONS ----------------
    coupons: {
      findById: (id) => adapter.findOne('coupons', { id: Number(id) }),
      findByCode: (code) => adapter.findOne('coupons', { code: { $eqi: String(code || '').trim() } }),
      list: () => adapter.find('coupons', {}, { sort: { id: -1 } }),
      async create(data) {
        const id = await adapter.nextId('coupons');
        return adapter.insertOne('coupons', {
          id,
          code: String(data.code).toUpperCase(),
          description: data.description || '',
          type: data.type === 'FIXED' ? 'FIXED' : 'PERCENT',
          value: Number(data.value),
          min_order_inr: Number(data.min_order_inr || 0),
          max_discount_inr: Number(data.max_discount_inr || 0),
          expires_at: data.expires_at || '',
          usage_limit: Number(data.usage_limit || 0),
          used_count: 0,
          is_active: data.is_active !== false,
          created_at: nowIso(),
        });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('coupons', { id: Number(id) }, { $set: patch });
        return res.doc;
      },
      async atomicConsume(id) {
        const c = await adapter.findOne('coupons', { id: Number(id) });
        if (!c) return null;
        const filter = Number(c.usage_limit) > 0
          ? { id: Number(id), used_count: { $lt: Number(c.usage_limit) } }
          : { id: Number(id) };
        const res = await adapter.updateOne(
          'coupons',
          filter,
          { $inc: { used_count: 1 } }
        );
        return res.doc;
      },
      remove: (id) => adapter.deleteOne('coupons', { id: Number(id) }),
    },

    // ---------------- ORDERS ----------------
    orders: {
      findRawById: (id) => adapter.findOne('orders', { id: Number(id) }),
      findRawByNumber: (orderNum) => adapter.findOne('orders', { order_number: { $eqi: String(orderNum || '').trim() } }),
      async findById(id) {
        const doc = await adapter.findOne('orders', { id: Number(id) });
        return hydrateOrder(doc);
      },
      async list({ status = '', search = '', limit = 0 } = {}) {
        let rows = await adapter.find('orders', {}, { sort: { id: -1 } });
        if (status) rows = rows.filter((o) => o.order_status === status);
        if (search) {
          const term = String(search).toLowerCase();
          rows = rows.filter((o) =>
            String(o.order_number || '').toLowerCase().includes(term) ||
            String(o.customer_name || '').toLowerCase().includes(term) ||
            String(o.customer_email || '').toLowerCase().includes(term) ||
            String(o.customer_phone || '').toLowerCase().includes(term)
          );
        }
        if (limit > 0) rows = rows.slice(0, limit);
        const out = [];
        for (const o of rows) out.push(await hydrateOrder(o));
        return out;
      },
      async listByUser(userId, email) {
        const all = await adapter.find('orders', {}, { sort: { id: -1 } });
        const emailLower = String(email || '').toLowerCase();
        const mine = all.filter((o) =>
          (userId && Number(o.user_id) === Number(userId)) ||
          (emailLower && String(o.customer_email || '').toLowerCase() === emailLower)
        );
        const out = [];
        for (const o of mine) out.push(await hydrateOrder(o));
        return out;
      },
      async listByEmail(email) {
        const emailLower = String(email || '').toLowerCase();
        const rows = await adapter.find('orders', { customer_email: { $eqi: emailLower } }, { sort: { id: -1 } });
        const out = [];
        for (const o of rows) out.push(await hydrateOrder(o));
        return out;
      },
      async create(orderData) {
        const id = await adapter.nextId('orders');
        const ts = nowIso();
        const doc = await adapter.insertOne('orders', {
          ...orderData,
          id,
          stock_restored: false,
          created_at: ts,
          updated_at: ts,
        });
        return hydrateOrder(doc);
      },
      async update(id, patch, historyEntry = null) {
        const cur = await adapter.findOne('orders', { id: Number(id) });
        if (!cur) return null;
        const history = Array.isArray(cur.history) ? [...cur.history] : [];
        if (historyEntry) {
          history.push({
            status: historyEntry.status,
            note: historyEntry.note || '',
            changed_by: historyEntry.changed_by || null,
            created_at: nowIso(),
          });
        }
        const res = await adapter.updateOne(
          'orders',
          { id: Number(id) },
          { $set: { ...patch, history, updated_at: nowIso() } }
        );
        return res.doc ? hydrateOrder(res.doc) : null;
      },
    },

    // ---------------- PAYMENTS ----------------
    payments: {
      findByProviderOrderId: (providerOrderId) => adapter.findOne('payments', { provider_order_id: providerOrderId }),
      findLatestByOrderId: async (orderId) => {
        const list = await adapter.find('payments', { order_id: Number(orderId) }, { sort: { id: -1 }, limit: 1 });
        return list[0] || null;
      },
      async create(data) {
        const id = await adapter.nextId('payments');
        const ts = nowIso();
        return adapter.insertOne('payments', {
          id,
          order_id: Number(data.order_id),
          provider: data.provider,
          provider_order_id: data.provider_order_id,
          provider_payment_id: '',
          amount_inr: Number(data.amount_inr),
          currency: data.currency || 'INR',
          status: data.status || 'CREATED',
          signature_verified: false,
          refund_id: '',
          raw_event: {},
          created_at: ts,
          updated_at: ts,
        });
      },
      async update(id, patch) {
        const res = await adapter.updateOne(
          'payments',
          { id: Number(id) },
          { $set: { ...patch, updated_at: nowIso() } }
        );
        return res.doc;
      },
    },

    // ---------------- REVIEWS ----------------
    reviews: {
      async listApproved({ limit = 30 } = {}) {
        const [revs, prods] = await Promise.all([
          adapter.find('reviews', { is_approved: true }, { sort: { id: -1 } }),
          adapter.find('products', {}),
        ]);
        const pMap = new Map(prods.map((p) => [Number(p.id), p]));
        const out = [];
        for (const r of revs) {
          const p = pMap.get(Number(r.product_id));
          if (!p || !p.is_active || p.is_archived) continue;
          out.push({
            id: Number(r.id),
            product_id: Number(r.product_id),
            product_name: p.name,
            product_slug: p.slug,
            author_name: r.author_name,
            rating: Number(r.rating),
            title: r.title || '',
            comment: r.comment,
            is_verified_purchase: Boolean(r.is_verified_purchase),
            created_at: r.created_at,
          });
          if (out.length >= limit) break;
        }
        return out;
      },
      async listByProduct(productId) {
        const rows = await adapter.find('reviews', { product_id: Number(productId), is_approved: true }, { sort: { id: -1 } });
        return rows.map((r) => ({
          id: Number(r.id),
          author_name: r.author_name,
          rating: Number(r.rating),
          title: r.title || '',
          comment: r.comment,
          is_verified_purchase: Boolean(r.is_verified_purchase),
          created_at: r.created_at,
        }));
      },
      async listAllAdmin() {
        const [revs, prods] = await Promise.all([
          adapter.find('reviews', {}, { sort: { id: -1 } }),
          adapter.find('products', {}),
        ]);
        const pMap = new Map(prods.map((p) => [Number(p.id), p]));
        return revs.map((r) => ({
          ...r,
          product_name: pMap.get(Number(r.product_id))?.name || 'Unknown product',
          product_slug: pMap.get(Number(r.product_id))?.slug || '',
        }));
      },
      async create(data) {
        const id = await adapter.nextId('reviews');
        return adapter.insertOne('reviews', {
          id,
          product_id: Number(data.product_id),
          user_id: data.user_id ? Number(data.user_id) : null,
          author_name: data.author_name,
          author_email: data.author_email || '',
          rating: Number(data.rating),
          title: data.title || '',
          comment: data.comment,
          is_verified_purchase: Boolean(data.is_verified_purchase),
          is_approved: data.is_approved !== false,
          created_at: nowIso(),
        });
      },
      setApproved: async (id, approved) => (await adapter.updateOne('reviews', { id: Number(id) }, { $set: { is_approved: Boolean(approved) } })).doc,
      remove: (id) => adapter.deleteOne('reviews', { id: Number(id) }),
    },

    // ---------------- CONTACT & NEWSLETTER ----------------
    messages: {
      list: () => adapter.find('contact_messages', {}, { sort: { id: -1 } }),
      countNew: () => adapter.count('contact_messages', { status: 'New' }),
      async create(data) {
        const id = await adapter.nextId('contact_messages');
        return adapter.insertOne('contact_messages', {
          id,
          name: data.name,
          email: data.email,
          phone: data.phone || '',
          subject: data.subject || 'General Inquiry',
          message: data.message,
          status: 'New',
          created_at: nowIso(),
        });
      },
      setStatus: async (id, status) => (await adapter.updateOne('contact_messages', { id: Number(id) }, { $set: { status } })).doc,
    },

    newsletter: {
      list: () => adapter.find('newsletter_subscribers', {}, { sort: { id: -1 } }),
      count: () => adapter.count('newsletter_subscribers', {}),
      async subscribe(email) {
        const norm = String(email).toLowerCase().trim();
        const exists = await adapter.findOne('newsletter_subscribers', { email: { $eqi: norm } });
        if (exists) return exists;
        const id = await adapter.nextId('newsletter_subscribers');
        return adapter.insertOne('newsletter_subscribers', { id, email: norm, created_at: nowIso() });
      },
    },

    // ---------------- SUPPLIERS & PACKAGING ----------------
    suppliers: {
      findById: (id) => adapter.findOne('suppliers', { id: Number(id) }),
      countActive: () => adapter.count('suppliers', { status: 'Active' }),
      async listWithCounts() {
        const [sups, mats] = await Promise.all([
          adapter.find('suppliers', {}, { sort: { id: -1 } }),
          adapter.find('packaging_materials', {}),
        ]);
        return sups.map((s) => ({
          ...s,
          material_count: mats.filter((m) => Number(m.supplier_id) === Number(s.id)).length,
        }));
      },
      async create(data) {
        const id = await adapter.nextId('suppliers');
        const ts = nowIso();
        return adapter.insertOne('suppliers', { ...data, id, created_at: ts, updated_at: ts });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('suppliers', { id: Number(id) }, { $set: { ...patch, updated_at: nowIso() } });
        return res.doc;
      },
      async remove(id) {
        const sid = Number(id);
        const linked = await adapter.find('packaging_materials', { supplier_id: sid });
        for (const m of linked) {
          await adapter.updateOne('packaging_materials', { id: m.id }, { $set: { supplier_id: null, updated_at: nowIso() } });
        }
        return adapter.deleteOne('suppliers', { id: sid });
      },
    },

    packaging: {
      findById: (id) => adapter.findOne('packaging_materials', { id: Number(id) }),
      async listWithSuppliers() {
        const [mats, sups] = await Promise.all([
          adapter.find('packaging_materials', {}, { sort: { id: -1 } }),
          adapter.find('suppliers', {}),
        ]);
        const sMap = new Map(sups.map((s) => [Number(s.id), s.name]));
        return mats.map((m) => ({
          ...m,
          supplier_name: m.supplier_id ? (sMap.get(Number(m.supplier_id)) || '') : '',
        }));
      },
      async create(data) {
        const id = await adapter.nextId('packaging_materials');
        const ts = nowIso();
        return adapter.insertOne('packaging_materials', { ...data, id, created_at: ts, updated_at: ts });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('packaging_materials', { id: Number(id) }, { $set: { ...patch, updated_at: nowIso() } });
        return res.doc;
      },
      remove: (id) => adapter.deleteOne('packaging_materials', { id: Number(id) }),
    },

    // ---------------- EXPENSES & RETURNS ----------------
    expenses: {
      findById: (id) => adapter.findOne('expenses', { id: Number(id) }),
      list: () => adapter.find('expenses', {}, { sort: { incurred_on: -1, id: -1 } }),
      async create(data) {
        const id = await adapter.nextId('expenses');
        return adapter.insertOne('expenses', { ...data, id, created_at: nowIso() });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('expenses', { id: Number(id) }, { $set: patch });
        return res.doc;
      },
      remove: (id) => adapter.deleteOne('expenses', { id: Number(id) }),
    },

    returns: {
      findById: (id) => adapter.findOne('returns', { id: Number(id) }),
      async listWithOrders() {
        const [rets, ords] = await Promise.all([
          adapter.find('returns', {}, { sort: { id: -1 } }),
          adapter.find('orders', {}),
        ]);
        const oMap = new Map(ords.map((o) => [Number(o.id), o]));
        return rets.map((rt) => {
          const o = oMap.get(Number(rt.order_id));
          return {
            ...rt,
            customer_name: o?.customer_name || '',
            customer_email: o?.customer_email || '',
            order_total_inr: Number(o?.total_inr || 0),
            payment_status: o?.payment_status || '',
            order_status: o?.order_status || '',
          };
        });
      },
      async create(data) {
        const id = await adapter.nextId('returns');
        const ts = nowIso();
        return adapter.insertOne('returns', { ...data, id, status: 'Requested', created_at: ts, updated_at: ts });
      },
      async update(id, patch) {
        const res = await adapter.updateOne('returns', { id: Number(id) }, { $set: { ...patch, updated_at: nowIso() } });
        return res.doc;
      },
      remove: (id) => adapter.deleteOne('returns', { id: Number(id) }),
    },

    // ---------------- MEDIA ASSETS REGISTRY ----------------
    media: {
      findByUrl: (url) => adapter.findOne('media_assets', { url: String(url || '').trim() }),
      findById: (id) => adapter.findOne('media_assets', { id: Number(id) }),
      list: ({ limit = 120 } = {}) => adapter.find('media_assets', {}, { sort: { id: -1 }, limit }),
      async create(data) {
        const id = await adapter.nextId('media_assets');
        return adapter.insertOne('media_assets', {
          id,
          url: data.url,
          pathname: data.pathname || '',
          storage: data.storage || 'local_disk_dev',
          folder: data.folder || 'products',
          mime: data.mime || 'image/webp',
          size_bytes: Number(data.size_bytes || 0),
          original_name: data.original_name || '',
          uploaded_by: data.uploaded_by ? Number(data.uploaded_by) : null,
          replaced_from_url: data.replaced_from_url || '',
          created_at: nowIso(),
        });
      },
      removeByUrl: (url) => adapter.deleteOne('media_assets', { url: String(url || '').trim() }),
    },

    // ---------------- ADMIN AUDIT LOGS ----------------
    auditLogs: {
      async log({ action, entityType, entityId = null, summary, metadata = {}, actor = null }) {
        try {
          const id = await adapter.nextId('audit_logs');
          return await adapter.insertOne('audit_logs', {
            id,
            action: String(action),
            entity_type: String(entityType),
            entity_id: entityId !== null && entityId !== undefined ? String(entityId) : '',
            summary: String(summary || '').slice(0, 400),
            metadata,
            actor_id: actor?.id ? Number(actor.id) : null,
            actor_name: actor?.name || 'System',
            actor_email: actor?.email || '',
            created_at: nowIso(),
          });
        } catch (err) {
          console.warn('[BOOND Audit Log Warning]', err?.message || err);
          return null;
        }
      },
      list: ({ limit = 100, entityType = '' } = {}) => {
        const filter = entityType ? { entity_type: entityType } : {};
        return adapter.find('audit_logs', filter, { sort: { id: -1 }, limit });
      },
    },
  };

  return repos;
}

export async function seedDocumentDatabase(repos, { forceLogAdmin = false } = {}) {
  const existingCats = await repos.categories.list();
  if (existingCats.length === 0) {
    const starterCats = [
      { name: 'Lifestyle Editions', slug: 'lifestyle-editions', description: 'Expressive everyday pocket shapes for gamers, creators, and style lovers.', sort_order: 1 },
      { name: 'Travel & Commute', slug: 'travel-commute', description: 'Pocket-slim paper soap editions made for trains, metros, flights, and road trips.', sort_order: 2 },
      { name: 'Everyday Fresh', slug: 'everyday-fresh', description: 'Classic, minimal, and nature-inspired shapes for daily carry.', sort_order: 3 },
    ];
    for (const c of starterCats) {
      await repos.categories.create(c);
    }
  }
  const catBySlug = Object.fromEntries((await repos.categories.list()).map((c) => [c.slug, c.id]));

  const existingProdCount = await repos.adapter.count('products', {});
  if (existingProdCount === 0) {
    const commonGallery = ['/assets/brand/product-lineup.webp', '/assets/brand/product-collection.webp'];
    const starterProducts = [
      {
        name: 'Gamer BOOND',
        slug: 'gamer-boond',
        category_id: catBySlug['lifestyle-editions'] || null,
        sku: 'BND-GAM-01',
        shape_style: 'Gaming Controller',
        tagline: 'Game On, Germs Gone!',
        short_description: 'Deep navy gaming controller shaped pocket paper soap built for college bags, LAN nights, and daily carry.',
        description: 'Meet the edition designed for late-night squads, campus cafés, and everyday adventures. Gamer BOOND packs ultra-thin, water-activated paper soap sheets inside a playful deep-navy controller case that slips straight into your jeans pocket or tech pouch. One quick sheet, a splash of water, and you are ready to get back to the game feeling fresh.',
        price_inr: 79,
        compare_at_price_inr: 99,
        discount_percent: 20.2,
        stock: 120,
        low_stock_threshold: 20,
        sheet_count: 50,
        weight_grams: 24,
        dimensions: '7.4 × 5.2 × 0.8 cm',
        packaging_info: 'Individually wrapped moisture-resistant rigid pocket case with flip-safe edges.',
        usage_notes: 'Keep hands dry when pulling a single sheet. Place on palm, add water, lather gently, and rinse clean.',
        specifications: [
          { label: 'Edition Shape', value: 'Gaming Controller' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Case Material', value: 'Protective matte pocket sleeve' },
          { label: 'Portability', value: 'Wallet, pouch & backpack friendly' },
          { label: 'Fragrance Note', value: 'Crisp Cool Aqua' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ],
        variants: [
          { label: 'Single Pack (50 Sheets)', price_inr: 79 },
          { label: 'Duo Pack (2 × 50 Sheets)', price_inr: 149 },
          { label: 'Squad Pack (4 × 50 Sheets)', price_inr: 279 },
        ],
        image_url: '/assets/products/gamer-boond.webp',
        cutout_url: '/assets/products/gamer-boond-cut.png',
        gallery: ['/assets/products/gamer-boond.webp', ...commonGallery],
        accent_color: '#2F6BFF',
        is_featured: true,
        is_active: true,
        is_archived: false,
      },
      {
        name: 'Travel BOOND',
        slug: 'travel-boond',
        category_id: catBySlug['travel-commute'] || null,
        sku: 'BND-TRV-02',
        shape_style: 'Indian Railway Ticket',
        tagline: 'Safar Mein Safai!',
        short_description: 'Nostalgic Indian railway ticket shaped paper soap crafted for trains, metros, buses, and weekend getaways.',
        description: 'Inspired by the unmistakable joy of an Indian rail journey, Travel BOOND turns a classic ticket silhouette into your smartest commute companion. Lighter than a coin and flat enough for any shirt pocket, sling bag, or wallet card slot—ideal when public washrooms are out of liquid soap.',
        price_inr: 89,
        compare_at_price_inr: 119,
        discount_percent: 25.2,
        stock: 95,
        low_stock_threshold: 20,
        sheet_count: 50,
        weight_grams: 22,
        dimensions: '5.5 × 8.2 × 0.7 cm',
        packaging_info: 'Protective perforated-style ticket outer sleeve with inner dry-seal pouch.',
        usage_notes: 'Ideal for train platforms, highway dhabas, and flights (zero liquid carry-on hassles). Store closed away from splashes.',
        specifications: [
          { label: 'Edition Shape', value: 'Indian Railway Ticket' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Cabin Friendly', value: 'Yes — solid dry paper sheets' },
          { label: 'Ideal For', value: 'Trains, metros, road trips & flights' },
          { label: 'Fragrance Note', value: 'Fresh Morning Breeze' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ],
        variants: [
          { label: 'Single Pack (50 Sheets)', price_inr: 89 },
          { label: 'Trip Pack (2 × 50 Sheets)', price_inr: 165 },
          { label: 'Family Journey Pack (4 × 50)', price_inr: 310 },
        ],
        image_url: '/assets/products/travel-boond.webp',
        cutout_url: '/assets/products/travel-boond-cut.png',
        gallery: ['/assets/products/travel-boond.webp', ...commonGallery],
        accent_color: '#E8822A',
        is_featured: true,
        is_active: true,
        is_archived: false,
      },
      {
        name: 'Aqua BOOND',
        slug: 'aqua-boond',
        category_id: catBySlug['everyday-fresh'] || null,
        sku: 'BND-AQU-03',
        shape_style: 'Water Bottle',
        tagline: 'Freshness Har Pal!',
        short_description: 'Iconic blue water bottle shaped paper soap delivering crisp, refreshing everyday handwashing on the move.',
        description: 'Our signature everyday shape celebrates the simple promise behind BOOND — a tiny drop, a big clean. Shaped like a sleek aqua bottle, this lightweight pocket pack holds 50 quick-dissolving soap sheets that turn ordinary tap water into a smooth, comfortable wash anywhere you go.',
        price_inr: 69,
        compare_at_price_inr: 89,
        discount_percent: 22.5,
        stock: 150,
        low_stock_threshold: 25,
        sheet_count: 50,
        weight_grams: 20,
        dimensions: '4.6 × 8.5 × 0.7 cm',
        packaging_info: 'Individual protective aqua-blue flip sleeve designed to resist daily pocket wear.',
        usage_notes: 'Take one dry sheet, add water, rub palms together for a gentle lather, and rinse.',
        specifications: [
          { label: 'Edition Shape', value: 'Water Bottle' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Finish', value: 'Soft-touch aqua matte' },
          { label: 'Case Profile', value: 'Slim vertical pocket format' },
          { label: 'Fragrance Note', value: 'Pure Aqua Splash' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ],
        variants: [
          { label: 'Single Pack (50 Sheets)', price_inr: 69 },
          { label: 'Twin Pack (2 × 50 Sheets)', price_inr: 129 },
          { label: 'Value Pack (5 × 50 Sheets)', price_inr: 299 },
        ],
        image_url: '/assets/products/aqua-boond.webp',
        cutout_url: '/assets/products/aqua-boond-cut.png',
        gallery: ['/assets/products/aqua-boond.webp', ...commonGallery],
        accent_color: '#168BD2',
        is_featured: true,
        is_active: true,
        is_archived: false,
      },
      {
        name: 'Nature BOOND',
        slug: 'nature-boond',
        category_id: catBySlug['everyday-fresh'] || null,
        sku: 'BND-NAT-04',
        shape_style: 'Fresh Leaf',
        tagline: 'Prakriti Jaisi Taazgi!',
        short_description: 'Vibrant leaf-shaped paper soap inspired by calm mornings, garden freshness, and light everyday comfort.',
        description: 'Clean, bright, and unmistakably refreshing. Nature BOOND pairs a sculptural green leaf silhouette with thin, single-use paper soap sheets tailored for handbags, office desks, picnics, and everyday errands. Easy to gift, effortless to carry, and genuinely enjoyable to use.',
        price_inr: 79,
        compare_at_price_inr: 99,
        discount_percent: 20.2,
        stock: 85,
        low_stock_threshold: 15,
        sheet_count: 50,
        weight_grams: 21,
        dimensions: '5.4 × 8.0 × 0.7 cm',
        packaging_info: 'Protective leaf-contoured dry case keeping every sheet crisp until needed.',
        usage_notes: 'Pull one sheet with dry fingers. Dissolves smoothly under normal running water.',
        specifications: [
          { label: 'Edition Shape', value: 'Green Leaf' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Ideal For', value: 'Totes, desks, picnics & gifting' },
          { label: 'Texture', value: 'Quick-dissolving thin paper sheet' },
          { label: 'Fragrance Note', value: 'Fresh Green Dew' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ],
        variants: [
          { label: 'Single Pack (50 Sheets)', price_inr: 79 },
          { label: 'Duo Pack (2 × 50 Sheets)', price_inr: 149 },
          { label: 'Combo Gift (4 × 50 Sheets)', price_inr: 285 },
        ],
        image_url: '/assets/products/nature-boond.webp',
        cutout_url: '/assets/products/nature-boond-cut.png',
        gallery: ['/assets/products/nature-boond.webp', ...commonGallery],
        accent_color: '#3B9E38',
        is_featured: true,
        is_active: true,
        is_archived: false,
      },
      {
        name: 'Fashion BOOND',
        slug: 'fashion-boond',
        category_id: catBySlug['lifestyle-editions'] || null,
        sku: 'BND-FSH-05',
        shape_style: 'Classic T-Shirt',
        tagline: 'Style Bhi, Safai Bhi!',
        short_description: 'Deep navy T-shirt shaped paper soap with bold sky stripes — designed for style-first daily carry.',
        description: 'Everyday essentials deserve great design too. Fashion BOOND comes dressed in a sharp navy jersey silhouette with sporty sky-blue stripes, turning your everyday pocket soap into a conversation starter at college, cafés, shopping trips, and weekend hangouts.',
        price_inr: 85,
        compare_at_price_inr: 109,
        discount_percent: 22.0,
        stock: 70,
        low_stock_threshold: 15,
        sheet_count: 50,
        weight_grams: 23,
        dimensions: '6.6 × 7.6 × 0.7 cm',
        packaging_info: 'Individual protective navy jersey case built to stay neat inside pockets and purses.',
        usage_notes: 'Keep away from direct moisture inside the case. Take one sheet with dry hands and rinse with water.',
        specifications: [
          { label: 'Edition Shape', value: 'Classic T-Shirt' },
          { label: 'Sheets Included', value: '50 ultra-thin sheets' },
          { label: 'Design Finish', value: 'Deep navy with sky stripes' },
          { label: 'Ideal For', value: 'Handbags, street carry & gifting' },
          { label: 'Fragrance Note', value: 'Crisp Cotton Fresh' },
          { label: 'Shelf Life', value: '24 months (stored dry)' },
        ],
        variants: [
          { label: 'Single Pack (50 Sheets)', price_inr: 85 },
          { label: 'Style Duo (2 × 50 Sheets)', price_inr: 159 },
          { label: 'Wardrobe Pack (4 × 50 Sheets)', price_inr: 299 },
        ],
        image_url: '/assets/products/fashion-boond.webp',
        cutout_url: '/assets/products/fashion-boond-cut.png',
        gallery: ['/assets/products/fashion-boond.webp', ...commonGallery],
        accent_color: '#6C84FF',
        is_featured: true,
        is_active: true,
        is_archived: false,
      },
    ];
    for (const p of starterProducts) {
      await repos.products.create(p);
    }
  }

  if ((await repos.adapter.count('coupons', {})) === 0) {
    await repos.coupons.create({
      code: 'BOOND10',
      description: 'Welcome offer: 10% off orders above ₹199',
      type: 'PERCENT',
      value: 10,
      min_order_inr: 199,
      max_discount_inr: 100,
      expires_at: '',
      usage_limit: 500,
      is_active: true,
    });
  }

  const defaultSettings = {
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
    promo_bar_text: 'Free shipping across India on orders above ₹299 · Use BOOND10 for 10% off ₹199+',
    hero_heading: 'The Future of Clean Is Here.',
    hero_subheading: 'Sculpted pocket paper soap crafted for everyday Indian carry. Five iconic shapes, fifty ultra-thin sheets inside each case.',
    intro_heading: 'Not just soap. A quiet ritual engineered for your pocket.',
    intro_text: 'BOOND brings a tactile, minimal twist to everyday handwashing with uniquely shaped, portable paper soap cases. Built for pockets, wallets, campuses, and long journeys — effortless cleanliness with zero spills.',
    showcase_heading: 'Different Shapes. One Fresh Idea.',
    showcase_text: 'From a gaming controller to an iconic Indian railway ticket, every BOOND case keeps 50 ultra-thin soap sheets crisp and dry inside.',
    story_heading: 'Small Drop. Big Idea.',
    cta_heading: 'Ready to Carry Clean Differently?',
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

  for (const [k, v] of Object.entries(defaultSettings)) {
    const exists = await repos.adapter.findOne('store_settings', { key: k });
    if (!exists) await repos.settings.set(k, v);
  }

  const admins = await repos.users.findAdmins();
  if (admins.length === 0) {
    let rawPassword = config.adminPassword;
    let generated = false;
    if (!rawPassword) {
      rawPassword = `Boond#${crypto.randomBytes(6).toString('base64url')}`;
      generated = true;
    }
    const passwordHash = hashPassword(rawPassword);
    await repos.users.create({
      name: config.adminName,
      email: config.adminEmail,
      phone: '',
      password_hash: passwordHash,
      role: 'admin',
      must_change_password: true,
    });

    const isServerless = Boolean(config.isVercel || process.env.AWS_LAMBDA_FUNCTION_NAME);
    if (generated && !config.isProd && !isServerless && repos.adapter.kind === 'local_docdb') {
      fs.mkdirSync(config.docDbDir, { recursive: true });
      const noticePath = path.join(path.dirname(config.docDbDir), '.admin-bootstrap.txt');
      fs.writeFileSync(
        noticePath,
        `BOOND Admin Bootstrap Credentials (delete this file after changing password!)\nEmail: ${config.adminEmail}\nPassword: ${rawPassword}\nCreated: ${nowIso()}\n`,
        { mode: 0o600 }
      );
      console.log('====================================================');
      console.log(' BOOND Initial Admin Account Created');
      console.log(` Email:    ${config.adminEmail}`);
      console.log(` Saved to: ${noticePath} (gitignored, mode 0600)`);
      console.log(' Set ADMIN_PASSWORD in .env for deterministic setup.');
      console.log('====================================================');
    } else if (generated || forceLogAdmin) {
      console.warn('[BOOND] Initial admin account created without ADMIN_PASSWORD configured. Set ADMIN_EMAIL and ADMIN_PASSWORD environment variables.');
    }
  }
}
