import { api } from '../api.js';
import { state, updateCartQty, removeFromCart, getCartSubtotal, setCouponCode } from '../store.js';
import { escapeHtml, formatINR, toast } from '../utils.js';
import { cardSkeletonHtml, withDelayedSkeleton, hydrateProgressiveImages, runButtonProgress } from '../interactions.js';

export function renderCartDrawer() {
  const body = document.getElementById('cart-drawer-body');
  const foot = document.getElementById('cart-drawer-foot');
  const countEl = document.getElementById('cart-drawer-count');
  if (!body || !foot) return;

  const totalQty = state.cart.reduce((s, i) => s + i.quantity, 0);
  if (countEl) countEl.textContent = totalQty ? `(${totalQty})` : '';

  if (!state.cart.length) {
    body.innerHTML = `
      <div style="text-align:center;padding:3rem 1rem">
        <div style="width:64px;height:64px;margin:0 auto 1rem;border-radius:50%;background:var(--bg-warm-deep);color:var(--ink-dark);display:flex;align-items:center;justify-content:center">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
        </div>
        <h3>Your bag is empty</h3>
        <p class="muted" style="font-size:0.9rem">Pick your favourite BOOND paper soap edition to get started.</p>
        <a href="/shop" data-link class="btn btn--primary btn--sm" data-close-cart>Explore Editions</a>
      </div>
    `;
    foot.innerHTML = '';
    return;
  }

  const freeAbove = Number(state.settings?.free_shipping_above_inr ?? 299);
  const flatShip = Number(state.settings?.shipping_flat_inr ?? 49);
  const subtotal = getCartSubtotal();
  const remaining = Math.max(0, freeAbove - subtotal);
  const ratio = Math.min(1, Math.max(0, subtotal / Math.max(1, freeAbove)));
  const estShip = subtotal >= freeAbove ? 0 : flatShip;

  body.innerHTML = `
    <div class="shipping-progress">
      ${remaining > 0
        ? `Add <strong>${formatINR(remaining)}</strong> more for <strong>Free Shipping</strong> across India.`
        : '✓ You unlocked <strong>Free Shipping</strong> across India.'}
      <div class="shipping-progress__bar"><div class="shipping-progress__fill" style="transform:scaleX(${ratio.toFixed(3)})"></div></div>
    </div>
    ${state.cart.map((item) => `
      <div class="cart-item">
        <a href="/products/${encodeURIComponent(item.slug)}" data-link data-close-cart class="img-shell" style="width:72px;height:72px;border-radius:var(--radius-sm);display:block">
          <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="cart-item__img" />
        </a>
        <div>
          <a href="/products/${encodeURIComponent(item.slug)}" data-link data-close-cart class="cart-item__title">${escapeHtml(item.name)}</a>
          <div class="cart-item__meta">${escapeHtml(item.variant_label)} · ${formatINR(item.unit_price_inr)} each</div>
          <div class="cart-item__row">
            <div class="qty-pill">
              <button type="button" data-cart-dec="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}" aria-label="Decrease">−</button>
              <span>${item.quantity}</span>
              <button type="button" data-cart-inc="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}" aria-label="Increase">+</button>
            </div>
            <div style="display:flex;align-items:center;gap:0.75rem">
              <strong class="tabular-nums">${formatINR(item.unit_price_inr * item.quantity)}</strong>
              <button type="button" class="text-link-danger" data-cart-rem="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}">Remove</button>
            </div>
          </div>
        </div>
      </div>
    `).join('')}
  `;

  foot.innerHTML = `
    <div class="summary-row"><span>Subtotal</span><strong>${formatINR(subtotal)}</strong></div>
    <div class="summary-row"><span>Est. Shipping</span><strong>${estShip === 0 ? 'FREE' : formatINR(estShip)}</strong></div>
    <div class="summary-row summary-row--total"><span>Total</span><span class="tabular-nums">${formatINR(subtotal + estShip)}</span></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.55rem;margin-top:0.9rem">
      <a href="/cart" data-link data-close-cart class="btn btn--ghost">View Bag</a>
      <a href="/checkout" data-link data-close-cart class="btn btn--primary">Checkout</a>
    </div>
  `;

  body.querySelectorAll('[data-cart-dec]').forEach((b) =>
    b.addEventListener('click', () => updateCartQty(Number(b.dataset.cartDec), b.dataset.variant, -1))
  );
  body.querySelectorAll('[data-cart-inc]').forEach((b) =>
    b.addEventListener('click', () => updateCartQty(Number(b.dataset.cartInc), b.dataset.variant, 1))
  );
  body.querySelectorAll('[data-cart-rem]').forEach((b) =>
    b.addEventListener('click', () => removeFromCart(Number(b.dataset.cartRem), b.dataset.variant))
  );
  hydrateProgressiveImages(body);
}

