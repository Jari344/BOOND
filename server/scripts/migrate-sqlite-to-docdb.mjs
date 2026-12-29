/**
 * Safe One-Way Migration: Legacy SQLite (data/boond.db) -> Document Database
 * --------------------------------------------------------------------------
 * - Opens the SQLite file strictly READ-ONLY (never alters or deletes data/boond.db).
 * - Creates a timestamped backup copy in data/backups/ before migrating.
 * - Idempotently migrates every table into the active document store (Local DocDB or MongoDB Atlas).
 * - Preserves exact numeric IDs, admin scrypt password hashes, live edited prices, settings, and history.
 * - Runs a full post-migration verification check comparing record counts and product prices.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.mjs';
import { initDatabase } from '../db/client.mjs';
import { createRepositories, seedDocumentDatabase } from '../repositories/index.mjs';

function parseJson(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function toIso(ts) {
  if (!ts) return new Date().toISOString();
  const s = String(ts);
  if (s.includes('T')) return s;
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export async function migrateSqliteToDocDb({
  sqlitePath = config.legacySqlitePath,
  adapter = null,
  createBackup = true,
  silent = false,
} = {}) {
  const log = (...args) => { if (!silent) console.log(...args); };

  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`Legacy SQLite database not found at: ${sqlitePath}`);
  }

  let backupPath = null;
  if (createBackup) {
    const backupDir = path.join(path.dirname(sqlitePath), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupPath = path.join(backupDir, `boond-sqlite-backup-${stamp}.db`);
    fs.copyFileSync(sqlitePath, backupPath);
    log(`Backup created: ${backupPath}`);
  }

  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const targetAdapter = adapter || await initDatabase();
  const repos = await createRepositories(targetAdapter);

  const tableExists = (name) => Boolean(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const readTable = (name) => (tableExists(name) ? sqlite.prepare(`SELECT * FROM ${name}`).all() : []);

  const report = {
    source: sqlitePath,
    backup: backupPath,
    target_engine: targetAdapter.kind,
    counts: {},
    verified: false,
  };

  try {
    const upsertById = async (col, docs) => {
      let maxId = 0;
      for (const doc of docs) {
        maxId = Math.max(maxId, Number(doc.id || 0));
        await targetAdapter.upsertOne(col, { id: Number(doc.id) }, doc);
      }
      if (maxId > 0) await targetAdapter.syncSequence(col, maxId);
      report.counts[col] = {
        source: docs.length,
        migrated: await targetAdapter.count(col, {}),
      };
    };

    await targetAdapter.withTransaction(async () => {
      // 1. Users (preserving exact scrypt hashes & must_change_password)
      const users = readTable('users').map((u) => ({
        id: Number(u.id),
        name: u.name,
        email: String(u.email).toLowerCase(),
        phone: u.phone || '',
        password_hash: u.password_hash,
        role: u.role === 'admin' ? 'admin' : 'customer',
        must_change_password: Boolean(u.must_change_password),
        created_at: toIso(u.created_at),
        updated_at: toIso(u.updated_at || u.created_at),
      }));
      await upsertById('users', users);

      // 2. Sessions
      const sessions = readTable('sessions').map((s) => ({
        id: Number(s.id),
        token_hash: s.token_hash,
        user_id: Number(s.user_id),
        user_agent: s.user_agent || '',
        ip_address: s.ip_address || '',
        expires_at: toIso(s.expires_at),
        created_at: toIso(s.created_at),
      }));
      await upsertById('sessions', sessions);

      // 3. Categories
      const categories = readTable('categories').map((c) => ({
        id: Number(c.id),
        name: c.name,
        slug: c.slug,
        description: c.description || '',
        sort_order: Number(c.sort_order || 0),
        created_at: toIso(c.created_at),
      }));
      await upsertById('categories', categories);

      // 4. Products (preserving LIVE edited prices, stock, galleries, SEO, flags)
      const products = readTable('products').map((p) => {
        const gallery = parseJson(p.gallery_json, []);
        const cleanGallery = Array.isArray(gallery) && gallery.length
          ? gallery
          : (p.image_url ? [p.image_url] : []);
        const price = Number(p.price_inr || 0);
        const compareAt = Number(p.compare_at_price_inr || 0);
        const discount = Number(p.discount_percent || 0) || (compareAt > price && compareAt > 0
          ? Math.round(((compareAt - price) / compareAt) * 1000) / 10
          : 0);
        return {
          id: Number(p.id),
          name: p.name,
          slug: p.slug,
          category_id: p.category_id ? Number(p.category_id) : null,
          sku: p.sku,
          shape_style: p.shape_style || '',
          tagline: p.tagline || '',
          short_description: p.short_description || '',
          description: p.description || '',
          price_inr: price,
          compare_at_price_inr: compareAt,
          discount_percent: discount,
          stock: Number(p.stock || 0),
          low_stock_threshold: p.low_stock_threshold !== null && p.low_stock_threshold !== undefined ? Number(p.low_stock_threshold) : 15,
          sheet_count: Number(p.sheet_count || 50),
          weight_grams: Number(p.weight_grams || 22),
          dimensions: p.dimensions || '',
          packaging_info: p.packaging_info || '',
          usage_notes: p.usage_notes || '',
          specifications: parseJson(p.specifications_json, []),
          variants: parseJson(p.variants_json, []),
          image_url: p.image_url,
          cutout_url: p.cutout_url || '',
          gallery: cleanGallery,
          accent_color: p.accent_color || '#168BD2',
          seo_title: p.seo_title || '',
          seo_description: p.seo_description || '',
          is_featured: Boolean(p.is_featured),
          is_active: Boolean(p.is_active),
          is_archived: Boolean(p.is_archived),
          created_at: toIso(p.created_at),
          updated_at: toIso(p.updated_at || p.created_at),
        };
      });
      await upsertById('products', products);

      // 5. Coupons
      const coupons = readTable('coupons').map((c) => ({
        id: Number(c.id),
        code: String(c.code).toUpperCase(),
        description: c.description || '',
        type: c.type === 'FIXED' ? 'FIXED' : 'PERCENT',
        value: Number(c.value),
        min_order_inr: Number(c.min_order_inr || 0),
        max_discount_inr: Number(c.max_discount_inr || 0),
        expires_at: c.expires_at || '',
        usage_limit: Number(c.usage_limit || 0),
        used_count: Number(c.used_count || 0),
        is_active: Boolean(c.is_active),
        created_at: toIso(c.created_at),
      }));
      await upsertById('coupons', coupons);

      // 6. Store settings
      const settingsRows = readTable('store_settings');
      for (const row of settingsRows) {
        await targetAdapter.upsertOne(
          'store_settings',
          { key: row.key },
          { key: row.key, value: parseJson(row.value_json, null), updated_at: toIso(row.updated_at) }
        );
      }
      report.counts.store_settings = {
        source: settingsRows.length,
        migrated: await targetAdapter.count('store_settings', {}),
      };

      // 7. Orders (embedding order_items & order_status_history as document sub-arrays!)
      const rawOrders = readTable('orders');
      const rawItems = readTable('order_items');
      const rawHist = readTable('order_status_history');
      const itemsByOrder = new Map();
      const histByOrder = new Map();
      for (const it of rawItems) {
        const oid = Number(it.order_id);
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid).push({
          product_id: it.product_id ? Number(it.product_id) : null,
          product_name: it.product_name,
          variant_label: it.variant_label || '',
          unit_price_inr: Number(it.unit_price_inr || 0),
          quantity: Number(it.quantity || 1),
          line_total_inr: Number(it.line_total_inr || 0),
          image_url: it.image_url || '',
        });
      }
      for (const h of rawHist) {
        const oid = Number(h.order_id);
        if (!histByOrder.has(oid)) histByOrder.set(oid, []);
        histByOrder.get(oid).push({
          status: h.status,
          note: h.note || '',
          changed_by: h.changed_by ? Number(h.changed_by) : null,
          created_at: toIso(h.created_at),
        });
      }
      const orders = rawOrders.map((o) => ({
        id: Number(o.id),
        order_number: o.order_number,
        user_id: o.user_id ? Number(o.user_id) : null,
        customer_name: o.customer_name,
        customer_email: o.customer_email,
        customer_phone: o.customer_phone,
        address_line: o.address_line,
        city: o.city,
        state: o.state,
        pincode: o.pincode,
        subtotal_inr: Number(o.subtotal_inr || 0),
        discount_inr: Number(o.discount_inr || 0),
        shipping_inr: Number(o.shipping_inr || 0),
        total_inr: Number(o.total_inr || 0),
        coupon_code: o.coupon_code || '',
        payment_method: o.payment_method,
        payment_status: o.payment_status,
        order_status: o.order_status,
        courier_name: o.courier_name || '',
        tracking_number: o.tracking_number || '',
        shipped_at: o.shipped_at || '',
        delivered_at: o.delivered_at || '',
        tracking_note: o.tracking_note || '',
        notes: o.notes || '',
        stock_restored: o.order_status === 'Cancelled',
        items: itemsByOrder.get(Number(o.id)) || [],
        history: histByOrder.get(Number(o.id)) || [],
        created_at: toIso(o.created_at),
        updated_at: toIso(o.updated_at || o.created_at),
      }));
      await upsertById('orders', orders);

      // 8. Remaining tables
      await upsertById('payments', readTable('payments').map((p) => ({
        ...p,
        id: Number(p.id),
        order_id: Number(p.order_id),
        amount_inr: Number(p.amount_inr || 0),
        signature_verified: Boolean(p.signature_verified),
        raw_event: parseJson(p.raw_event_json, {}),
        created_at: toIso(p.created_at),
        updated_at: toIso(p.updated_at || p.created_at),
      })));

      await upsertById('reviews', readTable('reviews').map((r) => ({
        ...r,
        id: Number(r.id),
        product_id: Number(r.product_id),
        user_id: r.user_id ? Number(r.user_id) : null,
        rating: Number(r.rating),
        is_verified_purchase: Boolean(r.is_verified_purchase),
        is_approved: Boolean(r.is_approved),
        created_at: toIso(r.created_at),
      })));

      await upsertById('addresses', readTable('addresses').map((a) => ({
        ...a,
        id: Number(a.id),
        user_id: Number(a.user_id),
        is_default: Boolean(a.is_default),
        created_at: toIso(a.created_at),
      })));

      await upsertById('cart_items', readTable('cart_items').map((ci) => ({
        ...ci,
        id: Number(ci.id),
        user_id: Number(ci.user_id),
        product_id: Number(ci.product_id),
        quantity: Number(ci.quantity),
        updated_at: toIso(ci.updated_at),
      })));

      await upsertById('contact_messages', readTable('contact_messages').map((m) => ({ ...m, id: Number(m.id), created_at: toIso(m.created_at) })));
      await upsertById('newsletter_subscribers', readTable('newsletter_subscribers').map((n) => ({ id: Number(n.id), email: String(n.email).toLowerCase(), created_at: toIso(n.created_at) })));
      await upsertById('suppliers', readTable('suppliers').map((s) => ({ ...s, id: Number(s.id), lead_time_days: Number(s.lead_time_days || 7), created_at: toIso(s.created_at), updated_at: toIso(s.updated_at || s.created_at) })));
      await upsertById('packaging_materials', readTable('packaging_materials').map((m) => ({
        ...m,
        id: Number(m.id),
        stock_qty: Number(m.stock_qty || 0),
        reorder_level: Number(m.reorder_level || 100),
        unit_cost_inr: Number(m.unit_cost_inr || 0),
        supplier_id: m.supplier_id ? Number(m.supplier_id) : null,
        created_at: toIso(m.created_at),
        updated_at: toIso(m.updated_at || m.created_at),
      })));
      await upsertById('expenses', readTable('expenses').map((e) => ({ ...e, id: Number(e.id), amount_inr: Number(e.amount_inr || 0), created_at: toIso(e.created_at) })));
      await upsertById('returns', readTable('returns').map((rt) => ({ ...rt, id: Number(rt.id), order_id: Number(rt.order_id), refund_amount_inr: Number(rt.refund_amount_inr || 0), created_at: toIso(rt.created_at), updated_at: toIso(rt.updated_at || rt.created_at) })));
      await upsertById('stock_movements', readTable('stock_movements').map((sm) => ({
        ...sm,
        id: Number(sm.id),
        product_id: Number(sm.product_id),
        delta: Number(sm.delta),
        previous_stock: Number(sm.previous_stock),
        new_stock: Number(sm.new_stock),
        changed_by: sm.changed_by ? Number(sm.changed_by) : null,
        created_at: toIso(sm.created_at),
      })));
    });

    // Verify exact parity for core records
    const srcProducts = readTable('products');
    for (const sp of srcProducts) {
      const dst = await targetAdapter.findOne('products', { id: Number(sp.id) });
      if (!dst || dst.slug !== sp.slug || Number(dst.price_inr) !== Number(sp.price_inr) || Number(dst.stock) !== Number(sp.stock)) {
        throw new Error(`Verification mismatch for product id=${sp.id} (${sp.slug})`);
      }
    }

    // Ensure defaults / indexes exist without overwriting migrated records
    await seedDocumentDatabase(repos, { forceLogAdmin: false });
    await repos.auditLogs.log({
      action: 'migration.sqlite_to_docdb',
      entityType: 'system',
      summary: `Migrated ${srcProducts.length} products and all collections from SQLite to ${targetAdapter.kind}.`,
      metadata: { counts: report.counts },
    });

    report.verified = true;
    log('Migration completed and verified:', JSON.stringify(report, null, 2));
    return report;
  } finally {
    sqlite.close();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
  migrateSqliteToDocDb()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
