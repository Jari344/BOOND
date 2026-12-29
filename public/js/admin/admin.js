import { api } from '../api.js';
import { state, notify } from '../store.js';
import { escapeHtml, formatINR, formatDate, renderStars, toast, openModal, closeModal, ORDER_STATUSES } from '../utils.js';
import { observeRollingNumbers } from '../motion.js';
import {
  initPillTabs,
  updatePillTabs,
  renderToggleSwitch,
  bindToggleSwitches,
  openOriginMenu,
  closeAllOriginMenus,
  renderOriginDropdownButton,
  bindOriginDropdownButton,
  runButtonProgress,
  openHoldConfirmModal,
  adminDashboardSkeletonHtml,
  tableSkeletonHtml,
  withDelayedSkeleton,
  triggerHandoffEnter,
  hydrateProgressiveImages,
} from '../interactions.js';
import {
  renderPackagingTab,
  renderSuppliersTab,
  renderShippingTab,
  renderReturnsTab,
  renderExpensesTab,
  renderReportsTab,
} from './business.js';
import { renderProductsTab } from './products.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'products', label: 'Products' },
  { id: 'media', label: 'Media Library' },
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
  { id: 'audit', label: 'Audit History' },
  { id: 'content', label: 'Content & Settings' },
];

let activeTab = 'overview';
let pendingBadge = 0;

