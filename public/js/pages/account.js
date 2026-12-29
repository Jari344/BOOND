import { api } from '../api.js';
import { state, mergeServerCartOnLogin, notify } from '../store.js';
import { escapeHtml, formatINR, formatDate, toast, INDIAN_STATES } from '../utils.js';
import { renderProductCard } from '../components.js';
import {
  initPillTabs,
  updatePillTabs,
  cardSkeletonHtml,
  withDelayedSkeleton,
  triggerHandoffEnter,
  runButtonProgress,
  hydrateProgressiveImages,
} from '../interactions.js';
import { refreshReveals } from '../parallax.js';

export function renderTrackPage(container, query = {}) {
  const preOrder = query.order || '';
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow">Real-Time Status</span>
        <h1>Track Your Order</h1>
        <p class="muted" style="margin:0">Enter your BOOND Order ID and the email or mobile number used at checkout.</p>
      </div>
    </section>
    <section class="section section--cream">
      <div class="container" style="max-width:740px">
        <div class="card">
          <form id="track-form" class="form-grid">
            <div class="field"><label for="tr-id">Order ID</label><input id="tr-id" name="order_number" required placeholder="BND-261229-XXXXXX" value="${escapeHtml(preOrder)}" /></div>
            <div class="field"><label for="tr-contact">Email or 10-Digit Mobile</label><input id="tr-contact" name="contact" placeholder="Used during checkout" value="${escapeHtml(state.user?.email || '')}" /></div>
            <div class="field field--full" style="margin-bottom:0"><button type="submit" class="btn btn--primary">Check Status</button></div>
          </form>
        </div>
        <div id="track-result" style="margin-top:1.25rem"></div>
      </div>
    </section>
  `;

  const form = container.querySelector('#track-form');
  const out = container.querySelector('#track-result');

  async function lookup() {
    const orderNum = form.order_number.value.trim().toUpperCase();
    const contact = form.contact.value.trim();
    if (!orderNum) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const { result: res, showedSkeleton } = await runButtonProgress(
        submitBtn,
        () => withDelayedSkeleton(out, () => cardSkeletonHtml(1), () => api.get(`/api/orders/track/${encodeURIComponent(orderNum)}?contact=${encodeURIComponent(contact)}`)),
        { loadingText: 'Checking...', successText: 'Found', errorText: 'Not Found' }
      );
      const o = res.order;
      out.innerHTML = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:1rem">
            <div><h3 style="margin:0">${escapeHtml(o.order_number)}</h3><span class="muted" style="font-size:0.84rem">Placed ${formatDate(o.created_at)}</span></div>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap">
              <span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span>
              <span class="badge badge--${escapeHtml(o.payment_status)}">Pay: ${escapeHtml(o.payment_status.replaceAll('_', ' '))}</span>
            </div>
          </div>
          ${o.items.map((it) => `
            <div class="summary-row" style="border-bottom:1px solid var(--line-light)">
              <span>${escapeHtml(it.product_name)} (${escapeHtml(it.variant_label)}) × ${it.quantity}</span>
              <strong>${formatINR(it.line_total_inr)}</strong>
            </div>
          `).join('')}
          <div class="summary-row summary-row--total"><span>Total</span><span>${formatINR(o.total_inr)}</span></div>
          ${o.courier_name || o.tracking_number ? `
            <div style="margin-top:1rem;padding:0.85rem 1rem;background:var(--bg-warm-2);border-radius:10px;border:1px solid var(--line-light)">
              <strong style="font-size:0.78rem;text-transform:uppercase;letter-spacing:0.06em;display:block;margin-bottom:0.2rem">Shipment Tracking</strong>
              ${o.courier_name ? `<span>Courier: <strong>${escapeHtml(o.courier_name)}</strong></span> ` : ''}
              ${o.tracking_number ? `<span style="margin-left:0.6rem">AWB: <code>${escapeHtml(o.tracking_number)}</code></span>` : ''}
            </div>
          ` : ''}
          <h4 style="margin:1.2rem 0 0.4rem">Status Timeline</h4>
          <div class="timeline">
            ${(o.history || []).map((h) => `
              <div class="timeline-item">
                <span class="timeline-dot"></span>
                <div><strong>${escapeHtml(h.status)}</strong><div class="muted" style="font-size:0.84rem">${escapeHtml(h.note)} · ${formatDate(h.created_at)}</div></div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      if (showedSkeleton) triggerHandoffEnter(out);
    } catch (err) {
      out.innerHTML = `<div class="empty-state-box"><p style="color:var(--status-danger);margin:0">${escapeHtml(err.message)}</p></div>`;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); lookup(); });
  if (preOrder && state.user) lookup();
}