export async function renderCartPage(container) {
  async function draw({ isInitial = false } = {}) {
    if (!state.cart.length) {
      container.innerHTML = `
        <section class="page-hero"><div class="container"><h1>Your Shopping Bag</h1></div></section>
        <section class="section section--cream">
          <div class="container">
            <div class="empty-state-box">
              <h3>Your bag is currently empty</h3>
              <p class="muted">Explore our shaped pocket paper soaps and pick your favourite style.</p>
              <a href="/shop" data-link class="btn btn--primary">Shop All Editions</a>
            </div>
          </div>
        </section>
      `;
      return;
    }

    let quote;
    try {
      const fetchQuote = () => api.post('/api/cart/quote', {
        items: state.cart.map((i) => ({ product_id: i.product_id, variant_label: i.variant_label, quantity: i.quantity })),
        coupon_code: state.couponCode,
      });
      if (isInitial) {
        const out = await withDelayedSkeleton(
          container,
          () => `<section class="page-hero"><div class="container"><h1>Your Shopping Bag</h1></div></section><section class="section section--cream"><div class="container checkout-grid">${cardSkeletonHtml(2)}${cardSkeletonHtml(1)}</div></section>`,
          fetchQuote
        );
        quote = out.result;
      } else {
        quote = await fetchQuote();
      }
    } catch {
      quote = {
        items: state.cart.map((i) => ({ ...i, line_total_inr: i.unit_price_inr * i.quantity })),
        subtotal_inr: getCartSubtotal(),
        discount_inr: 0,
        shipping_inr: getCartSubtotal() >= 299 ? 0 : 49,
        total_inr: getCartSubtotal() + (getCartSubtotal() >= 299 ? 0 : 49),
        coupon: null,
        coupon_error: '',
      };
    }

    container.innerHTML = `
      <section class="page-hero"><div class="container"><h1>Your Shopping Bag</h1></div></section>
      <section class="section section--cream">
        <div class="container checkout-grid">
          <div class="card">
            ${quote.items.map((item) => `
              <div class="cart-item" style="grid-template-columns:86px 1fr">
                <a href="/products/${encodeURIComponent(item.slug)}" data-link class="img-shell" style="width:86px;height:86px;border-radius:var(--radius-sm);display:block">
                  <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="cart-item__img" style="width:86px;height:86px" />
                </a>
                <div>
                  <div style="display:flex;justify-content:space-between;gap:0.5rem">
                    <a href="/products/${encodeURIComponent(item.slug)}" data-link class="cart-item__title" style="font-size:1.02rem">${escapeHtml(item.name)}</a>
                    <strong class="tabular-nums">${formatINR(item.line_total_inr)}</strong>
                  </div>
                  <div class="cart-item__meta">${escapeHtml(item.variant_label)} · ${formatINR(item.unit_price_inr)} each</div>
                  <div class="cart-item__row">
                    <div class="qty-pill">
                      <button type="button" data-p-dec="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}">−</button>
                      <span>${item.quantity}</span>
                      <button type="button" data-p-inc="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}">+</button>
                    </div>
                    <button type="button" class="text-link-danger" data-p-rem="${item.product_id}" data-variant="${escapeHtml(item.variant_label)}">Remove</button>
                  </div>
                </div>
              </div>
            `).join('')}
            <div style="margin-top:1.1rem">
              <a href="/shop" data-link class="btn btn--ghost btn--sm">← Continue Shopping</a>
            </div>
          </div>

          <div class="card">
            <h3 style="margin-bottom:0.8rem">Order Summary</h3>
            <div class="coupon-row">
              <input type="text" id="cart-coupon-input" placeholder="Discount code (e.g. BOOND10)" value="${escapeHtml(state.couponCode)}" />
              <button type="button" class="btn btn--primary btn--sm" id="cart-coupon-apply">Apply</button>
            </div>
            ${quote.coupon ? `<p style="font-size:0.84rem;color:var(--status-success);margin:-0.4rem 0 0.7rem">✓ Code <strong>${escapeHtml(quote.coupon.code)}</strong> applied <button type="button" id="cart-coupon-clear" style="background:none;border:none;color:var(--status-danger);font-weight:600;padding:0;margin-left:0.4rem">Remove</button></p>` : ''}
            ${quote.coupon_error ? `<p style="font-size:0.84rem;color:var(--status-danger);margin:-0.4rem 0 0.7rem">${escapeHtml(quote.coupon_error)}</p>` : ''}

            <div class="summary-row"><span>Subtotal</span><strong>${formatINR(quote.subtotal_inr)}</strong></div>
            ${quote.discount_inr > 0 ? `<div class="summary-row" style="color:var(--status-success)"><span>Discount</span><strong>−${formatINR(quote.discount_inr)}</strong></div>` : ''}
            <div class="summary-row"><span>Shipping</span><strong>${quote.shipping_inr === 0 ? 'FREE' : formatINR(quote.shipping_inr)}</strong></div>
            <div class="summary-row summary-row--total"><span>Total</span><span>${formatINR(quote.total_inr)}</span></div>
            ${quote.amount_for_free_shipping > 0 ? `<p class="muted" style="font-size:0.82rem;margin:0.6rem 0 1rem">Add ${formatINR(quote.amount_for_free_shipping)} more for free shipping.</p>` : '<p style="font-size:0.82rem;color:var(--status-success);margin:0.6rem 0 1rem">Free shipping unlocked.</p>'}
            <a href="/checkout" data-link class="btn btn--primary btn--lg btn--block">Proceed to Checkout</a>
          </div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-p-dec]').forEach((b) =>
      b.addEventListener('click', () => { updateCartQty(Number(b.dataset.pDec), b.dataset.variant, -1); draw(); })
    );
    container.querySelectorAll('[data-p-inc]').forEach((b) =>
      b.addEventListener('click', () => { updateCartQty(Number(b.dataset.pInc), b.dataset.variant, 1); draw(); })
    );
    container.querySelectorAll('[data-p-rem]').forEach((b) =>
      b.addEventListener('click', () => { removeFromCart(Number(b.dataset.pRem), b.dataset.variant); draw(); })
    );
    container.querySelector('#cart-coupon-apply')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const code = container.querySelector('#cart-coupon-input').value.trim().toUpperCase();
      if (!code) { setCouponCode(''); draw(); return; }
      try {
        await runButtonProgress(
          btn,
          async () => {
            await api.post('/api/coupons/validate', { code, subtotal_inr: quote.subtotal_inr });
            setCouponCode(code);
            toast(`Coupon ${code} applied!`, 'success');
          },
          { loadingText: 'Checking...', successText: 'Applied', errorText: 'Invalid', restoreOnSuccess: false }
        );
        draw();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    container.querySelector('#cart-coupon-clear')?.addEventListener('click', () => { setCouponCode(''); draw(); });
    hydrateProgressiveImages(container);
  }

  await draw({ isInitial: true });
}
