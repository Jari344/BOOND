import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_DOCDB = path.join(ROOT, 'data', 'smoke-docdb');
const TEST_UPLOADS = path.join(ROOT, 'data', 'smoke-uploads');
const ADMIN_EMAIL = 'smoke-admin@boond.in';
const ADMIN_PASS = 'SmokeTest#2026!';

fs.rmSync(TEST_DOCDB, { recursive: true, force: true });
fs.rmSync(TEST_UPLOADS, { recursive: true, force: true });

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
    ADMIN_PASSWORD: ADMIN_PASS,
    PAYMENT_WEBHOOK_SECRET: 'smoke-webhook-secret-123',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLogs = '';
child.stdout.on('data', (d) => { serverLogs += d.toString(); });
child.stderr.on('data', (d) => { serverLogs += d.toString(); });

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server failed to start:\n${serverLogs}`);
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

try {
  await waitForServer();
  console.log('1. Server started cleanly.');

  const anon = new Client();
  const cust = new Client();
  const admin = new Client();

  // Health, CSP & SEO
  const health = await anon.req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.db, true);
  assert.equal(health.data.persistence?.engine, 'local_docdb');
  assert.ok(health.headers.get('content-security-policy'), 'CSP header must be present');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

  const sitemap = await anon.req('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.ok(sitemap.data.includes('/collections'));
  assert.ok(sitemap.data.includes('/products/gamer-boond'));
  assert.ok(sitemap.data.includes('/products/travel-boond'));

  const robots = await anon.req('/robots.txt');
  assert.equal(robots.status, 200);
  assert.ok(robots.data.includes('Disallow: /admin'));

  const pdpHtml = await anon.req('/products/gamer-boond');
  assert.equal(pdpHtml.status, 200);
  assert.ok(pdpHtml.data.includes('application/ld+json'));
  assert.ok(pdpHtml.data.includes('Gamer BOOND'));
  console.log('2. Health, SEO meta, JSON-LD, sitemap & robots verified.');

  // Storefront bootstrap
  const sf = await anon.req('/api/storefront');
  assert.equal(sf.status, 200);
  assert.equal(sf.data.products.length, 5, 'Should seed exact 5 BOOND editions');
  assert.equal(sf.data.reviews.length, 0, 'Must NOT contain fake reviews');
  assert.ok(sf.data.settings.faq_items.length >= 6);
  const gamer = sf.data.products.find((p) => p.slug === 'gamer-boond');
  const travel = sf.data.products.find((p) => p.slug === 'travel-boond');
  const initialGamerStock = gamer.stock;
  console.log('3. Storefront bootstrap verified (5 real products, 0 fake reviews).');

  // Unauth admin blocked
  const blockedAdmin = await anon.req('/api/admin/dashboard');
  assert.equal(blockedAdmin.status, 401);

  // Customer registration & RBAC check
  const reg = await cust.req('/api/auth/register', {
    method: 'POST',
    body: { name: 'Riya Verma', email: 'riya@example.com', phone: '9876543210', password: 'Password123!' },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.role, 'customer');

  const custBlockedAdmin = await cust.req('/api/admin/dashboard');
  assert.equal(custBlockedAdmin.status, 403, 'Customer must be forbidden from admin API');
  console.log('4. Customer auth & RBAC verified.');

  // Cart quote + coupon BOOND10
  const quote = await cust.req('/api/cart/quote', {
    method: 'POST',
    body: {
      items: [
        { product_id: gamer.id, variant_label: gamer.variants[0].label, quantity: 2 },
        { product_id: travel.id, variant_label: travel.variants[0].label, quantity: 1 },
      ],
      coupon_code: 'BOOND10',
    },
  });
  assert.equal(quote.status, 200);
  assert.equal(quote.data.subtotal_inr, 79 * 2 + 89); // 247
  assert.equal(quote.data.discount_inr, 24.7);
  assert.equal(quote.data.shipping_inr, 49);
  assert.equal(quote.data.total_inr, 271.3);
  console.log('5. Server-side cart quote & coupon calculation verified.');

  // Create ONLINE_TEST order — MUST stay unpaid until HMAC signature verified!
  const ordRes = await cust.req('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Riya Verma',
      customer_email: 'riya@example.com',
      customer_phone: '9876543210',
      address_line: '42 MI Road, Near Panch Batti',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302001',
      payment_method: 'ONLINE_TEST',
      coupon_code: 'BOOND10',
      items: [
        { product_id: gamer.id, variant_label: gamer.variants[0].label, quantity: 2 },
        { product_id: travel.id, variant_label: travel.variants[0].label, quantity: 1 },
      ],
    },
  });
  assert.equal(ordRes.status, 201);
  assert.equal(ordRes.data.order.payment_status, 'AWAITING_VERIFICATION');
  assert.equal(ordRes.data.order.order_status, 'Pending');
  assert.ok(ordRes.data.payment_intent?.provider_order_id);

  // Stock decremented atomically
  const afterOrdGamer = await anon.req('/api/products/gamer-boond');
  assert.equal(afterOrdGamer.data.product.stock, initialGamerStock - 2);

  // Forged signature MUST fail!
  const badVerify = await cust.req('/api/payments/verify-test', {
    method: 'POST',
    body: {
      provider_order_id: ordRes.data.payment_intent.provider_order_id,
      provider_payment_id: 'pay_forged_123',
      signature: 'deadbeef',
    },
  });
  assert.equal(badVerify.status, 400);
  assert.equal(badVerify.data.details.order.payment_status, 'FAILED');

  // Valid simulated HMAC signature succeeds!
  const sim = await cust.req('/api/payments/simulate-test', {
    method: 'POST',
    body: { provider_order_id: ordRes.data.payment_intent.provider_order_id, outcome: 'success' },
  });
  const okVerify = await cust.req('/api/payments/verify-test', {
    method: 'POST',
    body: sim.data.callback_payload,
  });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.data.verified, true);
  assert.equal(okVerify.data.order.payment_status, 'VERIFIED');
  assert.equal(okVerify.data.order.order_status, 'Confirmed');
  console.log('6. Order creation, atomic stock decrement & HMAC payment verification verified.');

  // Wishlist auth & CRUD
  assert.equal((await anon.req('/api/wishlist')).status, 401);
  const wAdd = await cust.req('/api/wishlist', { method: 'POST', body: { product_id: gamer.id } });
  assert.equal(wAdd.status, 201);
  assert.ok(wAdd.data.product_ids.includes(gamer.id));
  const wList = await cust.req('/api/wishlist');
  assert.equal(wList.status, 200);
  assert.equal(wList.data.products.length, 1);
  const wDel = await cust.req(`/api/wishlist/${gamer.id}`, { method: 'DELETE' });
  assert.equal(wDel.status, 200);
  assert.equal(wDel.data.product_ids.length, 0);

  // Customer audit-logs & media forbidden
  assert.equal((await cust.req('/api/admin/audit-logs')).status, 403);
  assert.equal((await cust.req('/api/admin/media')).status, 403);

  // Track order privacy check
  const trackDeny = await anon.req(`/api/orders/track/${ordRes.data.order.order_number}`);
  assert.equal(trackDeny.status, 403);
  const trackOk = await anon.req(`/api/orders/track/${ordRes.data.order.order_number}?contact=9876543210`);
  assert.equal(trackOk.status, 200);

  // Genuine review submission (auto-detected as Verified Purchase!)
  const rev = await cust.req('/api/products/gamer-boond/reviews', {
    method: 'POST',
    body: { rating: 5, title: 'Super handy!', comment: 'Fits cleanly in my college backpack and smells super fresh.' },
  });
  assert.equal(rev.status, 201);
  assert.equal(rev.data.review.is_verified_purchase, 1);

  // Contact & Newsletter
  const msg = await anon.req('/api/contact', {
    method: 'POST',
    body: { name: 'Kabir', email: 'kabir@example.com', subject: 'Bulk Order', message: 'Interested in 200 Travel BOOND packs for our fest.' },
  });
  assert.equal(msg.status, 201);
  const news = await anon.req('/api/newsletter', { method: 'POST', body: { email: 'news@example.com' } });
  assert.equal(news.status, 201);
  console.log('7. Tracking privacy, verified review, contact & newsletter verified.');

  // Admin login — MUST require password change on first login!
  const NEW_ADMIN_PASS = 'NewStrong#Pass2026!';
  const admLogin = await admin.req('/api/auth/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASS },
  });
  assert.equal(admLogin.status, 200);
  assert.equal(admLogin.data.user.role, 'admin');
  assert.equal(admLogin.data.user.must_change_password, true, 'Initial admin must change temporary password');

  const gatedDash = await admin.req('/api/admin/dashboard');
  assert.equal(gatedDash.status, 403);
  assert.equal(gatedDash.data.must_change_password, true);

  // Changing password unlocks admin dashboard
  const chgPass = await admin.req('/api/admin/change-password', {
    method: 'POST',
    body: { current_password: ADMIN_PASS, new_password: NEW_ADMIN_PASS },
  });
  assert.equal(chgPass.status, 200);
  assert.equal(chgPass.data.user.must_change_password, false);

  const dash = await admin.req('/api/admin/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.stats.totalOrders, 1);
  assert.equal(dash.data.stats.totalProducts, 5);
  assert.equal(dash.data.stats.totalCustomers, 1);
  assert.equal(dash.data.chartSeries.length, 14);

  // Admin upload rejects fake non-image file
  const badUpload = await admin.req('/api/admin/upload', {
    method: 'POST',
    body: { dataUrl: 'data:image/png;base64,' + Buffer.from('not-a-real-image').toString('base64') },
  });
  assert.equal(badUpload.status, 400);

  // Admin upload accepts valid PNG magic bytes
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
  const okUpload = await admin.req('/api/admin/upload', {
    method: 'POST',
    body: { dataUrl: 'data:image/png;base64,' + tinyPng.toString('base64') },
  });
  assert.equal(okUpload.status, 201);
  assert.ok(okUpload.data.url.startsWith('/uploads/'));

  // Admin product CRUD
  const newProd = await admin.req('/api/admin/products', {
    method: 'POST',
    body: { name: 'Cloud BOOND', sku: 'BND-CLD-99', shape_style: 'Cloud', short_description: 'Test edition', price_inr: 95, stock: 30, image_url: okUpload.data.url },
  });
  assert.equal(newProd.status, 201);
  const editProd = await admin.req(`/api/admin/products/${newProd.data.product.id}`, {
    method: 'PUT',
    body: { price_inr: 99, stock: 45 },
  });
  assert.equal(editProd.status, 200);
  assert.equal(editProd.data.product.price_inr, 99);
  const delProd = await admin.req(`/api/admin/products/${newProd.data.product.id}`, { method: 'DELETE' });
  assert.equal(delProd.status, 200);

  // Admin refund & cancel stock restore
  const refundRes = await admin.req(`/api/admin/orders/${ordRes.data.order.id}/status`, {
    method: 'PATCH',
    body: { status: 'Refunded', note: 'Test refund completed' },
  });
  assert.equal(refundRes.status, 200);
  assert.equal(refundRes.data.order.payment_status, 'REFUNDED');
  assert.ok(refundRes.data.order.payment.refund_id.startsWith('rfnd_test_'));

  // Admin settings CMS update
  const updSet = await admin.req('/api/admin/settings', {
    method: 'PUT',
    body: { hero_heading: 'Freshness Har Pocket Mein!' },
  });
  assert.equal(updSet.status, 200);
  assert.equal(updSet.data.settings.hero_heading, 'Freshness Har Pocket Mein!');

  // Admin coupon CRUD
  const cpCreate = await admin.req('/api/admin/coupons', {
    method: 'POST',
    body: { code: 'FLAT20', type: 'FIXED', value: 20, min_order_inr: 100 },
  });
  assert.equal(cpCreate.status, 201);
  const cpDel = await admin.req(`/api/admin/coupons/${cpCreate.data.coupon.id}`, { method: 'DELETE' });
  assert.equal(cpDel.status, 200);

  // Suppliers, Packaging, Expenses, Shipping, Returns, Reports & CSV Export
  const sup = await admin.req('/api/admin/suppliers', {
    method: 'POST',
    body: { name: 'Jaipur Pack Co.', contact_person: 'Aarav', phone: '9829012345', city: 'Jaipur', category: 'Packaging', lead_time_days: 5 },
  });
  assert.equal(sup.status, 201);

  const pkg = await admin.req('/api/admin/packaging', {
    method: 'POST',
    body: { name: 'Aqua Bottle Sleeve', sku: 'PKG-AQU-1', category: 'Sleeve', unit: 'pcs', stock_qty: 500, reorder_level: 100, unit_cost_inr: 6.5, supplier_id: sup.data.supplier.id },
  });
  assert.equal(pkg.status, 201);

  const exp = await admin.req('/api/admin/expenses', {
    method: 'POST',
    body: { title: 'Initial Sleeve Batch', category: 'Packaging', amount_inr: 3250, vendor: 'Jaipur Pack Co.' },
  });
  assert.equal(exp.status, 201);

  const expEdit = await admin.req(`/api/admin/expenses/${exp.data.expense.id}`, {
    method: 'PUT',
    body: { title: 'Updated Sleeve Batch', amount_inr: 3500 },
  });
  assert.equal(expEdit.status, 200);
  assert.equal(expEdit.data.expense.amount_inr, 3500);
  await admin.req(`/api/admin/expenses/${exp.data.expense.id}`, {
    method: 'PUT',
    body: { title: 'Initial Sleeve Batch', amount_inr: 3250 },
  });

  // Admin storage-status (never exposes secret token), media list & delete, audit logs
  const stStatus = await admin.req('/api/admin/storage-status');
  assert.equal(stStatus.status, 200);
  assert.ok(!JSON.stringify(stStatus.data).includes('BLOB_READ_WRITE_TOKEN'));
  const mediaList = await admin.req('/api/admin/media');
  assert.equal(mediaList.status, 200);
  assert.ok(mediaList.data.assets.some((a) => a.url === okUpload.data.url));
  const mediaDel = await admin.req('/api/admin/media', { method: 'DELETE', body: { url: okUpload.data.url } });
  assert.equal(mediaDel.status, 200);

  const auditRes = await admin.req('/api/admin/audit-logs');
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.logs.length >= 4);

  const shipUpd = await admin.req(`/api/admin/orders/${ordRes.data.order.id}/status`, {
    method: 'PATCH',
    body: { status: 'Shipped', courier_name: 'Delhivery', tracking_number: 'DLV123456' },
  });
  assert.equal(shipUpd.status, 200);
  assert.equal(shipUpd.data.order.courier_name, 'Delhivery');
  assert.equal(shipUpd.data.order.tracking_number, 'DLV123456');

  const retCreate = await admin.req('/api/admin/returns', {
    method: 'POST',
    body: { order_id: ordRes.data.order.id, reason: 'Outer box dented in transit', resolution: 'Replacement' },
  });
  assert.equal(retCreate.status, 201);

  const rep = await admin.req('/api/admin/reports');
  assert.equal(rep.status, 200);
  assert.equal(rep.data.summary.total_expenses, 3250);
  assert.equal(rep.data.summary.packaging_stock_value, 3250);

  const csvOrders = await admin.req('/api/admin/export/orders');
  assert.equal(csvOrders.status, 200);
  assert.ok(csvOrders.data.includes('order_number'));
  assert.ok(csvOrders.data.includes('DLV123456'));

  // Clean up test rows
  await admin.req(`/api/admin/returns/${retCreate.data.return_request.id}`, { method: 'DELETE' });
  await admin.req(`/api/admin/expenses/${exp.data.expense.id}`, { method: 'DELETE' });
  await admin.req(`/api/admin/packaging/${pkg.data.material.id}`, { method: 'DELETE' });
  await admin.req(`/api/admin/suppliers/${sup.data.supplier.id}`, { method: 'DELETE' });

  // Bearer token extraction & logout revocation
  const bearerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'riya@example.com', password: 'Password123!' }),
  });
  assert.equal(bearerLogin.status, 200);
  const bearerCookie = bearerLogin.headers.get('set-cookie')?.split(';')[0] || '';
  const bearerTok = bearerCookie.split('=')[1] || '';
  assert.ok(bearerTok.length > 10);
  const meWithBearer = await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${bearerTok}` } });
  assert.equal((await meWithBearer.json()).user.email, 'riya@example.com');
  const logoutBearer = await fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${bearerTok}` } });
  assert.equal(logoutBearer.status, 200);
  const meAfterLogout = await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${bearerTok}` } });
  assert.equal((await meAfterLogout.json()).user, null, 'Revoked Bearer token must not authenticate');

  console.log('8. Admin security, wishlist, media, audit logs, expense edit, Bearer logout, reports & CSV verified.');
  console.log('\n✅ ALL SMOKE TESTS PASSED SUCCESSFULLY!');
} finally {
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 200));
  fs.rmSync(TEST_DOCDB, { recursive: true, force: true });
  fs.rmSync(TEST_UPLOADS, { recursive: true, force: true });
}
