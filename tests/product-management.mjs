import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 3461;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_DOCDB = path.join(ROOT, 'data', 'pm-docdb');
const TEST_UPLOADS = path.join(ROOT, 'data', 'pm-uploads');
const ADMIN_EMAIL = 'pm-admin@boond.in';
const TEMP_PASS = 'TempPm#123';
const NEW_PASS = 'StrongPm#2026!';

function cleanupFiles() {
  fs.rmSync(TEST_DOCDB, { recursive: true, force: true });
  fs.rmSync(TEST_UPLOADS, { recursive: true, force: true });
}

function startServer() {
  const child = spawn(process.execPath, ['server/index.mjs'], {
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
      PAYMENT_WEBHOOK_SECRET: 'pm-test-webhook-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => { logs += d.toString(); });
  child.stderr.on('data', (d) => { logs += d.toString(); });
  return { child, getLogs: () => logs };
}

async function waitForServer(getLogs) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server failed to boot:\n${getLogs()}`);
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
    return { status: res.status, data };
  }
}

cleanupFiles();
let srv = startServer();

try {
  await waitForServer(srv.getLogs);

  const anon = new Client();
  const cust = new Client();
  const admin = new Client();

  // Auth & RBAC verification
  assert.equal((await anon.req('/api/admin/products/1')).status, 401);
  await cust.req('/api/auth/register', { method: 'POST', body: { name: 'Tester', email: 't@example.com', password: 'Password123!' } });
  assert.equal((await cust.req('/api/admin/products/1')).status, 403);
  assert.equal((await cust.req('/api/admin/products/1/stock', { method: 'POST', body: { mode: 'restock', quantity: 5 } })).status, 403);
  assert.equal((await cust.req('/api/admin/products/1/restore', { method: 'POST' })).status, 403);
  assert.equal((await cust.req('/api/admin/products/1/stock-movements')).status, 403);

  await admin.req('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: TEMP_PASS } });
  await admin.req('/api/admin/change-password', { method: 'POST', body: { current_password: TEMP_PASS, new_password: NEW_PASS } });
  console.log('✓ Server-side RBAC verified across all product endpoints.');

  const cats = (await admin.req('/api/admin/categories')).data.categories;
  const cat1 = cats[0];
  const cat2 = cats[1];

  // Upload three real test images via multipart FormData
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
  const fd1 = new FormData();
  fd1.append('file', new Blob([tinyPng], { type: 'image/png' }), 'primary.png');
  const up1 = await admin.req('/api/admin/upload', { method: 'POST', body: fd1 });
  assert.equal(up1.status, 201);

  const fd2 = new FormData();
  fd2.append('file', new Blob([tinyPng], { type: 'image/png' }), 'alt.png');
  const up2 = await admin.req('/api/admin/upload', { method: 'POST', body: fd2 });
  assert.equal(up2.status, 201);

  const fd3 = new FormData();
  fd3.append('file', new Blob([tinyPng], { type: 'image/png' }), 'third.png');
  const up3 = await admin.req('/api/admin/upload', { method: 'POST', body: fd3 });
  assert.equal(up3.status, 201);

  // TEST 1: Create new product (auto-generated slug & SKU + all fields)
  const badCreate = await admin.req('/api/admin/products', { method: 'POST', body: { name: 'X', short_description: '', price_inr: -5 } });
  assert.equal(badCreate.status, 400);
  assert.ok(badCreate.data.details?.fields?.name);
  assert.ok(badCreate.data.details?.fields?.short_description);
  assert.ok(badCreate.data.details?.fields?.price_inr);

  const created = await admin.req('/api/admin/products', {
    method: 'POST',
    body: {
      name: 'Cloud BOOND',
      category_id: cat1.id,
      shape_style: 'Fluffy Cloud',
      tagline: 'Light As Air, Clean Everywhere!',
      short_description: 'Ultra-light cloud shaped pocket paper soap.',
      description: 'Full description for Cloud BOOND edition.',
      price_inr: 99,
      compare_at_price_inr: 120,
      stock: 40,
      low_stock_threshold: 10,
      sheet_count: 60,
      weight_grams: 20,
      dimensions: '7 × 5 × 0.8 cm',
      packaging_info: 'Moisture-resistant cloud sleeve',
      usage_notes: 'Take one sheet with dry hands.',
      image_url: up1.data.url,
      gallery: [up1.data.url, up2.data.url],
      specifications: [{ label: 'Fragrance', value: 'Fresh Cotton' }],
      variants: [{ label: 'Single (60 Sheets)', price_inr: 99 }],
      seo_title: 'Cloud BOOND Pocket Soap — Buy Online',
      seo_description: 'Shop Cloud BOOND 60-sheet pocket paper soap in India.',
      is_featured: true,
      is_active: true,
    },
  });
  assert.equal(created.status, 201);
  const pid = created.data.product.id;
  assert.equal(created.data.product.slug, 'cloud-boond');
  assert.ok(created.data.product.sku.startsWith('BND-'));
  assert.equal(created.data.product.sheet_count, 60);
  assert.equal(created.data.product.gallery.length, 2);
  console.log('✓ Test 1: Product created with auto slug/SKU, validation & multi-image gallery.');

  // TEST 2–7: Fetch fresh via GET /api/admin/products/:id & edit every single field!
  const fresh = await admin.req(`/api/admin/products/${pid}`);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.data.stock_movements.length, 1);

  // Invalid edit MUST fail loudly with 400 (never silently ignore!)
  const badEdit = await admin.req(`/api/admin/products/${pid}`, { method: 'PUT', body: { price_inr: -25 } });
  assert.equal(badEdit.status, 400);
  assert.ok(badEdit.data.details?.fields?.price_inr);

  const edited = await admin.req(`/api/admin/products/${pid}`, {
    method: 'PUT',
    body: {
      name: 'Cloud BOOND Pro',
      slug: 'cloud-boond-pro',
      price_inr: 110,
      compare_at_price_inr: 140,
      short_description: 'Updated cloud short desc.',
      description: 'Updated full cloud description with new scent.',
      tagline: 'Pure Cloud Freshness!',
      category_id: cat2.id,
      shape_style: 'Storm Cloud',
      sheet_count: 75,
      low_stock_threshold: 0,
      image_url: up3.data.url,
      gallery: [up3.data.url, up2.data.url, up1.data.url],
      cutout_url: up2.data.url,
      packaging_info: 'Upgraded matte cloud box',
      seo_title: 'Cloud BOOND Pro — Updated SEO Title',
      seo_description: 'Updated SEO meta description for Cloud BOOND Pro.',
    },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.product.name, 'Cloud BOOND Pro');
  assert.equal(edited.data.product.slug, 'cloud-boond-pro');
  assert.equal(edited.data.product.price_inr, 110);
  assert.equal(edited.data.product.compare_at_price_inr, 140);
  assert.equal(edited.data.product.sale_price_inr, 110);
  assert.equal(edited.data.product.is_on_sale, true);
  assert.equal(edited.data.product.low_stock_threshold, 0, 'Threshold 0 must NOT revert to 15');
  assert.deepEqual(edited.data.product.gallery, [up3.data.url, up2.data.url, up1.data.url], 'Gallery reorder must persist');
  assert.equal(edited.data.product.cutout_url, up2.data.url);
  assert.equal(edited.data.product.category_id, cat2.id);
  console.log('✓ Tests 2–7: All editable fields, primary image swap, cutout, category & threshold=0 updated.');

  // Stock operations: Restock (+10), Adjust (-5), Out of Stock, Restore Stock (20)
  const restock = await admin.req(`/api/admin/products/${pid}/stock`, { method: 'POST', body: { mode: 'restock', quantity: 10, note: 'Batch A' } });
  assert.equal(restock.data.product.stock, 50);
  const adj = await admin.req(`/api/admin/products/${pid}/stock`, { method: 'POST', body: { mode: 'adjust', delta: -5, note: 'Damaged check' } });
  assert.equal(adj.data.product.stock, 45);
  const oos = await admin.req(`/api/admin/products/${pid}/stock`, { method: 'POST', body: { mode: 'out_of_stock' } });
  assert.equal(oos.data.product.stock, 0);
  const setBack = await admin.req(`/api/admin/products/${pid}/stock`, { method: 'POST', body: { mode: 'set', stock: 12, low_stock_threshold: 5, note: 'Ready to sell' } });
  assert.equal(setBack.data.product.stock, 12);
  assert.ok(setBack.data.movements.length >= 5);

  // Overselling prevention via server-side order check
  const oversell = await cust.req('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Buyer One', customer_email: 'b@example.com', customer_phone: '9876543210',
      address_line: '12 Main St', city: 'Jaipur', state: 'Rajasthan', pincode: '302001',
      payment_method: 'COD',
      items: [{ product_id: pid, quantity: 99 }],
    },
  });
  assert.equal(oversell.status, 400);

  // Valid order decrements stock & logs movement
  const validOrd = await cust.req('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Buyer One', customer_email: 'b@example.com', customer_phone: '9876543210',
      address_line: '12 Main St', city: 'Jaipur', state: 'Rajasthan', pincode: '302001',
      payment_method: 'COD',
      items: [{ product_id: pid, quantity: 3 }],
    },
  });
  assert.equal(validOrd.status, 201);
  const afterOrd = (await admin.req(`/api/admin/products/${pid}/stock-movements`)).data;
  assert.equal(afterOrd.product.stock, 9);
  assert.equal(afterOrd.movements[0].reason, 'order_sale');
  assert.equal(afterOrd.movements[0].delta, -3);

  // TEST 8: Disable product -> hidden from public shop & PDP
  const disabled = await admin.req(`/api/admin/products/${pid}`, { method: 'PUT', body: { is_active: false } });
  assert.equal(disabled.status, 200);
  assert.equal((await anon.req('/api/products/cloud-boond-pro')).status, 404);
  assert.ok(!(await anon.req('/api/products')).data.products.some((p) => p.id === pid));

  // TEST 9: Delete product linked to an existing order -> safely ARCHIVED & order intact!
  const archRes = await admin.req(`/api/admin/products/${pid}`, { method: 'DELETE' });
  assert.equal(archRes.status, 200);
  assert.equal(archRes.data.archived, true);
  const orderAfter = (await admin.req(`/api/admin/orders/${validOrd.data.order.id}`)).data.order;
  assert.equal(orderAfter.items.length, 1);
  assert.equal(orderAfter.items[0].product_id, pid, 'Order item FK must remain intact after safe archive!');
  console.log('✓ Tests 8–9: Disable hides from shop; deleting ordered product safely archives without hurting orders.');

  // Restore product so we can verify persistence & live SEO after restart
  const restored = await admin.req(`/api/admin/products/${pid}/restore`, { method: 'POST' });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.product.is_archived, false);
  assert.equal(restored.data.product.is_active, true);

  // Create & permanently delete an unordered temp product
  const temp = await admin.req('/api/admin/products', {
    method: 'POST',
    body: { name: 'Temp Delete Me', short_description: 'Disposable test', price_inr: 50, stock: 5 },
  });
  const permDel = await admin.req(`/api/admin/products/${temp.data.product.id}`, { method: 'DELETE' });
  assert.equal(permDel.status, 200);
  assert.equal(permDel.data.deleted, true);

  // TEST 10: HARD RESTART SERVER & VERIFY PERSISTENCE IN DOCUMENT DB
  srv.child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  srv = startServer();
  await waitForServer(srv.getLogs);

  // TESTS 11–12: Public shop, PDP, SEO HTML & Order History after restart!
  const pubList = (await anon.req(`/api/products?category=${encodeURIComponent(cat2.slug)}`)).data.products;
  const liveProd = pubList.find((p) => p.slug === 'cloud-boond-pro');
  assert.ok(liveProd, 'Edited product must persist under new category after server restart!');
  assert.equal(liveProd.name, 'Cloud BOOND Pro');
  assert.equal(liveProd.price_inr, 110);
  assert.equal(liveProd.stock, 9);
  assert.equal(liveProd.image_url, up3.data.url);
  assert.deepEqual(liveProd.gallery, [up3.data.url, up2.data.url, up1.data.url], 'Reordered gallery must persist after hard restart');
  assert.equal(liveProd.availability, 'in_stock');
  assert.equal(liveProd.tagline, 'Pure Cloud Freshness!');

  const seoHtml = (await anon.req('/products/cloud-boond-pro')).data;
  assert.ok(seoHtml.includes('Cloud BOOND Pro — Updated SEO Title'));
  assert.ok(seoHtml.includes('Updated SEO meta description for Cloud BOOND Pro.'));

  const adm2 = new Client();
  await adm2.req('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: NEW_PASS } });
  const orderPersisted = (await adm2.req(`/api/admin/orders/${validOrd.data.order.id}`)).data.order;
  assert.equal(orderPersisted.items[0].product_name, 'Cloud BOOND Pro');
  console.log('✓ Tests 10–12: Hard restart persistence, public shop/SEO reflection & intact order history verified!');

  console.log('\n✅ ALL 12 PRODUCT MANAGEMENT TESTS PASSED!');
} finally {
  srv.child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 200));
  cleanupFiles();
}
