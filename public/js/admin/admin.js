import { api } from '../api.js';
import { state, notify } from '../store.js';
import { escapeHtml, formatINR, formatDate, renderStars, toast, openModal, closeModal, ORDER_STATUSES } from '../utils.js';
import {
  renderPackagingTab,
  renderSuppliersTab,
  renderShippingTab,
  renderReturnsTab,
  renderExpensesTab,
  renderReportsTab,
} from './business.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'products', label: 'Products' },
  { id: 'packaging', label: 'Packaging' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'orders', label: 'Orders' },
  { id: 'shipping', label: 'Shipping' },
  { id: 'returns', label: 'Returns & Refunds' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'customers', label: 'Customers' },
  { id: 'coupons', label: 'Coupons' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'messages', label: 'Inbox' },
  { id: 'reports', label: 'Reports' },
  { id: 'content', label: 'Content & Settings' },
];

let activeTab = 'overview';
let pendingBadge = 0;

export async function renderAdminPage(container, navigate) {
  document.body.classList.add('is-admin');

  if (!state.user || state.user.role !== 'admin') {
    renderAdminLogin(container, navigate);
    return;
  }

  // Enforce mandatory password change on first login with temporary password
  if (state.user.must_change_password) {
    renderForcePasswordChange(container, navigate);
    return;
  }

  container.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="admin-sidebar__brand">
          <div class="admin-sidebar__logo-box">
            <img src="/assets/brand/logo-nav.png" alt="BOOND" />
          </div>
          <div>
            <strong style="color:#fff;display:block;font-size:0.98rem">BOOND Admin</strong>
            <span style="font-size:0.75rem;opacity:0.75">Store Console</span>
          </div>
        </div>
        <nav class="admin-nav" id="admin-nav">
          ${TABS.map((t) => `
            <button type="button" data-tab="${t.id}" class="${activeTab === t.id ? 'is-active' : ''}">
              <span>${escapeHtml(t.label)}</span>
              ${t.id === 'orders' && pendingBadge > 0 ? `<span class="admin-nav__badge">${pendingBadge}</span>` : ''}
            </button>
          `).join('')}
        </nav>
        <div style="border-top:1px solid rgba(255,255,255,0.14);padding-top:0.85rem;display:flex;flex-direction:column;gap:0.4rem">
          <a href="/" data-link class="btn btn--ghost btn--sm" style="color:#fff;border-color:rgba(255,255,255,0.28);justify-content:center">↗ View Storefront</a>
          <button type="button" id="admin-logout-btn" class="btn btn--sm" style="background:rgba(255,255,255,0.12);color:#fff;justify-content:center">Sign Out</button>
        </div>
      </aside>

      <div class="admin-main">
        <div class="admin-mobile-tabs" id="admin-mobile-tabs">
          ${TABS.map((t) => `<button type="button" data-tab="${t.id}" class="${activeTab === t.id ? 'is-active' : ''}">${escapeHtml(t.label)}</button>`).join('')}
          <a href="/" data-link style="flex-shrink:0;padding:0.5rem 0.9rem;border-radius:999px;border:1px solid var(--boond-border-strong);background:#fff;color:var(--boond-navy);font-weight:600;font-size:0.84rem">Store ↗</a>
        </div>
        <div id="admin-content"></div>
      </div>
    </div>
  `;

  const switchTab = (tabId) => {
    activeTab = tabId;
    container.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tabId));
    loadTabContent(container.querySelector('#admin-content'));
  };

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  container.querySelector('#admin-logout-btn')?.addEventListener('click', async () => {
    await api.post('/api/auth/logout');
    state.user = null;
    notify();
    renderAdminLogin(container, navigate);
  });

  await loadTabContent(container.querySelector('#admin-content'));
}

function renderAdminLogin(container, navigate) {
  container.innerHTML = `
    <div class="admin-login-wrap">
      <div class="admin-login-card">
        <img src="/assets/brand/logo-nav.png" alt="BOOND official logo" />
        <h1>Admin Sign In</h1>
        <p class="muted" style="font-size:0.9rem;margin-bottom:1.35rem">Secure dashboard access for BOOND store administrators.</p>
        ${state.user && state.user.role !== 'admin' ? `<p style="color:var(--status-danger);font-size:0.86rem;background:var(--status-danger-bg);padding:0.6rem;border-radius:10px">Signed in as ${escapeHtml(state.user.email)} (customer). Please sign in with an admin account.</p>` : ''}
        <form id="admin-login-form" style="text-align:left">
          <div class="field"><label for="adm-email">Admin Email</label><input id="adm-email" name="email" type="email" required placeholder="you@boond.in" /></div>
          <div class="field"><label for="adm-pass">Password</label><input id="adm-pass" name="password" type="password" required placeholder="••••••••" /></div>
          <button type="submit" class="btn btn--primary btn--block btn--lg">Sign In to Console</button>
        </form>
        <div style="margin-top:1.15rem">
          <a href="/" data-link style="font-size:0.88rem;color:var(--boond-blue);font-weight:700">← Back to BOOND Store</a>
        </div>
      </div>
    </div>
  `;
  container.querySelector('#admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await api.post('/api/auth/login', { email: f.email.value.trim(), password: f.password.value });
      if (res.user.role !== 'admin') {
        toast('This account does not have admin privileges.', 'error');
        return;
      }
      state.user = res.user;
      notify();
      toast(res.user.must_change_password ? 'Please set a new password to continue.' : 'Welcome to BOOND Admin!', 'success');
      renderAdminPage(container, navigate);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function renderForcePasswordChange(container, navigate) {
  container.innerHTML = `
    <div class="admin-login-wrap">
      <div class="admin-login-card">
        <img src="/assets/brand/logo-nav.png" alt="BOOND official logo" />
        <span class="badge badge--Pending" style="margin-bottom:0.75rem">Security Required</span>
        <h1>Change Temporary Password</h1>
        <p class="muted" style="font-size:0.9rem;margin-bottom:1.3rem">
          For your store's security, please replace your initial temporary password for <strong>${escapeHtml(state.user.email)}</strong> before entering the dashboard.
        </p>
        <form id="force-pass-form" style="text-align:left">
          <div class="field"><label for="fp-cur">Current Temporary Password</label><input id="fp-cur" name="current_password" type="password" required /></div>
          <div class="field"><label for="fp-new">New Strong Password (min 8 chars)</label><input id="fp-new" name="new_password" type="password" minlength="8" required /></div>
          <div class="field"><label for="fp-cfm">Confirm New Password</label><input id="fp-cfm" name="confirm_password" type="password" minlength="8" required /></div>
          <button type="submit" class="btn btn--primary btn--block btn--lg">Update Password &amp; Enter Console</button>
        </form>
        <div style="margin-top:1rem">
          <button type="button" id="fp-logout" style="background:none;border:none;color:var(--boond-muted);font-size:0.86rem;font-weight:600">Sign out instead</button>
        </div>
      </div>
    </div>
  `;
  container.querySelector('#fp-logout').addEventListener('click', async () => {
    await api.post('/api/auth/logout');
    state.user = null;
    notify();
    renderAdminLogin(container, navigate);
  });
  container.querySelector('#force-pass-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.new_password.value !== f.confirm_password.value) {
      toast('New passwords do not match.', 'error');
      return;
    }
    try {
      const res = await api.post('/api/admin/change-password', {
        current_password: f.current_password.value,
        new_password: f.new_password.value,
      });
      state.user = res.user;
      notify();
      toast('Password updated! Welcome to BOOND Admin.', 'success');
      renderAdminPage(container, navigate);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function loadTabContent(host) {
  host.innerHTML = '<p class="muted">Loading...</p>';
  try {
    if (activeTab === 'overview') return await renderOverviewTab(host);
    if (activeTab === 'products') return await renderProductsTab(host);
    if (activeTab === 'packaging') return await renderPackagingTab(host);
    if (activeTab === 'suppliers') return await renderSuppliersTab(host);
    if (activeTab === 'orders') return await renderOrdersTab(host);
    if (activeTab === 'shipping') return await renderShippingTab(host);
    if (activeTab === 'returns') return await renderReturnsTab(host);
    if (activeTab === 'expenses') return await renderExpensesTab(host);
    if (activeTab === 'customers') return await renderCustomersTab(host);
    if (activeTab === 'coupons') return await renderCouponsTab(host);
    if (activeTab === 'reviews') return await renderReviewsTab(host);
    if (activeTab === 'messages') return await renderMessagesTab(host);
    if (activeTab === 'reports') return await renderReportsTab(host);
    if (activeTab === 'content') return await renderContentSettingsTab(host);
  } catch (err) {
    host.innerHTML = `<div class="admin-panel"><p style="color:var(--status-danger)">${escapeHtml(err.message)}</p></div>`;
  }
}

/* ==================== TAB 1: OVERVIEW ==================== */
function renderSalesSvgChart(series) {
  const maxVal = Math.max(100, ...series.map((d) => Number(d.revenue || 0)));
  const w = 680;
  const h = 210;
  const padL = 48;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const barW = Math.max(12, Math.floor(plotW / series.length) - 10);

  return `
    <svg class="sales-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="14-day sales revenue chart">
      ${[0, 0.5, 1].map((t) => {
        const y = padT + plotH * (1 - t);
        const val = Math.round(maxVal * t);
        return `
          <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(7,59,112,0.1)" stroke-dasharray="${t === 0 ? '' : '4 4'}"/>
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#50657C" font-size="11">₹${val}</text>
        `;
      }).join('')}
      ${series.map((d, i) => {
        const x = padL + i * (plotW / series.length) + 5;
        const barH = Math.max(2, (Number(d.revenue || 0) / maxVal) * plotH);
        const y = padT + plotH - barH;
        const fill = d.revenue > 0 ? '#168BD2' : 'rgba(7,59,112,0.12)';
        return `
          <g>
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="5" fill="${fill}">
              <title>${escapeHtml(d.day)}: ${formatINR(d.revenue)} (${d.orders} order(s))</title>
            </rect>
            ${i % 2 === 0 || series.length <= 7 ? `<text x="${x + barW / 2}" y="${h - 10}" text-anchor="middle" fill="#50657C" font-size="10.5">${escapeHtml(d.label)}</text>` : ''}
          </g>
        `;
      }).join('')}
    </svg>
  `;
}

async function renderOverviewTab(host) {
  const data = await api.get('/api/admin/dashboard');
  const st = data.stats;
  pendingBadge = st.pendingOrders;

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Dashboard Overview</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Live metrics from your BOOND SQLite database.</p>
      </div>
      <span class="badge badge--Confirmed">Currency: INR (₹)</span>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--blue"><div class="kpi-card__label">Total Sales</div><div class="kpi-card__value">${formatINR(st.totalSales)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Est. Net Profit</div><div class="kpi-card__value">${formatINR(st.netProfitEstimate ?? st.totalSales)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Total Orders</div><div class="kpi-card__value">${st.totalOrders}</div></div>
      <div class="kpi-card kpi-card--warn"><div class="kpi-card__label">Pending Orders</div><div class="kpi-card__value">${st.pendingOrders}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Expenses</div><div class="kpi-card__value">${formatINR(st.totalExpenses || 0)}</div></div>
      <div class="kpi-card ${st.openReturnsCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Open Returns</div><div class="kpi-card__value">${st.openReturnsCount || 0}</div></div>
      <div class="kpi-card ${st.lowStockCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Low Product Stock</div><div class="kpi-card__value">${st.lowStockCount}</div></div>
      <div class="kpi-card ${st.lowPackagingCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Low Packaging</div><div class="kpi-card__value">${st.lowPackagingCount || 0}</div></div>
    </div>

    <div class="admin-2col">
      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Sales Overview (Last 14 Days)</h2></div>
        ${renderSalesSvgChart(data.chartSeries || [])}
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Low-Stock Products</h2></div>
        ${data.lowStockProducts.length ? data.lowStockProducts.map((p) => `
          <div style="display:flex;align-items:center;gap:0.75rem;padding:0.55rem 0;border-bottom:1px solid var(--boond-border)">
            <img src="${escapeHtml(p.image_url)}" alt="" class="data-table__thumb" />
            <div style="flex:1"><strong>${escapeHtml(p.name)}</strong><div class="muted" style="font-size:0.78rem">${escapeHtml(p.sku)}</div></div>
            <span class="badge badge--Cancelled">${p.stock} left</span>
          </div>
        `).join('') : '<p class="muted" style="margin:0">All products are comfortably stocked.</p>'}
      </div>
    </div>

    <div class="admin-panel">
      <div class="admin-panel__head"><h2>Recent Orders</h2></div>
      ${data.recentOrders.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Order ID</th><th>Customer</th><th>Amount</th><th>Payment</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              ${data.recentOrders.map((o) => `
                <tr>
                  <td><strong>${escapeHtml(o.order_number)}</strong></td>
                  <td>${escapeHtml(o.customer_name)}<div class="muted" style="font-size:0.78rem">${escapeHtml(o.customer_email)}</div></td>
                  <td><strong>${formatINR(o.total_inr)}</strong></td>
                  <td><span class="badge badge--${escapeHtml(o.payment_status)}">${escapeHtml(o.payment_method)} • ${escapeHtml(o.payment_status.replaceAll('_', ' '))}</span></td>
                  <td><span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span></td>
                  <td>${formatDate(o.created_at)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No orders placed yet. Orders submitted from checkout will appear here immediately.</p>'}
    </div>
  `;
}

/* ==================== TAB 2: PRODUCTS & CATEGORIES ==================== */
async function renderProductsTab(host) {
  const [pRes, cRes] = await Promise.all([api.get('/api/admin/products'), api.get('/api/admin/categories')]);
  const products = pRes.products || [];
  const categories = cRes.categories || [];

  host.innerHTML = `
    <div class="admin-topbar">
      <h1>Products (${products.length})</h1>
      <div style="display:flex;gap:0.6rem;flex-wrap:wrap">
        <button type="button" class="btn btn--ghost btn--sm" id="btn-manage-cats">Categories (${categories.length})</button>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-product">+ Add Product</button>
      </div>
    </div>

    <div class="admin-panel">
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Flags</th><th>Actions</th></tr></thead>
          <tbody>
            ${products.map((p) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:0.7rem">
                    <img src="${escapeHtml(p.image_url)}" alt="" class="data-table__thumb" />
                    <div><strong>${escapeHtml(p.name)}</strong><div class="muted" style="font-size:0.78rem">${escapeHtml(p.shape_style)}</div></div>
                  </div>
                </td>
                <td><code>${escapeHtml(p.sku)}</code></td>
                <td>${escapeHtml(p.category_name || '—')}</td>
                <td><strong>${formatINR(p.price_inr)}</strong>${p.compare_at_price_inr > p.price_inr ? `<div class="muted" style="font-size:0.76rem;text-decoration:line-through">${formatINR(p.compare_at_price_inr)}</div>` : ''}</td>
                <td><span class="badge ${p.stock <= p.low_stock_threshold ? 'badge--Cancelled' : 'badge--Delivered'}">${p.stock}</span></td>
                <td>
                  ${p.is_featured ? '<span class="badge badge--Confirmed">Featured</span> ' : ''}
                  <span class="badge ${p.is_active ? 'badge--Delivered' : 'badge--Cancelled'}">${p.is_active ? 'Active' : 'Hidden'}</span>
                </td>
                <td>
                  <div style="display:flex;gap:0.4rem">
                    <button type="button" class="btn btn--ghost btn--sm" data-edit-prod="${p.id}">Edit</button>
                    <button type="button" class="btn btn--danger btn--sm" data-del-prod="${p.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  host.querySelector('#btn-add-product').addEventListener('click', () => openProductModal(null, categories, () => renderProductsTab(host)));
  host.querySelector('#btn-manage-cats').addEventListener('click', () => openCategoriesModal(categories, () => renderProductsTab(host)));
  host.querySelectorAll('[data-edit-prod]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = products.find((x) => x.id === Number(b.dataset.editProd));
      if (p) openProductModal(p, categories, () => renderProductsTab(host));
    })
  );
  host.querySelectorAll('[data-del-prod]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Delete this product permanently?')) return;
      await api.del(`/api/admin/products/${b.dataset.delProd}`);
      toast('Product deleted.', 'info');
      state.products = (await api.get('/api/products')).products;
      renderProductsTab(host);
    })
  );
}