export async function renderAccountPage(container, navigate, query = {}) {
  const showWishlistGuest = query.tab === 'wishlist' && !state.user;
  if (showWishlistGuest) {
    renderWishlistOnlyView(container);
    return;
  }
  if (!state.user) {
    renderAuthForms(container, navigate, query.mode === 'register' ? 'register' : 'login');
    return;
  }

  let orders = [];
  let addresses = [];
  try {
    const out = await withDelayedSkeleton(
      container,
      () => `<section class="page-hero"><div class="container"><div class="skel" style="height:36px;width:240px"></div></div></section><section class="section section--cream"><div class="container checkout-grid">${cardSkeletonHtml(2)}${cardSkeletonHtml(2)}</div></section>`,
      () => Promise.all([api.get('/api/account/orders'), api.get('/api/auth/me')])
    );
    const [oRes, meRes] = out.result;
    orders = oRes.orders || [];
    addresses = meRes.addresses || [];
  } catch (err) {
    toast(err.message, 'error');
  }

  const wishlistProducts = state.products.filter((p) => state.wishlistIds.includes(Number(p.id)));
  const activeTab = query.tab === 'wishlist' ? 'wishlist' : 'orders';

  container.innerHTML = `
    <section class="page-hero">
      <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem">
        <div>
          <span class="eyebrow">My Account</span>
          <h1>Namaste, ${escapeHtml(state.user.name)}.</h1>
          <p class="muted" style="margin:0">${escapeHtml(state.user.email)}</p>
        </div>
        <div style="display:flex;gap:0.65rem;flex-wrap:wrap">
          ${state.user.role === 'admin' ? '<a href="/admin" data-link class="btn btn--saffron btn--sm">Admin Console</a>' : ''}
          <button type="button" class="btn btn--glass-dark btn--sm" id="logout-btn">Sign Out</button>
        </div>
      </div>
    </section>

    <section class="section section--cream">
      <div class="container">
        <div class="chip-group" id="acct-tabs" role="tablist" style="margin-bottom:1.8rem">
          <button type="button" role="tab" class="chip ${activeTab === 'orders' ? 'is-active' : ''}" data-acct-tab="orders" aria-selected="${activeTab === 'orders'}">Orders (${orders.length})</button>
          <button type="button" role="tab" class="chip ${activeTab === 'wishlist' ? 'is-active' : ''}" data-acct-tab="wishlist" aria-selected="${activeTab === 'wishlist'}">Wishlist (${wishlistProducts.length})</button>
        </div>

        <div id="acct-wishlist-pane" ${activeTab !== 'wishlist' ? 'hidden' : ''}>
          ${wishlistProducts.length
            ? `<div class="product-grid">${wishlistProducts.map(renderProductCard).join('')}</div>`
            : `<div class="empty-state-box"><h3>Your wishlist is empty</h3><p class="muted">Tap the heart on any BOOND edition to save it here.</p><a href="/shop" data-link class="btn btn--primary btn--sm">Explore Editions</a></div>`}
        </div>

        <div id="acct-orders-pane" class="checkout-grid" ${activeTab !== 'orders' ? 'hidden' : ''}>
          <div>
            <h2 style="margin-bottom:1rem">Order History (${orders.length})</h2>
            ${orders.length ? orders.map((o) => `
              <div class="card" style="margin-bottom:1rem">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.6rem">
                  <strong>${escapeHtml(o.order_number)}</strong>
                  <div style="display:flex;gap:0.4rem">
                    <span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span>
                    <span class="badge badge--${escapeHtml(o.payment_status)}">${escapeHtml(o.payment_status.replaceAll('_', ' '))}</span>
                  </div>
                </div>
                <p class="muted" style="font-size:0.86rem;margin-bottom:0.65rem">${formatDate(o.created_at)} · ${o.items.length} item(s) · <strong>${formatINR(o.total_inr)}</strong></p>
                <a href="/track?order=${encodeURIComponent(o.order_number)}" data-link class="btn btn--ghost btn--sm">Track Details</a>
              </div>
            `).join('') : `
              <div class="empty-state-box">
                <h3>No orders yet</h3>
                <p class="muted">When you place an order, it will appear right here.</p>
                <a href="/shop" data-link class="btn btn--primary btn--sm">Start Shopping</a>
              </div>
            `}
          </div>

          <div style="display:flex;flex-direction:column;gap:1.1rem">
            <div class="card">
              <h3>Profile Settings</h3>
              <form id="profile-form">
                <div class="field"><label>Name</label><input name="name" value="${escapeHtml(state.user.name)}" required /></div>
                <div class="field"><label>Phone</label><input name="phone" value="${escapeHtml(state.user.phone || '')}" placeholder="10-digit mobile" /></div>
                <button type="submit" class="btn btn--primary btn--sm">Save Profile</button>
              </form>
            </div>

            <div class="card">
              <h3>Saved Addresses (${addresses.length})</h3>
              ${addresses.map((a) => `
                <div style="padding:0.65rem 0;border-bottom:1px solid var(--line-light);font-size:0.88rem;display:flex;justify-content:space-between;gap:0.5rem">
                  <div><strong>${escapeHtml(a.full_name)}</strong> (${escapeHtml(a.phone)})<br/>${escapeHtml(a.address_line)}, ${escapeHtml(a.city)}, ${escapeHtml(a.state)} - ${escapeHtml(a.pincode)}</div>
                  <button type="button" class="text-link-danger" data-del-addr="${a.id}">Delete</button>
                </div>
              `).join('') || '<p class="muted" style="font-size:0.86rem">No saved addresses yet.</p>'}
              <details class="smooth-accordion" style="margin-top:0.75rem">
                <summary style="cursor:pointer;color:var(--ink-dark);font-weight:600;font-size:0.9rem">+ Add New Address</summary>
                <div class="accordion-panel">
                  <form id="addr-form" style="margin-top:0.75rem">
                    <div class="field"><label>Full Name</label><input name="full_name" required /></div>
                    <div class="field"><label>Mobile</label><input name="phone" required /></div>
                    <div class="field"><label>Address</label><textarea name="address_line" required></textarea></div>
                    <div class="form-grid">
                      <div class="field"><label>City</label><input name="city" required /></div>
                      <div class="field"><label>PIN</label><input name="pincode" required maxlength="6" /></div>
                    </div>
                    <div class="field"><label>State</label><select name="state" required>${INDIAN_STATES.map((st) => `<option>${escapeHtml(st)}</option>`).join('')}</select></div>
                    <button type="submit" class="btn btn--primary btn--sm">Save Address</button>
                  </form>
                </div>
              </details>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  const tabsEl = container.querySelector('#acct-tabs');
  initPillTabs(tabsEl, { itemSelector: '.chip', activeClass: 'is-active', keyboardNav: true });
  container.querySelectorAll('[data-acct-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.acctTab;
      container.querySelectorAll('[data-acct-tab]').forEach((b) => {
        const act = b === btn;
        b.classList.toggle('is-active', act);
        b.setAttribute('aria-selected', act ? 'true' : 'false');
      });
      container.querySelector('#acct-orders-pane').hidden = next !== 'orders';
      container.querySelector('#acct-wishlist-pane').hidden = next !== 'wishlist';
      updatePillTabs(tabsEl);
      if (next === 'wishlist') {
        hydrateProgressiveImages(container);
        refreshReveals();
      }
    });
  });

  container.querySelector('#logout-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await runButtonProgress(btn, () => api.post('/api/auth/logout'), { loadingText: 'Signing out...', successText: 'Signed out', restoreOnSuccess: false });
    } catch { /* ignore */ }
    state.user = null;
    notify();
    toast('Signed out successfully.', 'info');
    navigate('/');
  });

  container.querySelector('#profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    try {
      const res = await runButtonProgress(
        btn,
        () => api.put('/api/account/profile', { name: e.target.name.value.trim(), phone: e.target.phone.value.trim() }),
        { loadingText: 'Saving...', successText: 'Saved', errorText: 'Retry' }
      );
      state.user = res.user;
      notify();
      toast('Profile updated!', 'success');
    } catch (err) { toast(err.message, 'error'); }
  });

  container.querySelector('#addr-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type="submit"]');
    try {
      await runButtonProgress(
        btn,
        () => api.post('/api/account/addresses', {
          full_name: f.full_name.value.trim(),
          phone: f.phone.value.trim(),
          address_line: f.address_line.value.trim(),
          city: f.city.value.trim(),
          state: f.state.value,
          pincode: f.pincode.value.trim(),
        }),
        { loadingText: 'Saving...', successText: 'Saved', errorText: 'Retry', restoreOnSuccess: false }
      );
      toast('Address saved!', 'success');
      renderAccountPage(container, navigate, query);
    } catch (err) { toast(err.message, 'error'); }
  });

  container.querySelectorAll('[data-del-addr]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api.del(`/api/account/addresses/${b.dataset.delAddr}`);
        renderAccountPage(container, navigate, query);
      } catch (err) { toast(err.message, 'error'); b.disabled = false; }
    })
  );
  hydrateProgressiveImages(container);
  refreshReveals();
}

function renderWishlistOnlyView(container) {
  const wishlistProducts = state.products.filter((p) => state.wishlistIds.includes(Number(p.id)));
  container.innerHTML = `
    <section class="page-hero">
      <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem">
        <div>
          <span class="eyebrow">Saved Editions</span>
          <h1>Your Wishlist (${wishlistProducts.length})</h1>
          <p class="muted" style="margin:0">Sign in to sync your saved BOOND editions across every device.</p>
        </div>
        <a href="/account?mode=login" data-link class="btn btn--light btn--sm">Sign In to Sync</a>
      </div>
    </section>
    <section class="section section--cream">
      <div class="container">
        ${wishlistProducts.length
          ? `<div class="product-grid">${wishlistProducts.map(renderProductCard).join('')}</div>`
          : `<div class="empty-state-box"><h3>No saved editions yet</h3><p class="muted">Tap the heart icon on any BOOND edition to build your wishlist.</p><a href="/shop" data-link class="btn btn--primary btn--sm">Shop Editions</a></div>`}
      </div>
    </section>
  `;
  hydrateProgressiveImages(container);
  refreshReveals();
}

function renderAuthForms(container, navigate, initialMode = 'login') {
  let mode = initialMode;

  container.innerHTML = `
    <section class="section section--cream pdp-section">
      <div class="container" style="max-width:440px">
        <div class="card" style="padding:2rem">
          <img src="/assets/brand/logo-nav.png" alt="BOOND" style="height:56px;margin:0 auto 1rem;border-radius:12px" />
          <div class="seg-control" id="auth-seg" role="tablist" aria-label="Account mode">
            <button type="button" role="tab" class="seg-control__tab ${mode === 'login' ? 'is-active' : ''}" data-auth-mode="login" aria-selected="${mode === 'login'}">Sign In</button>
            <button type="button" role="tab" class="seg-control__tab ${mode === 'register' ? 'is-active' : ''}" data-auth-mode="register" aria-selected="${mode === 'register'}">Create Account</button>
          </div>
          <h1 id="auth-title" style="text-align:center;font-size:1.65rem"></h1>
          <p id="auth-sub" class="muted" style="text-align:center;font-size:0.88rem;margin-bottom:1.25rem"></p>
          <form id="auth-form">
            <div id="auth-reg-fields">
              <div class="field"><label>Full Name</label><input name="name" placeholder="Your full name" /></div>
              <div class="field"><label>Mobile Number (optional)</label><input name="phone" type="tel" placeholder="10-digit mobile" /></div>
            </div>
            <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email" placeholder="you@example.com" /></div>
            <div class="field"><label>Password</label><input name="password" type="password" required minlength="6" autocomplete="current-password" placeholder="••••••••" /></div>
            <button type="submit" id="auth-submit-btn" class="btn btn--primary btn--block btn--lg"></button>
          </form>
          <p style="text-align:center;margin:1.15rem 0 0;font-size:0.8rem">
            <a href="/admin" data-link style="color:var(--ink-muted);font-weight:600">Store Admin Console →</a>
          </p>
        </div>
      </div>
    </section>
  `;

  const seg = container.querySelector('#auth-seg');
  const titleEl = container.querySelector('#auth-title');
  const subEl = container.querySelector('#auth-sub');
  const regFields = container.querySelector('#auth-reg-fields');
  const nameInput = regFields.querySelector('input[name="name"]');
  const passInput = container.querySelector('input[name="password"]');
  const submitBtn = container.querySelector('#auth-submit-btn');

  const syncMode = () => {
    const isReg = mode === 'register';
    seg.querySelectorAll('[data-auth-mode]').forEach((t) => {
      const active = t.dataset.authMode === mode;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    updatePillTabs(seg, { scrollIntoView: false });
    titleEl.textContent = isReg ? 'Create Your Account' : 'Sign In to BOOND';
    subEl.textContent = isReg ? 'Join BOOND for faster checkout, wishlist sync & order history.' : 'Track orders, save addresses & sync your bag.';
    regFields.hidden = !isReg;
    if (nameInput) nameInput.required = isReg;
    if (passInput) passInput.autocomplete = isReg ? 'new-password' : 'current-password';
    submitBtn.textContent = isReg ? 'Create Account' : 'Sign In';
  };

  initPillTabs(seg, { itemSelector: '.seg-control__tab', activeClass: 'is-active', keyboardNav: true });
  syncMode();

  seg.querySelectorAll('[data-auth-mode]').forEach((t) => {
    t.addEventListener('click', () => {
      if (mode === t.dataset.authMode) return;
      mode = t.dataset.authMode;
      syncMode();
    });
  });

  container.querySelector('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await runButtonProgress(
        submitBtn,
        () => mode === 'login'
          ? api.post('/api/auth/login', { email: f.email.value.trim(), password: f.password.value })
          : api.post('/api/auth/register', { name: f.name.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), password: f.password.value }),
        { loadingText: mode === 'login' ? 'Signing in...' : 'Creating...', successText: mode === 'login' ? 'Welcome back' : 'Created', errorText: 'Retry', restoreOnSuccess: false }
      );
      state.user = res.user;
      await mergeServerCartOnLogin();
      toast(`Welcome${mode === 'login' ? ' back' : ''}, ${res.user.name}!`, 'success');
      if (res.user.role === 'admin' && window.location.pathname === '/admin') navigate('/admin');
      else renderAccountPage(container, navigate);
    } catch (err) { toast(err.message, 'error'); }
  });
}
