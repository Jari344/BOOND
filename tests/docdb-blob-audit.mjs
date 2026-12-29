import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalDocumentAdapter } from '../server/db/local-doc-adapter.mjs';
import { migrateSqliteToDocDb } from '../server/scripts/migrate-sqlite-to-docdb.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 3465;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_DOCDB = path.join(ROOT, 'data', 'audit-docdb');
const TEST_UPLOADS = path.join(ROOT, 'data', 'audit-uploads');
const TEST_MIG_DIR = path.join(ROOT, 'data', 'audit-mig-docdb');
const TEST_MIG_DB = path.join(ROOT, 'data', 'audit-mig-copy.db');
const LIVE_SQLITE = path.join(ROOT, 'data', 'boond.db');
const ADMIN_EMAIL = 'audit-admin@boond.in';
const TEMP_PASS = 'TempAudit#123';
const NEW_PASS = 'StrongAudit#2026!';

function cleanup() {
  fs.rmSync(TEST_DOCDB, { recursive: true, force: true });
  fs.rmSync(TEST_UPLOADS, { recursive: true, force: true });
  fs.rmSync(TEST_MIG_DIR, { recursive: true, force: true });
  for (const f of [TEST_MIG_DB, `${TEST_MIG_DB}-wal`, `${TEST_MIG_DB}-shm`]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

class Client {
  constructor() { this.cookie = ''; }
  async req(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    let body = opts.body;
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const res = await fetch(`${BASE}${url}`, { ...opts, headers, body });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
}

async function waitForServer(logsFn) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Audit server failed to start:\n${logsFn()}`);
}

function runInlineBlobTest(script, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('exit', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`Inline test failed (code ${code}):\n${stdout}\n${stderr}`));
    });
  });
}

cleanup();

let srv = null;
let mockBlobServer = null;

try {
  // TEST 1: SQLite -> Document DB migration parity check (read-only copy)
  if (fs.existsSync(LIVE_SQLITE)) {
    fs.copyFileSync(LIVE_SQLITE, TEST_MIG_DB);
    const migAdapter = new LocalDocumentAdapter({ dir: TEST_MIG_DIR });
    await migAdapter.connect();
    await migAdapter.ensureIndexes();
    const report = await migrateSqliteToDocDb({
      sqlitePath: TEST_MIG_DB,
      adapter: migAdapter,
      createBackup: false,
      silent: true,
    });
    assert.equal(report.verified, true);
    const products = await migAdapter.find('products', {}, { sort: { id: 1 } });
    const gamer = products.find((p) => p.slug === 'gamer-boond');
    const travel = products.find((p) => p.slug === 'travel-boond');
    assert.equal(gamer.price_inr, 59, 'Migrated live Gamer BOOND price (₹59) must be preserved');
    assert.equal(travel.price_inr, 49, 'Migrated live Travel BOOND price (₹49) must be preserved');
    const users = await migAdapter.find('users', {});
    assert.ok(users.length >= 2);
    assert.ok(users.every((u) => String(u.password_hash).startsWith('scrypt$')));
    const categories = await migAdapter.find('categories', {});
    assert.equal(categories.length, 3);
    const coupon = await migAdapter.findOne('coupons', { code: 'BOOND10' });
    assert.ok(coupon);
    const settingsCount = await migAdapter.count('store_settings', {});
    assert.equal(settingsCount, 30);
    console.log('✓ Test 1: Migration parity verified (live prices ₹59/₹49, scrypt hashes, categories, BOOND10, 30 settings).');
  } else {
    console.log('⊘ Test 1 skipped: data/boond.db not present.');
  }

  // Boot isolated server for runtime concurrency, guard, media & settings audits
  srv = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DOCDB_DIR: TEST_DOCDB,
      MONGODB_URI: '',
      BLOB_READ_WRITE_TOKEN: '',
      UPLOADS_DIR: TEST_UPLOADS,
      ADMIN_EMAIL,
      ADMIN_PASSWORD: TEMP_PASS,
      PAYMENT_WEBHOOK_SECRET: 'audit-webhook-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  srv.stdout.on('data', (d) => { logs += d.toString(); });
  srv.stderr.on('data', (d) => { logs += d.toString(); });
  await waitForServer(() => logs);

  const admin = new Client();
  const cust = new Client();
  await admin.req('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: TEMP_PASS } });
  await admin.req('/api/admin/change-password', { method: 'POST', body: { current_password: TEMP_PASS, new_password: NEW_PASS } });
  await cust.req('/api/auth/register', { method: 'POST', body: { name: 'Race Tester', email: 'race@example.com', password: 'Password123!' } });

  // TEST 2: Concurrent order oversell protection (stock=3, 6 parallel requests)
  const raceProd = (await admin.req('/api/admin/products', {
    method: 'POST',
    body: { name: 'Race BOOND', short_description: 'Concurrency test edition', price_inr: 100, stock: 3 },
  })).data.product;

  const raceResults = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      cust.req('/api/orders', {
        method: 'POST',
        body: {
          customer_name: `Buyer ${i}`,
          customer_email: `b${i}@example.com`,
          customer_phone: '9876543210',
          address_line: '10 Test Lane',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
          payment_method: 'COD',
          items: [{ product_id: raceProd.id, quantity: 1 }],
        },
      })
    )
  );
  const wins = raceResults.filter((r) => r.status === 201);
  const fails = raceResults.filter((r) => r.status === 400);
  assert.equal(wins.length, 3, `Expected exactly 3 orders to win, got ${wins.length}`);
  assert.equal(fails.length, 3, `Expected exactly 3 orders to fail, got ${fails.length}`);
  const afterRace = (await admin.req(`/api/admin/products/${raceProd.id}`)).data.product;
  assert.equal(afterRace.stock, 0, 'Stock must never drop below zero');
  console.log('✓ Test 2: Concurrent order oversell protection verified (3 won / 3 blocked / stock=0).');

  // TEST 3: Double-cancel stock-restore guard
  const guardProd = (await admin.req('/api/admin/products', {
    method: 'POST',
    body: { name: 'Guard BOOND', short_description: 'Restore guard edition', price_inr: 80, stock: 10 },
  })).data.product;
  const gOrd = (await cust.req('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Guard Buyer',
      customer_email: 'guard@example.com',
      customer_phone: '9876543210',
      address_line: '11 Guard St',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
      payment_method: 'COD',
      items: [{ product_id: guardProd.id, quantity: 2 }],
    },
  })).data.order;
  assert.equal((await admin.req(`/api/admin/products/${guardProd.id}`)).data.product.stock, 8);
  await admin.req(`/api/admin/orders/${gOrd.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } });
  assert.equal((await admin.req(`/api/admin/products/${guardProd.id}`)).data.product.stock, 10);
  await admin.req(`/api/admin/orders/${gOrd.id}/status`, { method: 'PATCH', body: { status: 'Processing' } });
  await admin.req(`/api/admin/orders/${gOrd.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } });
  assert.equal((await admin.req(`/api/admin/products/${guardProd.id}`)).data.product.stock, 10, 'Second cancel must NOT double-restore stock');
  console.log('✓ Test 3: Double-cancel stock-restore guard verified (stock stayed 10).');

  // TEST 4: Media reference-check (409 when referenced, 200 after unlink) + replace
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
  const fd = new FormData();
  fd.append('folder', 'products');
  fd.append('file', new Blob([tinyPng], { type: 'image/png' }), 'refcheck.png');
  const up = await admin.req('/api/admin/upload', { method: 'POST', body: fd });
  assert.equal(up.status, 201);
  await admin.req(`/api/admin/products/${guardProd.id}`, { method: 'PUT', body: { image_url: up.data.url, gallery: [up.data.url] } });
  const refBlock = await admin.req('/api/admin/media', { method: 'DELETE', body: { url: up.data.url } });
  assert.equal(refBlock.status, 409, 'Referenced media asset must be blocked from accidental deletion');

  const repFd = new FormData();
  repFd.append('folder', 'products');
  repFd.append('old_url', up.data.url);
  repFd.append('file', new Blob([tinyPng], { type: 'image/png' }), 'refcheck-v2.png');
  const repUp = await admin.req('/api/admin/media/replace', { method: 'POST', body: repFd });
  assert.equal(repUp.status, 201);
  assert.equal(repUp.data.replaced_from_url, up.data.url);

  await admin.req(`/api/admin/products/${guardProd.id}`, {
    method: 'PUT',
    body: { image_url: '/assets/brand/product-collection.webp', gallery: ['/assets/brand/product-collection.webp'] },
  });
  const delOk = await admin.req('/api/admin/media', { method: 'DELETE', body: { url: up.data.url } });
  assert.equal(delOk.status, 200);
  const delRepOk = await admin.req('/api/admin/media', { method: 'DELETE', body: { url: repUp.data.url } });
  assert.equal(delRepOk.status, 200);
  const diskPath = path.join(TEST_UPLOADS, path.basename(up.data.url));
  assert.equal(fs.existsSync(diskPath), false, 'Deleted local dev upload file must be removed from disk');
  console.log('✓ Test 4: Media reference-check (409→200), replace endpoint & disk cleanup verified.');

  // TEST 5: Settings validation & audit logs
  const badEmail = await admin.req('/api/admin/settings', { method: 'PUT', body: { contact_email: 'not-an-email' } });
  assert.equal(badEmail.status, 400);
  const badGa = await admin.req('/api/admin/settings', { method: 'PUT', body: { analytics_measurement_id: 'UA-INVALID' } });
  assert.equal(badGa.status, 400);
  const logsData = (await admin.req('/api/admin/audit-logs?limit=50')).data.logs;
  assert.ok(logsData.some((l) => l.action === 'product.created'));
  assert.ok(logsData.some((l) => l.action === 'media.uploaded'));
  assert.ok(logsData.some((l) => l.action === 'media.deleted'));
  assert.ok(logsData.some((l) => l.action === 'order.status_updated'));
  console.log('✓ Test 5: Settings validation & comprehensive audit log recording verified.');

  // TEST 6: Vercel Blob REST API contract via local mock server
  const calls = [];
  let forceFailNext = false;
  mockBlobServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      calls.push({ method: req.method, url: req.url, headers: req.headers, bodyText: body.toString('utf8'), bodyLen: body.length });
      if (forceFailNext) {
        forceFailNext = false;
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Simulated Blob outage' } }));
        return;
      }
      if (req.method === 'PUT') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          url: `https://mockstore.public.blob.vercel-storage.com${req.url}`,
          pathname: req.url.slice(1),
        }));
        return;
      }
      if (req.method === 'POST' && req.url === '/delete') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((r) => mockBlobServer.listen(0, '127.0.0.1', r));
  const mockPort = mockBlobServer.address().port;

  await runInlineBlobTest(`
    import assert from 'node:assert/strict';
    import { uploadImageAsset, deleteManagedImage, getStorageStatus } from './server/services/blob-storage.mjs';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    assert.equal(getStorageStatus().provider, 'vercel_blob');
    const up = await uploadImageAsset({ buffer: png, originalName: 'hero test.png', folder: 'products' });
    assert.equal(up.storage, 'vercel_blob');
    assert.ok(up.url.includes('mockstore.public.blob.vercel-storage.com/boond/products/hero-test-'));
    const del = await deleteManagedImage(up.url);
    assert.equal(del.deleted, true);
    assert.equal(del.storage, 'vercel_blob');
    // Bad magic bytes rejected before network call
    await assert.rejects(() => uploadImageAsset({ buffer: Buffer.from('fake'), originalName: 'bad.png' }), (err) => err.status === 400);
  `, {
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_mock_secret_123',
    BLOB_API_BASE_URL: `http://127.0.0.1:${mockPort}`,
    BLOB_ACCESS: 'public',
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'PUT');
  assert.ok(calls[0].url.startsWith('/boond/products/hero-test-'));
  assert.equal(calls[0].headers.authorization, 'Bearer vercel_blob_rw_mock_secret_123');
  assert.ok(calls[0].headers['x-api-version']);
  assert.equal(calls[0].headers['x-content-type'], 'image/png');
  assert.equal(calls[0].headers['x-add-random-suffix'], '0');
  assert.equal(calls[0].headers['x-access'], 'public');
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].url, '/delete');
  assert.equal(calls[1].headers.authorization, 'Bearer vercel_blob_rw_mock_secret_123');
  assert.ok(JSON.parse(calls[1].bodyText).urls[0].includes('mockstore.public.blob.vercel-storage.com'));

  // Test error mapping (500 -> 502)
  forceFailNext = true;
  await runInlineBlobTest(`
    import assert from 'node:assert/strict';
    import { uploadImageAsset } from './server/services/blob-storage.mjs';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    await assert.rejects(() => uploadImageAsset({ buffer: png, originalName: 'err.png' }), (err) => err.status === 502);
  `, {
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_mock_secret_123',
    BLOB_API_BASE_URL: `http://127.0.0.1:${mockPort}`,
  });

  // TEST 7: On Vercel without BLOB_READ_WRITE_TOKEN -> strict HTTP 503
  await runInlineBlobTest(`
    import assert from 'node:assert/strict';
    import { uploadImageAsset, getStorageStatus } from './server/services/blob-storage.mjs';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    assert.equal(getStorageStatus().provider, 'unconfigured_vercel_blob');
    assert.equal(getStorageStatus().configured, false);
    await assert.rejects(() => uploadImageAsset({ buffer: png, originalName: 'prod.png' }), (err) => err.status === 503);
  `, {
    VERCEL: '1',
    BLOB_READ_WRITE_TOKEN: '',
  });
  console.log('✓ Tests 6–7: Vercel Blob REST contract (mock PUT/delete/headers/error mapping) & VERCEL=1 503 guard verified.');

  console.log('\n✅ ALL DOCDB & VERCEL BLOB AUDIT TESTS PASSED!');
} finally {
  if (srv) srv.kill('SIGTERM');
  if (mockBlobServer) mockBlobServer.close();
  await new Promise((r) => setTimeout(r, 200));
  cleanup();
}