export async function renderAdminPage(container, navigate) {
  document.body.classList.add('is-admin');

  // If storefront bootstrap failed on /admin, still check active session directly
  if (!state.loaded) {
    try {
      const me = await api.get('/api/auth/me');
      state.user = me.user || null;
      notify();
    } catch {
      state.user = null;
    }
  }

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
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:0.85rem;flex-wrap:wrap">
          <div class="admin-mobile-tabs" id="admin-mobile-tabs" role="tablist" aria-label="Admin sections" style="margin-bottom:0;flex:1;min-width:0">
            ${TABS.map((t) => `<button type="button" role="tab" aria-selected="${activeTab === t.id}" data-tab="${t.id}" class="${activeTab === t.id ? 'is-active' : ''}">${escapeHtml(t.label)}</button>`).join('')}
          </div>
          <div style="margin-left:auto">
            ${renderOriginDropdownButton({ id: 'admin-quick-menu-btn', label: state.user?.name ? `${String(state.user.name).split(/\s+/)[0]} · Actions` : 'Admin Actions', ariaLabel: 'Admin quick actions menu' })}
          </div>
        </div>
        <div id="admin-content"></div>
      </div>
    </div>
  `;

  const sideNav = container.querySelector('#admin-nav');
  const mobileTabs = container.querySelector('#admin-mobile-tabs');
  initPillTabs(sideNav, { itemSelector: 'button[data-tab]', activeClass: 'is-active', keyboardNav: true });
  initPillTabs(mobileTabs, { itemSelector: 'button[data-tab]', activeClass: 'is-active', keyboardNav: true });

  const doSignOut = async (btn) => {
    try {
      if (btn) {
        await runButtonProgress(btn, () => api.post('/api/auth/logout'), { loadingText: 'Signing out...', successText: 'Signed out', restoreOnSuccess: false });
      } else {
        await api.post('/api/auth/logout');
      }
    } catch {
      // Clear local state even if server logout fails
    }
    state.user = null;
    notify();
    renderAdminLogin(container, navigate);
  };

  const switchTab = (tabId) => {
    closeAllOriginMenus({ restoreFocus: false });
    activeTab = tabId;
    container.querySelectorAll('[data-tab]').forEach((b) => {
      const isAct = b.dataset.tab === tabId;
      b.classList.toggle('is-active', isAct);
      if (b.getAttribute('role') === 'tab') b.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    updatePillTabs(sideNav, { scrollIntoView: false });
    updatePillTabs(mobileTabs, { scrollIntoView: true });
    loadTabContent(container.querySelector('#admin-content'), container, navigate);
  };

  container.querySelector('#admin-quick-menu-btn')?.addEventListener('click', (e) => {
    openOriginMenu({
      trigger: e.currentTarget,
      align: 'end',
      ariaLabel: 'Admin quick actions',
      headerHtml: `<strong>${escapeHtml(state.user?.name || 'Administrator')}</strong><span>${escapeHtml(state.user?.email || '')}</span>`,
      items: [
        { label: 'View Storefront ↗', href: '/', spa: true },
        { label: 'Media Library', onSelect: () => switchTab('media') },
        { label: 'Audit History', onSelect: () => switchTab('audit') },
        { label: 'Store Settings', onSelect: () => switchTab('content') },
        { type: 'separator' },
        { label: 'Export Orders CSV', href: '/api/admin/export/orders', download: true },
        { label: 'Export Products CSV', href: '/api/admin/export/products', download: true },
        { type: 'separator' },
        { label: 'Sign Out', danger: true, onSelect: () => doSignOut(null) },
      ],
    });
  });

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  container.querySelector('#admin-logout-btn')?.addEventListener('click', (e) => doSignOut(e.currentTarget));

  await loadTabContent(container.querySelector('#admin-content'), container, navigate);
}

function renderAdminLogin(container, navigate) {
  container.innerHTML = `
    <div class="admin-login-wrap">
      <div class="admin-login-card">
        <img src="/assets/brand/logo-nav.png" alt="BOOND official logo" />
        <h1>Admin Sign In</h1>
        <p class="muted" style="font-size:0.9rem;margin-bottom:1.35rem">Secure dashboard access for BOOND store administrators.</p>
        ${state.user && state.user.role !== 'admin' ? `<p style="color:var(--status-danger);font-size:0.86rem;background:var(--status-danger-bg);padding:0.6rem;border-radius:10px">Signed in as ${escapeHtml(state.user.email)} (customer). Please sign in with an admin account.</p>` : ''}
        <p id="admin-login-error" role="alert" style="display:none;color:var(--status-danger);font-size:0.86rem;background:var(--status-danger-bg);padding:0.65rem;border-radius:10px;margin-bottom:0.9rem;text-align:left"></p>
        <form id="admin-login-form" style="text-align:left">
          <div class="field"><label for="adm-email">Admin Email</label><input id="adm-email" name="email" type="email" autocomplete="username" required placeholder="you@boond.in" /></div>
          <div class="field"><label for="adm-pass">Password</label><input id="adm-pass" name="password" type="password" autocomplete="current-password" required placeholder="••••••••" /></div>
          <button type="submit" id="admin-login-submit" class="btn btn--primary btn--block btn--lg">Sign In to Console</button>
        </form>
        <div style="margin-top:1.15rem">
          <a href="/" data-link style="font-size:0.88rem;color:var(--accent-dark);font-weight:700">← Back to BOOND Store</a>
        </div>
      </div>
    </div>
  `;
  container.querySelector('#admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = container.querySelector('#admin-login-submit');
    const errBox = container.querySelector('#admin-login-error');
    if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
    try {
      const res = await runButtonProgress(
        btn,
        async () => {
          const out = await api.post('/api/auth/login', {
            email: f.email.value.trim(),
            password: f.password.value,
            admin_only: true,
          });
          if (!out.user || out.user.role !== 'admin') {
            throw new Error('This account does not have admin privileges.');
          }
          return out;
        },
        { loadingText: 'Signing in...', successText: 'Authenticated', errorText: 'Sign-in Failed', restoreOnSuccess: false }
      );
      state.user = res.user;
      notify();
      toast(res.user.must_change_password ? 'Please set a new password to continue.' : 'Welcome to BOOND Admin!', 'success');
      renderAdminPage(container, navigate);
    } catch (err) {
      if (errBox) { errBox.textContent = err.message || 'Sign-in failed.'; errBox.style.display = 'block'; }
      toast(err.message || 'Sign-in failed.', 'error');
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
    try {
      await api.post('/api/auth/logout');
    } catch {
      // Clear local state even if server logout fails
    }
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
    const submitBtn = f.querySelector('button[type="submit"]');
    try {
      const res = await runButtonProgress(
        submitBtn,
        () => api.post('/api/admin/change-password', {
          current_password: f.current_password.value,
          new_password: f.new_password.value,
        }),
        { loadingText: 'Updating...', successText: 'Updated', errorText: 'Retry', restoreOnSuccess: false }
      );
      state.user = res.user;
      notify();
      toast('Password updated! Welcome to BOOND Admin.', 'success');
      renderAdminPage(container, navigate);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function loadTabContent(host, rootContainer, navigate) {
  try {
    const runTab = () => {
      if (activeTab === 'overview') return renderOverviewTab(host);
      if (activeTab === 'products') return renderProductsTab(host);
      if (activeTab === 'media') return renderMediaTab(host);
      if (activeTab === 'packaging') return renderPackagingTab(host);
      if (activeTab === 'suppliers') return renderSuppliersTab(host);
      if (activeTab === 'orders') return renderOrdersTab(host);
      if (activeTab === 'shipping') return renderShippingTab(host);
      if (activeTab === 'returns') return renderReturnsTab(host);
      if (activeTab === 'expenses') return renderExpensesTab(host);
      if (activeTab === 'customers') return renderCustomersTab(host);
      if (activeTab === 'coupons') return renderCouponsTab(host);
      if (activeTab === 'reviews') return renderReviewsTab(host);
      if (activeTab === 'messages') return renderMessagesTab(host);
      if (activeTab === 'reports') return renderReportsTab(host);
      if (activeTab === 'audit') return renderAuditTab(host);
      if (activeTab === 'content') return renderContentSettingsTab(host);
      return Promise.resolve();
    };
    const { showedSkeleton } = await withDelayedSkeleton(
      host,
      adminDashboardSkeletonHtml,
      runTab,
      { delayMs: 110, minShowMs: 170 }
    );
    if (showedSkeleton) triggerHandoffEnter(host);
    hydrateProgressiveImages(host);
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      notify();
      toast('Your admin session expired. Please sign in again.', 'error');
      renderAdminLogin(rootContainer || host.closest('.admin-shell')?.parentElement || host, navigate);
      return;
    }
    if (err.data?.must_change_password) {
      state.user = { ...(state.user || {}), must_change_password: true };
      notify();
      renderForcePasswordChange(rootContainer || host.closest('.admin-shell')?.parentElement || host, navigate);
      return;
    }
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
          <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(12,12,15,0.1)" stroke-dasharray="${t === 0 ? '' : '4 4'}"/>
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#6E6C66" font-size="11">₹${val}</text>
        `;
      }).join('')}
      ${series.map((d, i) => {
        const x = padL + i * (plotW / series.length) + 5;
        const barH = Math.max(2, (Number(d.revenue || 0) / maxVal) * plotH);
        const y = padT + plotH - barH;
        const fill = d.revenue > 0 ? '#E07A22' : 'rgba(12,12,15,0.1)';
        return `
          <g>
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${fill}">
              <title>${escapeHtml(d.day)}: ${formatINR(d.revenue)} (${d.orders} order(s))</title>
            </rect>
            ${i % 2 === 0 || series.length <= 7 ? `<text x="${x + barW / 2}" y="${h - 10}" text-anchor="middle" fill="#6E6C66" font-size="10.5">${escapeHtml(d.label)}</text>` : ''}
          </g>
        `;
      }).join('')}
    </svg>
  `;
}

function formatPersistenceEngine(engine) {
  if (engine === 'mongodb') return 'MongoDB Atlas';
  if (engine === 'local_docdb') return 'Local Document DB';
  return String(engine || 'Document DB');
}

function formatStorageLabel(mode) {
  if (mode === 'vercel_blob') return 'Vercel Blob';
  if (mode === 'local_disk_dev') return 'Local Disk (Dev)';
  if (mode === 'unconfigured_vercel_blob') return 'Blob Unconfigured';
  return String(mode || 'Media Storage');
}

async function renderOverviewTab(host) {
  const data = await api.get('/api/admin/dashboard');
  const st = data.stats;
  const p = data.persistence || {};
  pendingBadge = st.pendingOrders;

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Dashboard Overview</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Live metrics from ${escapeHtml(formatPersistenceEngine(p.engine))} · Media: ${escapeHtml(formatStorageLabel(p.media_storage))}.</p>
      </div>
      <div style="display:flex;gap:0.45rem;flex-wrap:wrap">
        <span class="badge badge--${p.persistent_production ? 'Delivered' : 'Pending'}">${escapeHtml(formatPersistenceEngine(p.engine))}</span>
        <span class="badge badge--${p.media_storage === 'vercel_blob' ? 'Delivered' : 'Confirmed'}">${escapeHtml(formatStorageLabel(p.media_storage))}</span>
        <span class="badge badge--Confirmed">INR (₹)</span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--blue"><div class="kpi-card__label">Total Sales</div><div class="kpi-card__value" data-roll-number="${st.totalSales}" data-roll-format="inr">${formatINR(st.totalSales)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Est. Net Profit</div><div class="kpi-card__value" data-roll-number="${st.netProfitEstimate ?? st.totalSales}" data-roll-format="inr">${formatINR(st.netProfitEstimate ?? st.totalSales)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Total Orders</div><div class="kpi-card__value" data-roll-number="${st.totalOrders}">${st.totalOrders}</div></div>
      <div class="kpi-card kpi-card--warn"><div class="kpi-card__label">Pending Orders</div><div class="kpi-card__value" data-roll-number="${st.pendingOrders}">${st.pendingOrders}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Expenses</div><div class="kpi-card__value" data-roll-number="${st.totalExpenses || 0}" data-roll-format="inr">${formatINR(st.totalExpenses || 0)}</div></div>
      <div class="kpi-card ${st.openReturnsCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Open Returns</div><div class="kpi-card__value" data-roll-number="${st.openReturnsCount || 0}">${st.openReturnsCount || 0}</div></div>
      <div class="kpi-card ${st.lowStockCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Low Product Stock</div><div class="kpi-card__value" data-roll-number="${st.lowStockCount}">${st.lowStockCount}</div></div>
      <div class="kpi-card ${st.lowPackagingCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Low Packaging</div><div class="kpi-card__value" data-roll-number="${st.lowPackagingCount || 0}">${st.lowPackagingCount || 0}</div></div>
    </div>

    <div class="admin-2col">
      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Sales Overview (Last 14 Days)</h2></div>
        ${renderSalesSvgChart(data.chartSeries || [])}
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Low-Stock Products</h2></div>
        ${data.lowStockProducts.length ? data.lowStockProducts.map((p) => `
          <div style="display:flex;align-items:center;gap:0.75rem;padding:0.55rem 0;border-bottom:1px solid var(--line-light)">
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
  observeRollingNumbers(host);
}

