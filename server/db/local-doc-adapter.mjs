/**
 * BOOND Local Transactional Document Database Adapter
 * ---------------------------------------------------
 * File-backed document collections stored under DOCDB_DIR (NOT in Vercel Blob, NOT SQL).
 * Intended for local development, offline verification, and zero-config testing.
 * For multi-instance production (e.g. Vercel Serverless), set MONGODB_URI to use MongoDB Atlas.
 *
 * Guarantees:
 * - Serialized exclusive write queue (async mutex) preventing lost updates inside the process
 * - Atomic durability: write temp file -> fsync -> rename over collection file
 * - Transaction snapshot & full rollback on error
 * - Enforced unique indexes (including case-insensitive uniqueness)
 * - Auto-increment integer sequences matching legacy IDs
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

function clone(val) {
  return val === undefined ? undefined : structuredClone(val);
}

function getPathValue(obj, key) {
  if (!key.includes('.')) return obj?.[key];
  const parts = key.split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function setPathValue(obj, key, value) {
  if (!key.includes('.')) {
    obj[key] = value;
    return;
  }
  const parts = key.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function deletePathValue(obj, key) {
  if (!key.includes('.')) {
    delete obj[key];
    return;
  }
  const parts = key.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur == null) return;
    cur = cur[parts[i]];
  }
  if (cur && typeof cur === 'object') delete cur[parts[parts.length - 1]];
}

export function matchesFilter(doc, filter) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and') {
      if (!Array.isArray(cond) || !cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$or') {
      if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = getPathValue(doc, key);
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      for (const [op, expected] of Object.entries(cond)) {
        if (op === '$eq' && val !== expected) return false;
        if (op === '$ne' && val === expected) return false;
        if (op === '$eqi') {
          if (String(val ?? '').toLowerCase() !== String(expected ?? '').toLowerCase()) return false;
        }
        if (op === '$containsi') {
          if (!String(val ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase())) return false;
        }
        if (op === '$in' && (!Array.isArray(expected) || !expected.includes(val))) return false;
        if (op === '$nin' && Array.isArray(expected) && expected.includes(val)) return false;
        if (op === '$gt' && !(val > expected)) return false;
        if (op === '$gte' && !(val >= expected)) return false;
        if (op === '$lt' && !(val < expected)) return false;
        if (op === '$lte' && !(val <= expected)) return false;
        if (op === '$exists') {
          const exists = val !== undefined;
          if (Boolean(expected) !== exists) return false;
        }
      }
    } else if (cond === null) {
      if (val !== null && val !== undefined) return false;
    } else {
      if (val !== cond) return false;
    }
  }
  return true;
}

function sortDocs(docs, sort) {
  if (!sort || typeof sort !== 'object') return docs;
  const entries = Object.entries(sort);
  if (!entries.length) return docs;
  return [...docs].sort((a, b) => {
    for (const [key, dirRaw] of entries) {
      const dir = dirRaw === -1 || dirRaw === 'desc' ? -1 : 1;
      const av = getPathValue(a, key);
      const bv = getPathValue(b, key);
      if (av === bv) continue;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      if (typeof av === 'boolean' && typeof bv === 'boolean') return (Number(av) - Number(bv)) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    }
    return 0;
  });
}

function applyUpdate(doc, update) {
  let changed = false;
  if (update.$set) {
    for (const [k, v] of Object.entries(update.$set)) {
      setPathValue(doc, k, clone(v));
      changed = true;
    }
  }
  if (update.$inc) {
    for (const [k, delta] of Object.entries(update.$inc)) {
      const cur = Number(getPathValue(doc, k) ?? 0);
      setPathValue(doc, k, cur + Number(delta));
      changed = true;
    }
  }
  if (update.$unset) {
    for (const k of Object.keys(update.$unset)) {
      deletePathValue(doc, k);
      changed = true;
    }
  }
  return changed;
}

async function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  const fh = await fsp.open(tmpPath, 'w', 0o600);
  try {
    await fh.writeFile(payload, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fsp.rename(tmpPath, filePath);
}

export class LocalDocumentAdapter {
  constructor({ dir }) {
    this.dir = path.resolve(dir);
    this.kind = 'local_docdb';
    this.isPersistentProduction = false;
    this.collections = new Map();
    this.uniqueIndexes = new Map(); // col -> [{ fields: string[], ci?: boolean }]
    this.counters = {};
    this._connected = false;
    this._queue = Promise.resolve();
    this._txDepth = 0;
    this._txSnapshots = null;
    this._txDirty = null;
    this._txCountersSnap = null;
    this._txCountersDirty = false;
  }

  _colPath(name) {
    const safe = String(name).replace(/[^a-z0-9_-]/gi, '');
    return path.join(this.dir, `${safe}.json`);
  }

  _countersPath() {
    return path.join(this.dir, '_counters.json');
  }

  async _withLock(fn) {
    if (this._txDepth > 0) return fn();
    let release;
    const next = new Promise((res) => { release = res; });
    const prev = this._queue;
    this._queue = prev.then(() => next, () => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async connect() {
    if (this._connected) return;
    await fsp.mkdir(this.dir, { recursive: true });
    const entries = await fsp.readdir(this.dir);
    for (const file of entries) {
      if (!file.endsWith('.json') || file.endsWith('.tmp')) continue;
      const base = file.slice(0, -5);
      const raw = await fsp.readFile(path.join(this.dir, file), 'utf8');
      if (base === '_counters') {
        try {
          this.counters = JSON.parse(raw) || {};
        } catch {
          this.counters = {};
        }
      } else {
        try {
          const parsed = JSON.parse(raw);
          this.collections.set(base, Array.isArray(parsed) ? parsed : []);
        } catch {
          throw new Error(`Corrupted collection file detected: ${file}. Refusing to overwrite data.`);
        }
      }
    }
    this._connected = true;
  }

  async close() {
    this._connected = false;
  }

  async ping() {
    await this.connect();
    return fs.existsSync(this.dir);
  }

  async getCollectionNames() {
    await this.connect();
    return [...this.collections.keys()].sort();
  }

  registerUniqueIndex(col, fields, { caseInsensitive = false } = {}) {
    if (!this.uniqueIndexes.has(col)) this.uniqueIndexes.set(col, []);
    const list = this.uniqueIndexes.get(col);
    const sig = fields.join('|') + (caseInsensitive ? ':ci' : '');
    if (!list.some((x) => x.sig === sig)) {
      list.push({ fields, caseInsensitive, sig });
    }
  }

  async ensureIndexes() {
    await this.connect();
    this.registerUniqueIndex('users', ['email'], { caseInsensitive: true });
    this.registerUniqueIndex('sessions', ['token_hash']);
    this.registerUniqueIndex('categories', ['name'], { caseInsensitive: true });
    this.registerUniqueIndex('categories', ['slug'], { caseInsensitive: true });
    this.registerUniqueIndex('products', ['slug'], { caseInsensitive: true });
    this.registerUniqueIndex('products', ['sku'], { caseInsensitive: true });
    this.registerUniqueIndex('coupons', ['code'], { caseInsensitive: true });
    this.registerUniqueIndex('orders', ['order_number'], { caseInsensitive: true });
    this.registerUniqueIndex('payments', ['provider_order_id']);
    this.registerUniqueIndex('cart_items', ['user_id', 'product_id', 'variant_label']);
    this.registerUniqueIndex('wishlist_items', ['user_id', 'product_id']);
    this.registerUniqueIndex('store_settings', ['key']);
    this.registerUniqueIndex('newsletter_subscribers', ['email'], { caseInsensitive: true });
    this.registerUniqueIndex('packaging_materials', ['sku'], { caseInsensitive: true });
  }

  _getDocs(col) {
    if (!this.collections.has(col)) this.collections.set(col, []);
    return this.collections.get(col);
  }

  _snapshotIfTx(col) {
    if (this._txDepth > 0 && this._txSnapshots && !this._txSnapshots.has(col)) {
      this._txSnapshots.set(col, clone(this._getDocs(col)));
    }
    if (this._txDepth > 0 && this._txDirty) {
      this._txDirty.add(col);
    }
  }

  async _flushCollection(col) {
    if (this._txDepth > 0) return;
    await atomicWriteJson(this._colPath(col), this._getDocs(col));
  }

  async _flushCounters() {
    if (this._txDepth > 0) {
      this._txCountersDirty = true;
      return;
    }
    await atomicWriteJson(this._countersPath(), this.counters);
  }

  _assertUnique(col, candidate, excludeRef = null) {
    const indexes = this.uniqueIndexes.get(col) || [];
    const docs = this._getDocs(col);
    for (const idx of indexes) {
      const vals = idx.fields.map((f) => {
        const raw = getPathValue(candidate, f);
        if (raw === undefined || raw === null) return null;
        return idx.caseInsensitive ? String(raw).toLowerCase() : raw;
      });
      if (vals.every((v) => v === null)) continue;
      for (const existing of docs) {
        if (existing === excludeRef) continue;
        const match = idx.fields.every((f, i) => {
          const ev = getPathValue(existing, f);
          const normEv = ev === undefined || ev === null ? null : (idx.caseInsensitive ? String(ev).toLowerCase() : ev);
          return normEv === vals[i];
        });
        if (match) {
          const err = new Error(`UNIQUE constraint violation on ${col}(${idx.fields.join(', ')})`);
          err.code = 'DUPLICATE_KEY';
          err.status = 409;
          throw err;
        }
      }
    }
  }

  async nextId(name) {
    await this.connect();
    return this._withLock(async () => {
      if (this._txDepth > 0 && this._txCountersSnap === null) {
        this._txCountersSnap = clone(this.counters);
      }
      const next = Number(this.counters[name] || 0) + 1;
      this.counters[name] = next;
      await this._flushCounters();
      return next;
    });
  }

  async syncSequence(name, minNextVal) {
    await this.connect();
    return this._withLock(async () => {
      const cur = Number(this.counters[name] || 0);
      const target = Math.max(cur, Number(minNextVal || 0));
      if (target !== cur) {
        if (this._txDepth > 0 && this._txCountersSnap === null) {
          this._txCountersSnap = clone(this.counters);
        }
        this.counters[name] = target;
        await this._flushCounters();
      }
    });
  }

  async find(col, filter = {}, options = {}) {
    await this.connect();
    const docs = this._getDocs(col);
    let out = docs.filter((d) => matchesFilter(d, filter));
    if (options.sort) out = sortDocs(out, options.sort);
    if (options.skip) out = out.slice(options.skip);
    if (options.limit && options.limit > 0) out = out.slice(0, options.limit);
    return out.map(clone);
  }

  async findOne(col, filter = {}) {
    await this.connect();
    const hit = this._getDocs(col).find((d) => matchesFilter(d, filter));
    return hit ? clone(hit) : null;
  }

  async count(col, filter = {}) {
    await this.connect();
    return this._getDocs(col).reduce((acc, d) => acc + (matchesFilter(d, filter) ? 1 : 0), 0);
  }

  async insertOne(col, doc) {
    await this.connect();
    return this._withLock(async () => {
      const copy = clone(doc);
      this._assertUnique(col, copy);
      this._snapshotIfTx(col);
      this._getDocs(col).push(copy);
      await this._flushCollection(col);
      return clone(copy);
    });
  }

  async updateOne(col, filter, update) {
    await this.connect();
    return this._withLock(async () => {
      const docs = this._getDocs(col);
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) return { matched: 0, modified: 0, doc: null };
      const existing = docs[idx];
      const next = clone(existing);
      const changed = applyUpdate(next, update);
      this._assertUnique(col, next, existing);
      this._snapshotIfTx(col);
      docs[idx] = next;
      if (changed) await this._flushCollection(col);
      return { matched: 1, modified: changed ? 1 : 0, doc: clone(next) };
    });
  }

  async upsertOne(col, filter, doc) {
    await this.connect();
    return this._withLock(async () => {
      const docs = this._getDocs(col);
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx >= 0) {
        const existing = docs[idx];
        const next = { ...clone(existing), ...clone(doc) };
        this._assertUnique(col, next, existing);
        this._snapshotIfTx(col);
        docs[idx] = next;
        await this._flushCollection(col);
        return clone(next);
      }
      const copy = clone(doc);
      this._assertUnique(col, copy);
      this._snapshotIfTx(col);
      docs.push(copy);
      await this._flushCollection(col);
      return clone(copy);
    });
  }

  async deleteOne(col, filter) {
    await this.connect();
    return this._withLock(async () => {
      const docs = this._getDocs(col);
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) return 0;
      this._snapshotIfTx(col);
      docs.splice(idx, 1);
      await this._flushCollection(col);
      return 1;
    });
  }

  async deleteMany(col, filter = {}) {
    await this.connect();
    return this._withLock(async () => {
      const docs = this._getDocs(col);
      const kept = docs.filter((d) => !matchesFilter(d, filter));
      const deleted = docs.length - kept.length;
      if (deleted > 0) {
        this._snapshotIfTx(col);
        this.collections.set(col, kept);
        await this._flushCollection(col);
      }
      return deleted;
    });
  }

  async replaceCollection(col, docs) {
    await this.connect();
    return this._withLock(async () => {
      this._snapshotIfTx(col);
      this.collections.set(col, docs.map(clone));
      await this._flushCollection(col);
    });
  }

  async withTransaction(fn) {
    await this.connect();
    if (this._txDepth > 0) {
      this._txDepth += 1;
      try {
        return await fn();
      } finally {
        this._txDepth -= 1;
      }
    }
    return this._withLock(async () => {
      this._txDepth = 1;
      this._txSnapshots = new Map();
      this._txDirty = new Set();
      this._txCountersSnap = null;
      this._txCountersDirty = false;
      try {
        const result = await fn();
        for (const col of this._txDirty) {
          await atomicWriteJson(this._colPath(col), this._getDocs(col));
        }
        if (this._txCountersDirty) {
          await atomicWriteJson(this._countersPath(), this.counters);
        }
        return result;
      } catch (err) {
        for (const [col, snap] of this._txSnapshots.entries()) {
          this.collections.set(col, snap);
        }
        if (this._txCountersSnap !== null) {
          this.counters = this._txCountersSnap;
        }
        throw err;
      } finally {
        this._txDepth = 0;
        this._txSnapshots = null;
        this._txDirty = null;
        this._txCountersSnap = null;
        this._txCountersDirty = false;
      }
    });
  }
}
