/**
 * BOOND Managed MongoDB Atlas Document Database Adapter
 * -----------------------------------------------------
 * Used automatically when MONGODB_URI is set in the environment.
 * Supports replica-set ACID multi-document transactions, atomic $inc stock updates,
 * and unique case-insensitive indexes via MongoDB collation.
 *
 * Loads the official `mongodb` package lazily so local zero-dependency dev runs
 * work without requiring MongoDB to be installed.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

const CI_COLLATION = { locale: 'en', strength: 2 };

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function translateFilter(filter) {
  if (!filter || typeof filter !== 'object') return {};
  const out = {};
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(cond)) {
      out.$and = cond.map(translateFilter);
      continue;
    }
    if (key === '$or' && Array.isArray(cond)) {
      out.$or = cond.map(translateFilter);
      continue;
    }
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      const sub = {};
      for (const [op, val] of Object.entries(cond)) {
        if (op === '$eqi') {
          sub.$regex = `^${escapeRegex(String(val ?? ''))}$`;
          sub.$options = 'i';
        } else if (op === '$containsi') {
          sub.$regex = escapeRegex(String(val ?? ''));
          sub.$options = 'i';
        } else {
          sub[op] = val;
        }
      }
      out[key] = sub;
    } else {
      out[key] = cond;
    }
  }
  return out;
}

function stripMongoId(doc) {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  return copy;
}

export class MongoDocumentAdapter {
  constructor({ uri, dbName = 'boond' }) {
    this.uri = uri;
    this.dbName = dbName;
    this.kind = 'mongodb_atlas';
    this.isPersistentProduction = true;
    this.client = null;
    this.db = null;
    this._txStorage = new AsyncLocalStorage();
  }

  _sessionOpts() {
    const session = this._txStorage.getStore();
    return session ? { session } : {};
  }

  async connect() {
    if (this.db) return;
    let mongodb;
    try {
      mongodb = await import('mongodb');
    } catch {
      const err = new Error(
        'MONGODB_URI is configured, but the "mongodb" package is not installed. Run: npm install mongodb'
      );
      err.code = 'MONGODB_DRIVER_MISSING';
      err.status = 503;
      throw err;
    }
    const { MongoClient } = mongodb;
    this.client = new MongoClient(this.uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
    await this.client.connect();
    this.db = this.client.db(this.dbName);
  }

  async close() {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.db = null;
    }
  }

  async ping() {
    await this.connect();
    const res = await this.db.command({ ping: 1 });
    return res?.ok === 1;
  }

  async getCollectionNames() {
    await this.connect();
    const list = await this.db.listCollections().toArray();
    return list.map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  }

  async ensureIndexes() {
    await this.connect();
    const idx = async (col, keys, opts = {}) => {
      await this.db.collection(col).createIndex(keys, opts);
    };
    await idx('users', { email: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('sessions', { token_hash: 1 }, { unique: true });
    await idx('sessions', { user_id: 1 });
    await idx('categories', { name: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('categories', { slug: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('products', { slug: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('products', { sku: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('products', { is_active: 1, is_featured: -1 });
    await idx('coupons', { code: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('orders', { order_number: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('orders', { user_id: 1, created_at: -1 });
    await idx('orders', { order_status: 1 });
    await idx('payments', { provider_order_id: 1 }, { unique: true });
    await idx('reviews', { product_id: 1, is_approved: 1 });
    await idx('cart_items', { user_id: 1, product_id: 1, variant_label: 1 }, { unique: true });
    await idx('wishlist_items', { user_id: 1, product_id: 1 }, { unique: true });
    await idx('store_settings', { key: 1 }, { unique: true });
    await idx('newsletter_subscribers', { email: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('packaging_materials', { sku: 1 }, { unique: true, collation: CI_COLLATION });
    await idx('stock_movements', { product_id: 1, id: -1 });
    await idx('audit_logs', { id: -1 });
    await idx('media_assets', { url: 1 }, { unique: true });
  }

  _mapDuplicateError(err) {
    if (err?.code === 11000) {
      const e = new Error('UNIQUE constraint violation: record already exists.');
      e.code = 'DUPLICATE_KEY';
      e.status = 409;
      return e;
    }
    return err;
  }

  async nextId(name) {
    await this.connect();
    const res = await this.db.collection('_counters').findOneAndUpdate(
      { _id: name },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after', ...this._sessionOpts() }
    );
    const doc = res?.value || res;
    return Number(doc.seq);
  }

  async syncSequence(name, minNextVal) {
    await this.connect();
    await this.db.collection('_counters').updateOne(
      { _id: name },
      { $max: { seq: Number(minNextVal || 0) } },
      { upsert: true, ...this._sessionOpts() }
    );
  }

  async find(col, filter = {}, options = {}) {
    await this.connect();
    let cursor = this.db.collection(col).find(translateFilter(filter), this._sessionOpts());
    if (options.sort) cursor = cursor.sort(options.sort);
    if (options.skip) cursor = cursor.skip(options.skip);
    if (options.limit && options.limit > 0) cursor = cursor.limit(options.limit);
    const rows = await cursor.toArray();
    return rows.map(stripMongoId);
  }

  async findOne(col, filter = {}) {
    await this.connect();
    const doc = await this.db.collection(col).findOne(translateFilter(filter), this._sessionOpts());
    return stripMongoId(doc);
  }

  async count(col, filter = {}) {
    await this.connect();
    return this.db.collection(col).countDocuments(translateFilter(filter), this._sessionOpts());
  }

  async insertOne(col, doc) {
    await this.connect();
    try {
      await this.db.collection(col).insertOne({ ...doc }, this._sessionOpts());
      return { ...doc };
    } catch (err) {
      throw this._mapDuplicateError(err);
    }
  }

  async updateOne(col, filter, update) {
    await this.connect();
    try {
      const res = await this.db.collection(col).findOneAndUpdate(
        translateFilter(filter),
        update,
        { returnDocument: 'after', ...this._sessionOpts() }
      );
      const doc = res && 'value' in res ? res.value : res;
      if (!doc) return { matched: 0, modified: 0, doc: null };
      return { matched: 1, modified: 1, doc: stripMongoId(doc) };
    } catch (err) {
      throw this._mapDuplicateError(err);
    }
  }

  async upsertOne(col, filter, doc) {
    await this.connect();
    try {
      const res = await this.db.collection(col).findOneAndUpdate(
        translateFilter(filter),
        { $set: { ...doc } },
        { upsert: true, returnDocument: 'after', ...this._sessionOpts() }
      );
      const out = res && 'value' in res ? res.value : res;
      return stripMongoId(out);
    } catch (err) {
      throw this._mapDuplicateError(err);
    }
  }

  async deleteOne(col, filter) {
    await this.connect();
    const res = await this.db.collection(col).deleteOne(translateFilter(filter), this._sessionOpts());
    return Number(res.deletedCount || 0);
  }

  async deleteMany(col, filter = {}) {
    await this.connect();
    const res = await this.db.collection(col).deleteMany(translateFilter(filter), this._sessionOpts());
    return Number(res.deletedCount || 0);
  }

  async replaceCollection(col, docs) {
    await this.connect();
    const c = this.db.collection(col);
    await c.deleteMany({}, this._sessionOpts());
    if (docs.length) await c.insertMany(docs.map((d) => ({ ...d })), this._sessionOpts());
  }

  async withTransaction(fn) {
    await this.connect();
    if (this._txStorage.getStore()) return fn();
    const session = this.client.startSession();
    try {
      let result;
      try {
        await session.withTransaction(async () => {
          result = await this._txStorage.run(session, fn);
        });
        return result;
      } catch (err) {
        // Standalone MongoDB instances don't support multi-doc transactions; surface clear error unless code 20
        if (err?.code === 20 || /Transaction numbers are only allowed/i.test(String(err?.message))) {
          return fn();
        }
        throw err;
      }
    } finally {
      await session.endSession();
    }
  }
}