/* ==================== MEDIA LIBRARY (VERCEL BLOB / LOCAL DEV) ==================== */
function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

async function renderMediaTab(host) {
  const data = await api.get('/api/admin/media');
  const assets = data.assets || [];
  const storage = data.storage || {};
  const isBlob = storage.provider === 'vercel_blob';
  const unconfigured = storage.provider === 'unconfigured_vercel_blob';
  let folder = 'products';

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Media Library (${assets.length})</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">
          Uploaded images persisted via <strong>${escapeHtml(formatStorageLabel(storage.provider))}</strong>
          ${storage.access ? ` · Access: ${escapeHtml(storage.access)}` : ''}
          · Max ${Math.round(Number(storage.max_upload_bytes || 4 * 1024 * 1024) / (1024 * 1024))} MB
        </p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap;align-items:center">
        <span class="badge ${isBlob ? 'badge--Delivered' : (unconfigured ? 'badge--Cancelled' : 'badge--Pending')}">
          ${isBlob ? 'Vercel Blob Active' : (unconfigured ? 'Token Required on Vercel' : 'Local Dev Storage')}
        </span>
        <select id="media-folder-sel" aria-label="Upload folder" style="padding:0.44rem 0.7rem;border-radius:999px;border:1px solid var(--line-light-strong);background:#fff;font-size:0.82rem">
          <option value="products">Folder: products</option>
          <option value="gallery">Folder: gallery</option>
          <option value="banners">Folder: banners</option>
          <option value="brand">Folder: brand</option>
        </select>
        <label class="btn btn--primary btn--sm" style="cursor:pointer">
          + Upload Media
          <input type="file" id="media-upload-input" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
        </label>
      </div>
    </div>

    ${unconfigured ? `
      <div class="admin-panel" style="border-color:var(--status-danger);background:var(--status-danger-bg);color:var(--status-danger)">
        <strong>Vercel Blob is not configured.</strong> Add the server-side Blob read/write token in your Vercel project environment variables to enable persistent production image uploads.
      </div>
    ` : ''}

    <div id="media-upload-progress" class="admin-panel" style="display:none">
      <div class="upload-progress">
        <div class="upload-progress__row">
          <span id="media-up-label">Uploading...</span>
          <strong id="media-up-pct">0%</strong>
        </div>
        <div class="upload-progress__track"><div class="upload-progress__fill" id="media-up-fill"></div></div>
      </div>
    </div>

    <div class="admin-panel">
      ${assets.length ? `
        <div class="media-library-grid">
          ${assets.map((a) => `
            <article class="media-card">
              <div class="media-card__thumb img-shell">
                <img src="${escapeHtml(a.url)}" alt="${escapeHtml(a.original_name || 'Uploaded media')}" loading="lazy" />
              </div>
              <div class="media-card__body">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:0.35rem">
                  <span class="badge ${a.in_use ? 'badge--Delivered' : 'badge--Pending'}">${a.in_use ? 'In Use' : 'Unused'}</span>
                  <span class="muted tabular-nums">${formatBytes(a.size_bytes)}</span>
                </div>
                <strong style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(a.original_name || a.pathname || a.url)}">${escapeHtml(a.original_name || a.pathname || 'Asset')}</strong>
                <span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(a.mime || '')} · ${escapeHtml(a.storage || '')}</span>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.35rem;margin-top:0.25rem">
                  <button type="button" class="btn btn--ghost btn--sm" data-media-copy="${escapeHtml(a.url)}">Copy URL</button>
                  <label class="btn btn--ghost btn--sm" style="cursor:pointer;justify-content:center">
                    Replace
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-media-replace="${escapeHtml(a.url)}" hidden />
                  </label>
                  <button type="button" class="btn btn--danger btn--sm" style="grid-column:1/-1" data-media-del="${escapeHtml(a.url)}" data-media-inuse="${a.in_use ? '1' : '0'}">Delete Asset</button>
                </div>
              </div>
            </article>
          `).join('')}
        </div>
      ` : '<p class="muted" style="margin:0">No uploaded media assets yet. Upload product photos, gallery images, or banners above.</p>'}
    </div>
  `;

  hydrateProgressiveImages(host);

  const folderSel = host.querySelector('#media-folder-sel');
  folderSel?.addEventListener('change', () => { folder = folderSel.value || 'products'; });

  const progWrap = host.querySelector('#media-upload-progress');
  const progLabel = host.querySelector('#media-up-label');
  const progPct = host.querySelector('#media-up-pct');
  const progFill = host.querySelector('#media-up-fill');
  const setProgress = (label, pct) => {
    progWrap.style.display = 'block';
    progLabel.textContent = label;
    progPct.textContent = `${pct}%`;
    progFill.style.transform = `scaleX(${Math.max(0, Math.min(100, pct)) / 100})`;
  };

  host.querySelector('#media-upload-input')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    if (!files.length) return;
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        await api.uploadImage(f, {
          folder,
          onProgress: (pct) => setProgress(`Uploading ${i + 1}/${files.length}: ${f.name}`, pct),
        });
      }
      toast(`Uploaded ${files.length} image(s)!`, 'success');
      renderMediaTab(host);
    } catch (err) {
      progWrap.style.display = 'none';
      toast(err.message, 'error');
    }
    e.target.value = '';
  });

  host.querySelectorAll('[data-media-copy]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.mediaCopy);
        toast('Media URL copied!', 'success');
      } catch {
        toast(btn.dataset.mediaCopy, 'info');
      }
    })
  );

  host.querySelectorAll('[data-media-replace]').forEach((inp) =>
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const oldUrl = inp.dataset.mediaReplace;
      try {
        const res = await api.replaceImage(file, oldUrl, {
          folder,
          onProgress: (pct) => setProgress(`Replacing asset with ${file.name}`, pct),
        });
        toast(`Replacement uploaded (${res.url}). Link it inside your product or banner.`, 'success');
        renderMediaTab(host);
      } catch (err) {
        progWrap.style.display = 'none';
        toast(err.message, 'error');
      }
    })
  );

  host.querySelectorAll('[data-media-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const url = btn.dataset.mediaDel;
      const inUse = btn.dataset.mediaInuse === '1';
      if (inUse) {
        toast('This image is referenced by a product or banner. Unlink it first before deleting.', 'error');
        return;
      }
      openHoldConfirmModal({
        title: 'Delete Media Asset',
        description: 'This permanently deletes the uploaded file from storage and removes its media record.',
        detailHtml: `<code style="word-break:break-all">${escapeHtml(url)}</code>`,
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del('/api/admin/media', { url });
            toast('Media asset deleted.', 'info');
            renderMediaTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    })
  );
}

/* ==================== AUDIT HISTORY ==================== */
async function renderAuditTab(host) {
  let entityFilter = '';
  const ENTITY_OPTIONS = [
    { value: '', label: 'All Entities', triggerLabel: 'Filter: All' },
    { value: 'auth', label: 'Auth / Security', triggerLabel: 'Filter: Auth' },
    { value: 'product', label: 'Products', triggerLabel: 'Filter: Products' },
    { value: 'category', label: 'Categories', triggerLabel: 'Filter: Categories' },
    { value: 'media', label: 'Media / Blob', triggerLabel: 'Filter: Media' },
    { value: 'order', label: 'Orders', triggerLabel: 'Filter: Orders' },
    { value: 'coupon', label: 'Coupons', triggerLabel: 'Filter: Coupons' },
    { value: 'review', label: 'Reviews', triggerLabel: 'Filter: Reviews' },
    { value: 'settings', label: 'Settings / CMS', triggerLabel: 'Filter: Settings' },
    { value: 'supplier', label: 'Suppliers', triggerLabel: 'Filter: Suppliers' },
    { value: 'expense', label: 'Expenses', triggerLabel: 'Filter: Expenses' },
    { value: 'return', label: 'Returns', triggerLabel: 'Filter: Returns' },
  ];

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Audit History</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Immutable log of critical admin mutations, pricing edits, stock changes, and uploads.</p>
      </div>
      ${renderOriginDropdownButton({ id: 'audit-entity-btn', label: 'Filter: All', ariaLabel: 'Filter audit logs by entity type' })}
    </div>
    <div class="admin-panel" id="audit-table-host"></div>
  `;

  async function load() {
    const params = new URLSearchParams({ limit: '150' });
    if (entityFilter) params.set('entity_type', entityFilter);
    const target = host.querySelector('#audit-table-host');
    const { result: res, showedSkeleton } = await withDelayedSkeleton(
      target,
      () => tableSkeletonHtml(6),
      () => api.get(`/api/admin/audit-logs?${params.toString()}`),
      { delayMs: 90, minShowMs: 160 }
    );
    const logs = res.logs || [];
    if (!logs.length) {
      target.innerHTML = '<p class="muted" style="margin:0">No audit entries found for this filter yet.</p>';
      return;
    }
    target.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr></thead>
          <tbody>
            ${logs.map((l) => `
              <tr>
                <td style="white-space:nowrap;font-size:0.8rem">${formatDate(l.created_at)}</td>
                <td><strong>${escapeHtml(l.actor_name || 'System')}</strong><div class="muted" style="font-size:0.75rem">${escapeHtml(l.actor_email || '')}</div></td>
                <td><code style="font-size:0.78rem">${escapeHtml(l.action || '')}</code></td>
                <td><span class="badge badge--Confirmed">${escapeHtml(l.entity_type || 'system')}</span>${l.entity_id ? ` <span class="muted">#${escapeHtml(String(l.entity_id))}</span>` : ''}</td>
                <td style="max-width:340px">${escapeHtml(l.summary || '')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    if (showedSkeleton) triggerHandoffEnter(target);
  }

  bindOriginDropdownButton(host.querySelector('#audit-entity-btn'), {
    align: 'end',
    ariaLabel: 'Filter audit logs by entity type',
    getValue: () => entityFilter,
    options: ENTITY_OPTIONS,
    onChange: (val) => {
      entityFilter = val;
      load();
    },
  });

  await load();
}

/* ==================== TAB 2: PRODUCTS & CATEGORIES (see ./products.js) ==================== */

/* ==================== TAB 3: ORDERS ==================== */
async function renderOrdersTab(host) {
  let statusFilter = '';
  let searchQ = '';

  host.innerHTML = `
    <div class="admin-topbar">
      <h1>Orders Management</h1>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap;align-items:center">
        <input type="search" id="ord-search" placeholder="Search ID, name, phone..." style="padding:0.5rem 0.85rem;border-radius:999px;border:1.5px solid var(--boond-border-strong);background:#fff" />
        ${renderOriginDropdownButton({ id: 'ord-status-btn', label: 'Status: All', ariaLabel: 'Filter orders by status' })}
      </div>
    </div>
    <div class="admin-panel" id="orders-table-host"></div>
  `;

  async function load() {
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (searchQ) params.set('search', searchQ);
    const target = host.querySelector('#orders-table-host');
    const { result: res, showedSkeleton } = await withDelayedSkeleton(
      target,
      () => tableSkeletonHtml(5),
      () => api.get(`/api/admin/orders?${params.toString()}`),
      { delayMs: 90, minShowMs: 160 }
    );
    const orders = res.orders || [];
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
    if (showedSkeleton) triggerHandoffEnter(target);
    target.querySelectorAll('[data-open-ord]').forEach((b) =>
      b.addEventListener('click', () => {
        const order = orders.find((x) => x.id === Number(b.dataset.openOrd));
        if (order) openOrderModal(order, load);
      })
    );
  }

  bindOriginDropdownButton(host.querySelector('#ord-status-btn'), {
    align: 'end',
    ariaLabel: 'Filter orders by status',
    getValue: () => statusFilter,
    options: [
      { value: '', label: 'All Statuses', triggerLabel: 'Status: All' },
      ...ORDER_STATUSES.map((s) => ({ value: s, label: s, triggerLabel: `Status: ${s}` })),
    ],
    onChange: (val) => {
      statusFilter = val;
      load();
    },
  });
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
        ${order.payment_method === 'COD' ? `<div style="margin-bottom:0.95rem">${renderToggleSwitch({ id: 'ord-cod-paid', name: 'mark_cod_paid', checked: false, label: 'Mark COD cash collected', description: 'Enable once payment is received on delivery.' })}</div>` : ''}
        <p class="muted" style="font-size:0.78rem;margin:0 0 0.85rem">Note: Cancelling automatically restores stock. Marking Refunded issues a test-mode refund ID for verified online payments.</p>
        <button type="submit" class="btn btn--primary btn--block">Update Order Status</button>
      </form>
    `,
    {
      wide: true,
      onMount: (root) => {
        bindToggleSwitches(root);
        root.querySelector('#ord-update-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const nextStatus = f.status.value;
          const payload = {
            status: nextStatus,
            courier_name: f.courier_name.value.trim(),
            tracking_number: f.tracking_number.value.trim(),
            note: f.note.value.trim(),
            mark_cod_paid: f.mark_cod_paid?.checked || false,
          };
          const executeUpdate = async () => {
            await api.patch(`/api/admin/orders/${order.id}/status`, payload);
            toast('Order status updated!', 'success');
            onUpdated();
          };

          const isSensitive =
            (nextStatus === 'Cancelled' || nextStatus === 'Refunded') && nextStatus !== order.order_status;
          if (isSensitive) {
            openHoldConfirmModal({
              title: nextStatus === 'Refunded' ? `Issue Refund — ${order.order_number}` : `Cancel Order — ${order.order_number}`,
              description: nextStatus === 'Refunded'
                ? 'This marks the order Refunded and triggers a test-mode refund ID for verified online payments.'
                : 'This cancels the order and automatically restores item stock back to inventory.',
              detailHtml: `<strong>${escapeHtml(order.customer_name)}</strong> · ${formatINR(order.total_inr)} · Status → <strong>${escapeHtml(nextStatus)}</strong>`,
              confirmLabel: nextStatus === 'Refunded' ? 'Hold to Issue Refund' : 'Hold to Cancel Order',
              loadingText: nextStatus === 'Refunded' ? 'Refunding...' : 'Cancelling...',
              successText: nextStatus === 'Refunded' ? 'Refunded' : 'Cancelled',
              onConfirm: async () => {
                try {
                  await executeUpdate();
                } catch (err) {
                  toast(err.message, 'error');
                  throw err;
                }
              },
            });
            return;
          }

          const submitBtn = f.querySelector('button[type="submit"]');
          try {
            await runButtonProgress(submitBtn, executeUpdate, {
              loadingText: 'Updating...',
              successText: 'Updated',
              errorText: 'Retry',
              restoreOnSuccess: false,
            });
            closeModal();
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
      try {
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
      } catch (err) {
        toast(err.message, 'error');
      }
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
                  <div style="display:flex;gap:0.6rem;align-items:center">
                    ${renderToggleSwitch({
                      compact: true,
                      checked: Boolean(c.is_active),
                      ariaLabel: `Toggle coupon ${c.code}`,
                      dataAttrs: { 'toggle-cp': c.id },
                    })}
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
  bindToggleSwitches(host);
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
            const submitBtn = f.querySelector('button[type="submit"]');
            try {
              await runButtonProgress(
                submitBtn,
                () => api.post('/api/admin/coupons', {
                  code: f.code.value.trim().toUpperCase(),
                  type: f.type.value,
                  value: Number(f.value.value),
                  min_order_inr: Number(f.min_order_inr.value || 0),
                  max_discount_inr: Number(f.max_discount_inr.value || 0),
                  usage_limit: Number(f.usage_limit.value || 0),
                  expires_at: f.expires_at.value,
                  description: f.description.value.trim(),
                }),
                { loadingText: 'Creating...', successText: 'Created', errorText: 'Retry', restoreOnSuccess: false }
              );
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
  host.querySelectorAll('[data-toggle-cp]').forEach((inp) =>
    inp.addEventListener('change', async () => {
      const nextActive = inp.checked;
      inp.disabled = true;
      try {
        await api.put(`/api/admin/coupons/${inp.dataset.toggleCp}`, { is_active: nextActive });
        toast(nextActive ? 'Coupon activated.' : 'Coupon paused.', 'info');
        renderCouponsTab(host);
      } catch (err) {
        inp.checked = !nextActive;
        inp.disabled = false;
        toast(err.message, 'error');
      }
    })
  );
  host.querySelectorAll('[data-del-cp]').forEach((b) =>
    b.addEventListener('click', () => {
      const coupon = coupons.find((x) => x.id === Number(b.dataset.delCp));
      openHoldConfirmModal({
        title: `Delete Coupon ${coupon?.code || ''}`,
        description: 'This permanently deletes the coupon code so customers can no longer apply it.',
        detailHtml: coupon ? `<strong>${escapeHtml(coupon.code)}</strong> · Used ${coupon.used_count} time(s)` : '',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/coupons/${b.dataset.delCp}`);
            toast('Coupon deleted.', 'info');
            renderCouponsTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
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
                    <div style="display:flex;gap:0.55rem;align-items:center">
                      ${renderToggleSwitch({
                        compact: true,
                        checked: Boolean(r.is_approved),
                        ariaLabel: `Toggle visibility for review by ${r.author_name}`,
                        dataAttrs: { 'rev-tog': r.id },
                      })}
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
  bindToggleSwitches(host);
  host.querySelectorAll('[data-rev-tog]').forEach((inp) =>
    inp.addEventListener('change', async () => {
      const nextApproved = inp.checked;
      inp.disabled = true;
      try {
        await api.patch(`/api/admin/reviews/${inp.dataset.revTog}`, { is_approved: nextApproved });
        toast(nextApproved ? 'Review visible on storefront.' : 'Review hidden.', 'info');
        renderReviewsTab(host);
      } catch (err) {
        inp.checked = !nextApproved;
        inp.disabled = false;
        toast(err.message, 'error');
      }
    })
  );
  host.querySelectorAll('[data-rev-del]').forEach((b) =>
    b.addEventListener('click', () => {
      const review = reviews.find((x) => x.id === Number(b.dataset.revDel));
      openHoldConfirmModal({
        title: 'Delete Customer Review',
        description: 'This permanently removes the review from your store database.',
        detailHtml: review ? `<strong>${escapeHtml(review.author_name)}</strong> on ${escapeHtml(review.product_name || 'product')}` : '',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/reviews/${b.dataset.revDel}`);
            toast('Review deleted.', 'info');
            renderReviewsTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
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
      try {
        await api.patch(`/api/admin/messages/${sel.dataset.msgSt}`, { status: sel.value });
        toast('Message status updated.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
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
          <div class="field">
            ${renderToggleSwitch({
              id: 'st-cod',
              name: 'cod_enabled',
              checked: Boolean(s.cod_enabled),
              label: 'Enable Cash on Delivery (COD)',
              description: 'Allow buyers to pay cash or UPI on delivery.',
            })}
          </div>
          <div class="field">
            ${renderToggleSwitch({
              id: 'st-onl',
              name: 'online_payment_test_enabled',
              checked: Boolean(s.online_payment_test_enabled),
              label: 'Enable Online Payment (Test Mode)',
              description: 'Simulated HMAC-verified gateway checkout.',
            })}
          </div>
          <div class="field field--full">
            <label>Official Banner Image (Upload or URL)</label>
            <div class="upload-zone">
              <img id="st-banner-prev" src="${escapeHtml(s.banner_url || '/assets/brand/banner.webp')}" alt="" style="width:120px;height:68px" />
              <div style="flex:1;min-width:180px">
                <input name="banner_url" id="st-banner-url" value="${escapeHtml(s.banner_url || '/assets/brand/banner.webp')}" style="margin-bottom:0.4rem" />
                <input type="file" id="st-banner-file" accept="image/png,image/jpeg,image/webp" />
                <div class="upload-progress" id="st-banner-prog" style="display:none">
                  <div class="upload-progress__row"><span>Uploading banner...</span><strong id="st-banner-pct">0%</strong></div>
                  <div class="upload-progress__track"><div class="upload-progress__fill" id="st-banner-fill"></div></div>
                </div>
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

  bindToggleSwitches(host);

  host.querySelector('#st-banner-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const prog = host.querySelector('#st-banner-prog');
    const pctEl = host.querySelector('#st-banner-pct');
    const fillEl = host.querySelector('#st-banner-fill');
    try {
      if (prog) prog.style.display = 'flex';
      const up = await api.uploadImage(file, {
        folder: 'banners',
        onProgress: (pct) => {
          if (pctEl) pctEl.textContent = `${pct}%`;
          if (fillEl) fillEl.style.transform = `scaleX(${pct / 100})`;
        },
      });
      host.querySelector('#st-banner-url').value = up.url;
      host.querySelector('#st-banner-prev').src = up.url;
      toast('Banner uploaded! Click Save All Settings to publish.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      window.setTimeout(() => { if (prog) prog.style.display = 'none'; }, 600);
    }
  });

  host.querySelector('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const submitBtn = f.querySelector('button[type="submit"]');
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
      const out = await runButtonProgress(
        submitBtn,
        () => api.put('/api/admin/settings', {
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
        }),
        { loadingText: 'Saving Settings...', successText: 'All Saved', errorText: 'Save Failed' }
      );
      state.settings = out.settings;
      notify();
      toast('All storefront settings saved!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