function openProductModal(product, categories, onSaved) {
  const isEdit = Boolean(product);
  const variantsText = (product?.variants || [{ label: 'Single Pack (50 Sheets)', price_inr: product?.price_inr || 79 }])
    .map((v) => `${v.label}|${v.price_inr}`).join('\n');

  openModal(
    isEdit ? `Edit ${product.name}` : 'Add New Product',
    `
      <form id="prod-modal-form">
        <div class="form-grid">
          <div class="field"><label>Product Name</label><input name="name" required value="${escapeHtml(product?.name || '')}" /></div>
          <div class="field"><label>SKU</label><input name="sku" required value="${escapeHtml(product?.sku || '')}" placeholder="BND-NEW-01" /></div>
          <div class="field"><label>Shape Style</label><input name="shape_style" value="${escapeHtml(product?.shape_style || '')}" placeholder="e.g. Cloud Shape" /></div>
          <div class="field"><label>Category</label>
            <select name="category_id">
              <option value="">Uncategorized</option>
              ${categories.map((c) => `<option value="${c.id}" ${product?.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Price (₹)</label><input name="price_inr" type="number" step="0.01" min="0" required value="${product?.price_inr ?? 79}" /></div>
          <div class="field"><label>Compare-at MRP (₹)</label><input name="compare_at_price_inr" type="number" step="0.01" min="0" value="${product?.compare_at_price_inr ?? 0}" /></div>
          <div class="field"><label>Stock Qty</label><input name="stock" type="number" min="0" required value="${product?.stock ?? 50}" /></div>
          <div class="field"><label>Sheets / Pack</label><input name="sheet_count" type="number" min="1" value="${product?.sheet_count ?? 50}" /></div>
          <div class="field field--full">
            <label>Product Image (Upload or URL)</label>
            <div class="upload-zone">
              <img id="pm-img-preview" src="${escapeHtml(product?.image_url || '/assets/brand/product-collection.webp')}" alt="" />
              <div style="flex:1;min-width:180px">
                <input name="image_url" id="pm-img-url" value="${escapeHtml(product?.image_url || '/assets/brand/product-collection.webp')}" style="margin-bottom:0.45rem" />
                <input type="file" id="pm-img-file" accept="image/png,image/jpeg,image/webp,image/gif" />
              </div>
            </div>
          </div>
          <div class="field field--full"><label>Short Description</label><input name="short_description" required value="${escapeHtml(product?.short_description || '')}" /></div>
          <div class="field field--full"><label>Full Description</label><textarea name="description">${escapeHtml(product?.description || '')}</textarea></div>
          <div class="field field--full"><label>Packaging Information</label><input name="packaging_info" value="${escapeHtml(product?.packaging_info || '')}" /></div>
          <div class="field field--full"><label>Variants (one per line: Label|Price)</label><textarea name="variants_raw">${escapeHtml(variantsText)}</textarea></div>
          <div class="field" style="flex-direction:row;align-items:center;gap:0.5rem">
            <input type="checkbox" id="pm-feat" name="is_featured" style="width:auto" ${product?.is_featured ? 'checked' : ''} />
            <label for="pm-feat" style="margin:0">Featured on Homepage</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:0.5rem">
            <input type="checkbox" id="pm-active" name="is_active" style="width:auto" ${product?.is_active !== false ? 'checked' : ''} />
            <label for="pm-active" style="margin:0">Active (Visible in Store)</label>
          </div>
        </div>
        <button type="submit" class="btn btn--primary btn--block btn--lg">${isEdit ? 'Save Changes' : 'Create Product'}</button>
      </form>
    `,
    {
      wide: true,
      onMount: (root) => {
        const fileInput = root.querySelector('#pm-img-file');
        const urlInput = root.querySelector('#pm-img-url');
        const preview = root.querySelector('#pm-img-preview');
        fileInput.addEventListener('change', async () => {
          if (!fileInput.files?.[0]) return;
          try {
            const up = await api.uploadImage(fileInput.files[0]);
            urlInput.value = up.url;
            preview.src = up.url;
            toast('Image uploaded!', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        root.querySelector('#prod-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const variants = f.variants_raw.value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const [label, price] = line.split('|');
              return { label: label.trim(), price_inr: Number(price || f.price_inr.value) };
            });
          const payload = {
            name: f.name.value.trim(),
            sku: f.sku.value.trim(),
            shape_style: f.shape_style.value.trim(),
            category_id: f.category_id.value ? Number(f.category_id.value) : null,
            price_inr: Number(f.price_inr.value),
            compare_at_price_inr: Number(f.compare_at_price_inr.value || 0),
            stock: Number(f.stock.value),
            sheet_count: Number(f.sheet_count.value || 50),
            image_url: f.image_url.value.trim(),
            short_description: f.short_description.value.trim(),
            description: f.description.value.trim(),
            packaging_info: f.packaging_info.value.trim(),
            variants,
            is_featured: f.is_featured.checked,
            is_active: f.is_active.checked,
          };
          try {
            if (isEdit) await api.put(`/api/admin/products/${product.id}`, payload);
            else await api.post('/api/admin/products', payload);
            state.products = (await api.get('/api/products')).products;
            closeModal();
            toast(isEdit ? 'Product updated!' : 'Product created!', 'success');
            onSaved();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    }
  );
}

function openCategoriesModal(categories, onChange) {
  openModal(
    'Manage Categories',
    `
      <div id="cat-list" style="margin-bottom:1rem">
        ${categories.map((c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0;border-bottom:1px solid var(--boond-border)">
            <div><strong>${escapeHtml(c.name)}</strong> <span class="muted">(${c.product_count || 0} products)</span></div>
            <button type="button" class="text-link-danger" data-del-cat="${c.id}">Delete</button>
          </div>
        `).join('')}
      </div>
      <form id="cat-add-form" class="coupon-row">
        <input name="name" required placeholder="New category name" />
        <button type="submit" class="btn btn--primary btn--sm">Add</button>
      </form>
    `,
    {
      onMount: (root) => {
        root.querySelector('#cat-add-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api.post('/api/admin/categories', { name: e.target.name.value.trim() });
            closeModal();
            toast('Category added!', 'success');
            onChange();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        root.querySelectorAll('[data-del-cat]').forEach((b) =>
          b.addEventListener('click', async () => {
            await api.del(`/api/admin/categories/${b.dataset.delCat}`);
            closeModal();
            onChange();
          })
        );
      },
    }
  );
}

/* ==================== TAB 3: ORDERS ==================== */
async function renderOrdersTab(host) {
  let statusFilter = '';
  let searchQ = '';

  host.innerHTML = `
    <div class="admin-topbar">
      <h1>Orders Management</h1>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <input type="search" id="ord-search" placeholder="Search ID, name, phone..." style="padding:0.5rem 0.85rem;border-radius:999px;border:1.5px solid var(--boond-border-strong);background:#fff" />
        <select id="ord-status-filter" style="padding:0.5rem 0.85rem;border-radius:999px;border:1.5px solid var(--boond-border-strong);background:#fff">
          <option value="">All Statuses</option>
          ${ORDER_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="admin-panel" id="orders-table-host"></div>
  `;

  async function load() {
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (searchQ) params.set('search', searchQ);
    const res = await api.get(`/api/admin/orders?${params.toString()}`);
    const orders = res.orders || [];
    const target = host.querySelector('#orders-table-host');
    if (!orders.length) {
      target.innerHTML = '<p class="muted" style="margin:0">No orders found matching your filters.</p>';
      return;
    }
    target.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Order ID</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${orders.map((o) => `
              <tr>
                <td><strong>${escapeHtml(o.order_number)}</strong><div class="muted" style="font-size:0.76rem">${formatDate(o.created_at)}</div></td>
                <td>${escapeHtml(o.customer_name)}<div class="muted" style="font-size:0.76rem">${escapeHtml(o.customer_phone)}</div></td>
                <td>${o.items.length}</td>
                <td><strong>${formatINR(o.total_inr)}</strong></td>
                <td><span class="badge badge--${escapeHtml(o.payment_status)}">${escapeHtml(o.payment_method)} • ${escapeHtml(o.payment_status.replaceAll('_', ' '))}</span></td>
                <td><span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span></td>
                <td><button type="button" class="btn btn--ghost btn--sm" data-open-ord="${o.id}">Manage</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    target.querySelectorAll('[data-open-ord]').forEach((b) =>
      b.addEventListener('click', () => {
        const order = orders.find((x) => x.id === Number(b.dataset.openOrd));
        if (order) openOrderModal(order, load);
      })
    );
  }

  host.querySelector('#ord-status-filter').addEventListener('change', (e) => { statusFilter = e.target.value; load(); });
  let t = null;
  host.querySelector('#ord-search').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { searchQ = e.target.value.trim(); load(); }, 220);
  });
  await load();
}

function openOrderModal(order, onUpdated) {
  openModal(
    `Order ${order.order_number}`,
    `
      <div class="form-grid" style="margin-bottom:1rem">
        <div>
          <strong>Customer &amp; Delivery</strong>
          <p style="font-size:0.88rem;margin:0.3rem 0">
            ${escapeHtml(order.customer_name)}<br/>
            ${escapeHtml(order.customer_email)}<br/>
            ${escapeHtml(order.customer_phone)}<br/>
            ${escapeHtml(order.address_line)}, ${escapeHtml(order.city)}, ${escapeHtml(order.state)} — ${escapeHtml(order.pincode)}
          </p>
        </div>
        <div>
          <strong>Payment Info</strong>
          <p style="font-size:0.88rem;margin:0.3rem 0">
            Method: <strong>${escapeHtml(order.payment_method)}</strong><br/>
            Status: <span class="badge badge--${escapeHtml(order.payment_status)}">${escapeHtml(order.payment_status)}</span><br/>
            ${order.payment?.provider_payment_id ? `Txn: <code>${escapeHtml(order.payment.provider_payment_id)}</code><br/>` : ''}
            ${order.payment?.refund_id ? `Refund: <code>${escapeHtml(order.payment.refund_id)}</code>` : ''}
          </p>
        </div>
      </div>

      <div style="background:var(--boond-cream);border-radius:12px;padding:0.9rem;margin-bottom:1rem">
        ${order.items.map((it) => `
          <div class="summary-row"><span>${escapeHtml(it.product_name)} (${escapeHtml(it.variant_label)}) × ${it.quantity}</span><strong>${formatINR(it.line_total_inr)}</strong></div>
        `).join('')}
        ${order.discount_inr > 0 ? `<div class="summary-row" style="color:var(--status-success)"><span>Discount (${escapeHtml(order.coupon_code)})</span><strong>−${formatINR(order.discount_inr)}</strong></div>` : ''}
        <div class="summary-row"><span>Shipping</span><strong>${order.shipping_inr === 0 ? 'FREE' : formatINR(order.shipping_inr)}</strong></div>
        <div class="summary-row summary-row--total"><span>Total</span><span>${formatINR(order.total_inr)}</span></div>
      </div>

      <form id="ord-update-form">
        <div class="form-grid">
          <div class="field">
            <label>Order Status</label>
            <select name="status">
              ${ORDER_STATUSES.map((s) => `<option value="${s}" ${order.order_status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Courier Partner</label>
            <input name="courier_name" value="${escapeHtml(order.courier_name || '')}" placeholder="e.g. Delhivery / BlueDart" />
          </div>
          <div class="field">
            <label>AWB / Tracking Number</label>
            <input name="tracking_number" value="${escapeHtml(order.tracking_number || '')}" placeholder="e.g. 14239012345" />
          </div>
          <div class="field">
            <label>Tracking / Internal Note</label>
            <input name="note" value="${escapeHtml(order.tracking_note || '')}" placeholder="e.g. Packed & picked up" />
          </div>
        </div>
        ${order.payment_method === 'COD' ? `<label style="display:flex;align-items:center;gap:0.45rem;margin-bottom:0.9rem;font-size:0.88rem"><input type="checkbox" name="mark_cod_paid" style="width:auto" /> Mark COD cash collected (when Delivered)</label>` : ''}
        <p class="muted" style="font-size:0.78rem;margin:0 0 0.85rem">Note: Cancelling automatically restores stock. Marking Refunded issues a test-mode refund ID for verified online payments.</p>
        <button type="submit" class="btn btn--primary btn--block">Update Order Status</button>
      </form>
    `,
    {
      wide: true,
      onMount: (root) => {
        root.querySelector('#ord-update-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          try {
            await api.patch(`/api/admin/orders/${order.id}/status`, {
              status: f.status.value,
              courier_name: f.courier_name.value.trim(),
              tracking_number: f.tracking_number.value.trim(),
              note: f.note.value.trim(),
              mark_cod_paid: f.mark_cod_paid?.checked || false,
            });
            closeModal();
            toast('Order status updated!', 'success');
            onUpdated();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    }
  );
}

/* ==================== TAB 4: CUSTOMERS ==================== */
async function renderCustomersTab(host) {
  const res = await api.get('/api/admin/customers');
  const customers = res.customers || [];
  host.innerHTML = `
    <div class="admin-topbar"><h1>Customers (${customers.length})</h1></div>
    <div class="admin-panel">
      ${customers.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Name</th><th>Contact</th><th>Type</th><th>Orders</th><th>Total Spent</th><th>Action</th></tr></thead>
            <tbody>
              ${customers.map((c) => `
                <tr>
                  <td><strong>${escapeHtml(c.name)}</strong></td>
                  <td>${escapeHtml(c.email)}<div class="muted" style="font-size:0.78rem">${escapeHtml(c.phone || '—')}</div></td>
                  <td><span class="badge ${c.id ? 'badge--Confirmed' : 'badge--Pending'}">${c.id ? 'Registered' : 'Guest'}</span></td>
                  <td>${c.order_count}</td>
                  <td><strong>${formatINR(c.total_spent)}</strong></td>
                  <td><button type="button" class="btn btn--ghost btn--sm" data-cust-orders="${escapeHtml(c.email)}" data-cust-name="${escapeHtml(c.name)}">Order History</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No customers yet. Accounts and checkout buyers will appear here automatically.</p>'}
    </div>
  `;
  host.querySelectorAll('[data-cust-orders]').forEach((b) =>
    b.addEventListener('click', async () => {
      const data = await api.get(`/api/admin/customer-orders?email=${encodeURIComponent(b.dataset.custOrders)}`);
      openModal(
        `Orders — ${b.dataset.custName}`,
        data.orders.length
          ? data.orders.map((o) => `
              <div style="padding:0.65rem 0;border-bottom:1px solid var(--boond-border)">
                <div style="display:flex;justify-content:space-between"><strong>${escapeHtml(o.order_number)}</strong><span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span></div>
                <div class="muted" style="font-size:0.84rem">${formatDate(o.created_at)} • ${formatINR(o.total_inr)} • ${escapeHtml(o.payment_method)}</div>
              </div>
            `).join('')
          : '<p class="muted">No orders yet.</p>'
      );
    })
  );
}

/* ==================== TAB 5: COUPONS ==================== */
async function renderCouponsTab(host) {
  const res = await api.get('/api/admin/coupons');
  const coupons = res.coupons || [];
  host.innerHTML = `
    <div class="admin-topbar">
      <h1>Discounts &amp; Coupons</h1>
      <button type="button" class="btn btn--primary btn--sm" id="btn-add-coupon">+ Create Coupon</button>
    </div>
    <div class="admin-panel">
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Discount</th><th>Min Order</th><th>Usage</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${coupons.map((c) => `
              <tr>
                <td><strong><code>${escapeHtml(c.code)}</code></strong><div class="muted" style="font-size:0.76rem">${escapeHtml(c.description)}</div></td>
                <td>${c.type === 'PERCENT' ? `${c.value}%${c.max_discount_inr ? ` (max ₹${c.max_discount_inr})` : ''}` : formatINR(c.value)}</td>
                <td>${formatINR(c.min_order_inr)}</td>
                <td>${c.used_count} / ${c.usage_limit || '∞'}</td>
                <td>${c.expires_at ? formatDate(c.expires_at) : 'No expiry'}</td>
                <td><span class="badge ${c.is_active ? 'badge--Delivered' : 'badge--Cancelled'}">${c.is_active ? 'Active' : 'Paused'}</span></td>
                <td>
                  <div style="display:flex;gap:0.4rem">
                    <button type="button" class="btn btn--ghost btn--sm" data-toggle-cp="${c.id}" data-active="${c.is_active ? 1 : 0}">${c.is_active ? 'Pause' : 'Enable'}</button>
                    <button type="button" class="btn btn--danger btn--sm" data-del-cp="${c.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  host.querySelector('#btn-add-coupon').addEventListener('click', () => {
    openModal(
      'Create Coupon Code',
      `
        <form id="cp-form">
          <div class="form-grid">
            <div class="field"><label>Code</label><input name="code" required placeholder="SAVE15" style="text-transform:uppercase" /></div>
            <div class="field"><label>Type</label><select name="type"><option value="PERCENT">Percentage (%)</option><option value="FIXED">Fixed Amount (₹)</option></select></div>
            <div class="field"><label>Value</label><input name="value" type="number" step="0.01" min="1" required /></div>
            <div class="field"><label>Min Order (₹)</label><input name="min_order_inr" type="number" min="0" value="0" /></div>
            <div class="field"><label>Max Discount (₹, % only)</label><input name="max_discount_inr" type="number" min="0" value="0" /></div>
            <div class="field"><label>Usage Limit (0 = unlimited)</label><input name="usage_limit" type="number" min="0" value="0" /></div>
            <div class="field field--full"><label>Expiry Date (optional)</label><input name="expires_at" type="date" /></div>
            <div class="field field--full"><label>Description</label><input name="description" placeholder="Short note for admins" /></div>
          </div>
          <button type="submit" class="btn btn--primary btn--block">Create Coupon</button>
        </form>
      `,
      {
        onMount: (root) => {
          root.querySelector('#cp-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.target;
            try {
              await api.post('/api/admin/coupons', {
                code: f.code.value.trim().toUpperCase(),
                type: f.type.value,
                value: Number(f.value.value),
                min_order_inr: Number(f.min_order_inr.value || 0),
                max_discount_inr: Number(f.max_discount_inr.value || 0),
                usage_limit: Number(f.usage_limit.value || 0),
                expires_at: f.expires_at.value,
                description: f.description.value.trim(),
              });
              closeModal();
              toast('Coupon created!', 'success');
              renderCouponsTab(host);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      }
    );
  });
  host.querySelectorAll('[data-toggle-cp]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api.put(`/api/admin/coupons/${b.dataset.toggleCp}`, { is_active: b.dataset.active !== '1' });
      renderCouponsTab(host);
    })
  );
  host.querySelectorAll('[data-del-cp]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Delete this coupon?')) return;
      await api.del(`/api/admin/coupons/${b.dataset.delCp}`);
      renderCouponsTab(host);
    })
  );
}

/* ==================== TAB 6: REVIEWS ==================== */
async function renderReviewsTab(host) {
  const res = await api.get('/api/admin/reviews');
  const reviews = res.reviews || [];
  host.innerHTML = `
    <div class="admin-topbar"><h1>Customer Reviews (${reviews.length})</h1></div>
    <div class="admin-panel">
      ${reviews.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Product</th><th>Reviewer</th><th>Rating</th><th>Comment</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              ${reviews.map((r) => `
                <tr>
                  <td><strong>${escapeHtml(r.product_name)}</strong></td>
                  <td>${escapeHtml(r.author_name)}${r.is_verified_purchase ? '<div class="verified-tag">Verified</div>' : ''}</td>
                  <td><span class="review-stars" style="margin:0">${renderStars(r.rating)}</span></td>
                  <td style="max-width:260px">${r.title ? `<strong>${escapeHtml(r.title)}</strong><br/>` : ''}${escapeHtml(r.comment)}</td>
                  <td><span class="badge ${r.is_approved ? 'badge--Delivered' : 'badge--Pending'}">${r.is_approved ? 'Visible' : 'Hidden'}</span></td>
                  <td>
                    <div style="display:flex;gap:0.35rem">
                      <button type="button" class="btn btn--ghost btn--sm" data-rev-tog="${r.id}" data-app="${r.is_approved ? 1 : 0}">${r.is_approved ? 'Hide' : 'Show'}</button>
                      <button type="button" class="btn btn--danger btn--sm" data-rev-del="${r.id}">Del</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No customer reviews submitted yet.</p>'}
    </div>
  `;
  host.querySelectorAll('[data-rev-tog]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api.patch(`/api/admin/reviews/${b.dataset.revTog}`, { is_approved: b.dataset.app !== '1' });
      renderReviewsTab(host);
    })
  );
  host.querySelectorAll('[data-rev-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Delete this review?')) return;
      await api.del(`/api/admin/reviews/${b.dataset.revDel}`);
      renderReviewsTab(host);
    })
  );
}

/* ==================== TAB 7: INBOX & NEWSLETTER ==================== */
async function renderMessagesTab(host) {
  const [mRes, nRes] = await Promise.all([api.get('/api/admin/messages'), api.get('/api/admin/newsletter')]);
  const messages = mRes.messages || [];
  const subs = nRes.subscribers || [];
  host.innerHTML = `
    <div class="admin-topbar"><h1>Inbox &amp; Newsletter</h1></div>
    <div class="admin-panel">
      <div class="admin-panel__head"><h2>Contact Messages (${messages.length})</h2></div>
      ${messages.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>From</th><th>Subject</th><th>Message</th><th>Status</th><th>Update</th></tr></thead>
            <tbody>
              ${messages.map((m) => `
                <tr>
                  <td><strong>${escapeHtml(m.name)}</strong><div class="muted" style="font-size:0.78rem">${escapeHtml(m.email)}</div></td>
                  <td>${escapeHtml(m.subject)}</td>
                  <td style="max-width:280px">${escapeHtml(m.message)}</td>
                  <td><span class="badge badge--${escapeHtml(m.status)}">${escapeHtml(m.status)}</span></td>
                  <td>
                    <select data-msg-st="${m.id}" style="padding:0.35rem;border-radius:8px;border:1px solid var(--boond-border-strong)">
                      <option value="New" ${m.status === 'New' ? 'selected' : ''}>New</option>
                      <option value="Read" ${m.status === 'Read' ? 'selected' : ''}>Read</option>
                      <option value="Resolved" ${m.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
                    </select>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No contact inquiries yet.</p>'}
    </div>

    <div class="admin-panel">
      <div class="admin-panel__head"><h2>Newsletter Subscribers (${subs.length})</h2></div>
      ${subs.length ? `<div style="display:flex;flex-wrap:wrap;gap:0.5rem">${subs.map((s) => `<span class="badge badge--Confirmed">${escapeHtml(s.email)}</span>`).join('')}</div>` : '<p class="muted" style="margin:0">No subscribers yet.</p>'}
    </div>
  `;
  host.querySelectorAll('[data-msg-st]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      await api.patch(`/api/admin/messages/${sel.dataset.msgSt}`, { status: sel.value });
      toast('Message status updated.', 'success');
    })
  );
}

/* ==================== TAB 8: CONTENT MANAGEMENT & SETTINGS ==================== */
async function renderContentSettingsTab(host) {
  const res = await api.get('/api/admin/settings');
  const s = res.settings || {};
  const faqText = (s.faq_items || []).map((f) => `${f.q} || ${f.a}`).join('\n');
  const storyText = (s.story_paragraphs || []).join('\n\n');

  host.innerHTML = `
    <div class="admin-topbar"><h1>Website Content &amp; Store Settings</h1></div>
    <form id="settings-form">
      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Store Identity &amp; Commerce Settings</h2></div>
        <div class="form-grid">
          <div class="field"><label>Store Name</label><input name="store_name" value="${escapeHtml(s.store_name || 'BOOND')}" /></div>
          <div class="field"><label>Currency</label><input value="INR (₹)" disabled /></div>
          <div class="field"><label>Flat Shipping Charge (₹)</label><input name="shipping_flat_inr" type="number" min="0" value="${Number(s.shipping_flat_inr ?? 49)}" /></div>
          <div class="field"><label>Free Shipping Above (₹)</label><input name="free_shipping_above_inr" type="number" min="0" value="${Number(s.free_shipping_above_inr ?? 299)}" /></div>
          <div class="field" style="flex-direction:row;align-items:center;gap:0.5rem">
            <input type="checkbox" id="st-cod" name="cod_enabled" style="width:auto" ${s.cod_enabled ? 'checked' : ''} />
            <label for="st-cod" style="margin:0">Enable Cash on Delivery (COD)</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:0.5rem">
            <input type="checkbox" id="st-onl" name="online_payment_test_enabled" style="width:auto" ${s.online_payment_test_enabled ? 'checked' : ''} />
            <label for="st-onl" style="margin:0">Enable Online Payment (Test Mode)</label>
          </div>
          <div class="field field--full">
            <label>Official Banner Image (Upload or URL)</label>
            <div class="upload-zone">
              <img id="st-banner-prev" src="${escapeHtml(s.banner_url || '/assets/brand/banner.webp')}" alt="" style="width:120px;height:68px" />
              <div style="flex:1;min-width:180px">
                <input name="banner_url" id="st-banner-url" value="${escapeHtml(s.banner_url || '/assets/brand/banner.webp')}" style="margin-bottom:0.4rem" />
                <input type="file" id="st-banner-file" accept="image/png,image/jpeg,image/webp" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Homepage Content (CMS)</h2></div>
        <div class="form-grid">
          <div class="field field--full"><label>Top Promo Bar Text</label><input name="promo_bar_text" value="${escapeHtml(s.promo_bar_text || '')}" /></div>
          <div class="field"><label>Hero Headline</label><input name="hero_heading" value="${escapeHtml(s.hero_heading || '')}" /></div>
          <div class="field"><label>Hero Supporting Text</label><input name="hero_subheading" value="${escapeHtml(s.hero_subheading || '')}" /></div>
          <div class="field"><label>Meet BOOND Heading</label><input name="intro_heading" value="${escapeHtml(s.intro_heading || '')}" /></div>
          <div class="field"><label>Showcase Heading</label><input name="showcase_heading" value="${escapeHtml(s.showcase_heading || '')}" /></div>
          <div class="field field--full"><label>Meet BOOND Intro Copy</label><textarea name="intro_text">${escapeHtml(s.intro_text || '')}</textarea></div>
          <div class="field"><label>Brand Story Heading</label><input name="story_heading" value="${escapeHtml(s.story_heading || '')}" /></div>
          <div class="field"><label>Final CTA Heading</label><input name="cta_heading" value="${escapeHtml(s.cta_heading || '')}" /></div>
          <div class="field field--full"><label>Brand Story Paragraphs (blank line between paragraphs)</label><textarea name="story_paragraphs" style="min-height:130px">${escapeHtml(storyText)}</textarea></div>
          <div class="field field--full"><label>FAQ Items (one per line: Question || Answer)</label><textarea name="faq_raw" style="min-height:150px">${escapeHtml(faqText)}</textarea></div>
        </div>
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Contact, Social &amp; Analytics</h2></div>
        <div class="form-grid">
          <div class="field"><label>Contact Email</label><input name="contact_email" value="${escapeHtml(s.contact_email || '')}" /></div>
          <div class="field"><label>Contact Phone</label><input name="contact_phone" value="${escapeHtml(s.contact_phone || '')}" /></div>
          <div class="field"><label>WhatsApp Number (digits only, with 91)</label><input name="whatsapp_number" value="${escapeHtml(s.whatsapp_number || '')}" /></div>
          <div class="field"><label>Business Address</label><input name="business_address" value="${escapeHtml(s.business_address || '')}" /></div>
          <div class="field"><label>Instagram URL</label><input name="social_ig" value="${escapeHtml(s.social_links?.instagram || '')}" /></div>
          <div class="field"><label>GA4 Measurement ID (optional)</label><input name="analytics_measurement_id" value="${escapeHtml(s.analytics_measurement_id || '')}" placeholder="G-XXXXXXXXXX" /></div>
        </div>
      </div>

      <button type="submit" class="btn btn--saffron btn--lg">Save All Settings</button>
    </form>
  `;

  host.querySelector('#st-banner-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const up = await api.uploadImage(file);
      host.querySelector('#st-banner-url').value = up.url;
      host.querySelector('#st-banner-prev').src = up.url;
      toast('Banner uploaded! Click Save All Settings to publish.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  host.querySelector('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const storyParagraphs = f.story_paragraphs.value.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const faqItems = f.faq_raw.value
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.includes('||'))
      .map((line) => {
        const idx = line.indexOf('||');
        return { q: line.slice(0, idx).trim(), a: line.slice(idx + 2).trim() };
      });
    try {
      const out = await api.put('/api/admin/settings', {
        store_name: f.store_name.value.trim(),
        shipping_flat_inr: Number(f.shipping_flat_inr.value || 0),
        free_shipping_above_inr: Number(f.free_shipping_above_inr.value || 0),
        cod_enabled: f.cod_enabled.checked,
        online_payment_test_enabled: f.online_payment_test_enabled.checked,
        banner_url: f.banner_url.value.trim(),
        promo_bar_text: f.promo_bar_text.value.trim(),
        hero_heading: f.hero_heading.value.trim(),
        hero_subheading: f.hero_subheading.value.trim(),
        intro_heading: f.intro_heading.value.trim(),
        intro_text: f.intro_text.value.trim(),
        showcase_heading: f.showcase_heading.value.trim(),
        story_heading: f.story_heading.value.trim(),
        cta_heading: f.cta_heading.value.trim(),
        story_paragraphs: storyParagraphs,
        faq_items: faqItems,
        contact_email: f.contact_email.value.trim(),
        contact_phone: f.contact_phone.value.trim(),
        whatsapp_number: f.whatsapp_number.value.trim(),
        business_address: f.business_address.value.trim(),
        social_links: {
          ...(s.social_links || {}),
          instagram: f.social_ig.value.trim(),
          whatsapp: f.whatsapp_number.value.trim() ? `https://wa.me/${f.whatsapp_number.value.replace(/\D/g, '')}` : '',
        },
        analytics_measurement_id: f.analytics_measurement_id.value.trim(),
      });
      state.settings = out.settings;
      notify();
      toast('All storefront settings saved!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
