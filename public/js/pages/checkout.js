import { api } from '../api.js';
import { state, clearCart, setCouponCode } from '../store.js';
import { escapeHtml, formatINR, formatDate, toast, openModal, closeModal, INDIAN_STATES, analyticsTrack } from '../utils.js';
import {
  cardSkeletonHtml,
  withDelayedSkeleton,
  runButtonProgress,
} from '../interactions.js';

export async function renderCheckoutPage(container, navigate) {
  if (!state.cart.length) {
    container.innerHTML = `
      <section class="page-hero"><div class="container"><h1>Checkout</h1></div></section>
      <section class="section section--cream">
        <div class="container">
          <div class="empty-state-box">
            <h3>Your bag is empty</h3>
            <p class="muted">Add a BOOND edition to your cart before checking out.</p>
            <a href="/shop" data-link class="btn btn--primary">Shop Editions</a>
          </div>
        </div>
      </section>
    `;
    return;
  }

  const s = state.settings || {};
  let quote;
  try {
    const out = await withDelayedSkeleton(
      container,
      () => `<section class="page-hero"><div class="container"><h1>Complete Your Order</h1></div></section><section class="section section--cream"><div class="container checkout-grid">${cardSkeletonHtml(2)}${cardSkeletonHtml(1)}</div></section>`,
      () => api.post('/api/cart/quote', {
        items: state.cart.map((i) => ({ product_id: i.product_id, variant_label: i.variant_label, quantity: i.quantity })),
        coupon_code: state.couponCode,
      })
    );
    quote = out.result;
  } catch (err) {
    container.innerHTML = `<section class="section"><div class="container"><div class="empty-state-box"><p>${escapeHtml(err.message)}</p></div></div></section>`;
    return;
  }

  const codAllowed = Boolean(s.cod_enabled ?? true);
  const onlineAllowed = Boolean(s.online_payment_test_enabled ?? true);
  let selectedPayment = codAllowed ? 'COD' : 'ONLINE_TEST';

  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow">Secure Checkout</span>
        <h1>Complete Your Order</h1>
      </div>
    </section>

    <section class="section section--cream">
      <div class="container checkout-grid">
        <form id="checkout-form" class="card">
          <h2 style="font-size:1.3rem;margin-bottom:1rem">Delivery Details</h2>
          <div class="form-grid">
            <div class="field field--full">
              <label for="co-name">Full Name</label>
              <input id="co-name" name="customer_name" required value="${escapeHtml(state.user?.name || '')}" placeholder="e.g. Aarav Sharma" />
            </div>
            <div class="field">
              <label for="co-phone">Mobile Number (10-digit Indian)</label>
              <input id="co-phone" name="customer_phone" required pattern="[0-9+\\s-]{10,15}" value="${escapeHtml(state.user?.phone || '')}" placeholder="9876543210" />
            </div>
            <div class="field">
              <label for="co-email">Email Address</label>
              <input id="co-email" name="customer_email" type="email" required value="${escapeHtml(state.user?.email || '')}" placeholder="you@example.com" />
            </div>
            <div class="field field--full">
              <label for="co-addr">Delivery Address</label>
              <textarea id="co-addr" name="address_line" required placeholder="House / Flat no., Street, Landmark, Area"></textarea>
            </div>
            <div class="field">
              <label for="co-city">City</label>
              <input id="co-city" name="city" required placeholder="e.g. Jaipur" />
            </div>
            <div class="field">
              <label for="co-state">State</label>
              <select id="co-state" name="state" required>
                <option value="">Select state</option>
                ${INDIAN_STATES.map((st) => `<option value="${escapeHtml(st)}">${escapeHtml(st)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="co-pin">PIN Code (6 digits)</label>
              <input id="co-pin" name="pincode" required pattern="[1-9][0-9]{5}" maxlength="6" placeholder="302001" />
            </div>
            <div class="field">
              <label for="co-notes">Delivery Note (optional)</label>
              <input id="co-notes" name="notes" placeholder="Any drop-off instructions" />
            </div>
          </div>

          <h2 style="font-size:1.3rem;margin:1.25rem 0 0.85rem">Payment Method</h2>
          ${codAllowed ? `
            <label class="pay-option ${selectedPayment === 'COD' ? 'is-selected' : ''}" data-pay-label="COD">
              <input type="radio" name="payment_method" value="COD" ${selectedPayment === 'COD' ? 'checked' : ''} style="margin-top:4px" />
              <div>
                <strong>Cash on Delivery (COD)</strong>
                <div class="muted" style="font-size:0.84rem">Pay in cash or UPI when your BOOND parcel arrives.</div>
              </div>
            </label>
          ` : ''}
          ${onlineAllowed ? `
            <label class="pay-option ${selectedPayment === 'ONLINE_TEST' ? 'is-selected' : ''}" data-pay-label="ONLINE_TEST">
              <input type="radio" name="payment_method" value="ONLINE_TEST" ${selectedPayment === 'ONLINE_TEST' ? 'checked' : ''} style="margin-top:4px" />
              <div>
                <strong>Online Payment <span class="badge badge--Confirmed" style="margin-left:0.35rem">TEST MODE</span></strong>
                <div class="muted" style="font-size:0.84rem">Simulated gateway checkout with strict server-side HMAC signature verification. Never marks paid automatically.</div>
              </div>
            </label>
          ` : ''}
          ${!codAllowed && !onlineAllowed ? '<p style="color:var(--status-danger)">Payment methods are currently unavailable.</p>' : ''}

          <button type="submit" class="btn btn--saffron btn--lg btn--block" id="co-submit-btn" style="margin-top:1rem" ${(!codAllowed && !onlineAllowed) || quote.errors.length ? 'disabled' : ''}>
            Place Order • ${formatINR(quote.total_inr)}
          </button>
          ${quote.errors.length ? `<p style="color:var(--status-danger);font-size:0.86rem;margin-top:0.6rem">${escapeHtml(quote.errors[0])}</p>` : ''}
        </form>

        <div class="card">
          <h3 style="margin-bottom:0.8rem">Order Summary (${quote.items.length})</h3>
          ${quote.items.map((it) => `
            <div style="display:flex;gap:0.75rem;align-items:center;padding:0.55rem 0;border-bottom:1px solid var(--boond-border)">
              <img src="${escapeHtml(it.image_url)}" alt="${escapeHtml(it.name)}" style="width:52px;height:52px;border-radius:10px;object-fit:cover" />
              <div style="flex:1;min-width:0">
                <div style="font-weight:700;font-size:0.9rem;color:var(--boond-navy)">${escapeHtml(it.name)} × ${it.quantity}</div>
                <div class="muted" style="font-size:0.78rem">${escapeHtml(it.variant_label)}</div>
              </div>
              <strong>${formatINR(it.line_total_inr)}</strong>
            </div>
          `).join('')}

          <div class="coupon-row">
            <input type="text" id="co-coupon-input" placeholder="Coupon code" value="${escapeHtml(state.couponCode)}" />
            <button type="button" class="btn btn--primary btn--sm" id="co-coupon-apply">Apply</button>
          </div>
          ${quote.coupon ? `<p style="font-size:0.82rem;color:var(--status-success);margin:-0.4rem 0 0.65rem">✓ ${escapeHtml(quote.coupon.code)} applied</p>` : ''}
          ${quote.coupon_error ? `<p style="font-size:0.82rem;color:var(--status-danger);margin:-0.4rem 0 0.65rem">${escapeHtml(quote.coupon_error)}</p>` : ''}

          <div class="summary-row"><span>Subtotal</span><strong>${formatINR(quote.subtotal_inr)}</strong></div>
          ${quote.discount_inr > 0 ? `<div class="summary-row" style="color:var(--status-success)"><span>Discount</span><strong>−${formatINR(quote.discount_inr)}</strong></div>` : ''}
          <div class="summary-row"><span>Shipping</span><strong>${quote.shipping_inr === 0 ? 'FREE' : formatINR(quote.shipping_inr)}</strong></div>
          <div class="summary-row summary-row--total"><span>Total Payable</span><span>${formatINR(quote.total_inr)}</span></div>
        </div>
      </div>
    </section>
  `;

  container.querySelectorAll('input[name="payment_method"]').forEach((r) => {
    r.addEventListener('change', () => {
      selectedPayment = r.value;
      container.querySelectorAll('[data-pay-label]').forEach((lbl) => {
        lbl.classList.toggle('is-selected', lbl.dataset.payLabel === selectedPayment);
      });
    });
  });

  container.querySelector('#co-coupon-apply')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const code = container.querySelector('#co-coupon-input').value.trim().toUpperCase();
    if (!code) {
      setCouponCode('');
      renderCheckoutPage(container, navigate);
      return;
    }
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
      renderCheckoutPage(container, navigate);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  container.querySelector('#checkout-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = container.querySelector('#co-submit-btn');

    try {
      const res = await runButtonProgress(
        btn,
        () => api.post('/api/orders', {
          customer_name: form.customer_name.value.trim(),
          customer_phone: form.customer_phone.value.trim(),
          customer_email: form.customer_email.value.trim(),
          address_line: form.address_line.value.trim(),
          city: form.city.value.trim(),
          state: form.state.value,
          pincode: form.pincode.value.trim(),
          notes: form.notes.value.trim(),
          payment_method: selectedPayment,
          coupon_code: state.couponCode,
          items: state.cart.map((i) => ({ product_id: i.product_id, variant_label: i.variant_label, quantity: i.quantity })),
        }),
        {
          loadingText: 'Placing order...',
          successText: 'Order Placed',
          errorText: 'Order Failed',
          restoreOnSuccess: false,
        }
      );

      clearCart();
      // Refresh stock counts locally in background
      api.get('/api/products').then((d) => { state.products = d.products; }).catch(() => {});
      analyticsTrack('purchase', { transaction_id: res.order.order_number, value: res.order.total_inr });

      if (res.payment_intent) {
        openTestGatewayModal(res.order, res.payment_intent, (finalOrder) => {
          renderOrderConfirmation(container, finalOrder);
        });
      } else {
        renderOrderConfirmation(container, res.order);
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openTestGatewayModal(order, intent, onDone) {
  openModal(
    'BOOND Test Payment Gateway',
    `
      <div style="background:var(--boond-light-blue);padding:0.9rem 1rem;border-radius:12px;margin-bottom:1rem">
        <div style="display:flex;justify-content:space-between"><span>Order ID</span><strong>${escapeHtml(order.order_number)}</strong></div>
        <div style="display:flex;justify-content:space-between"><span>Gateway Order</span><code style="font-size:0.82rem">${escapeHtml(intent.provider_order_id)}</code></div>
        <div style="display:flex;justify-content:space-between;margin-top:0.35rem;font-size:1.1rem"><strong>Amount</strong><strong>${formatINR(intent.amount_inr)}</strong></div>
      </div>
      <p class="muted" style="font-size:0.9rem">
        This order is currently <strong>AWAITING VERIFICATION</strong>. Simulate a payment provider webhook below to test our server-side HMAC-SHA256 signature verification flow:
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-top:1rem">
        <button type="button" class="btn btn--primary" id="gw-verify-ok">Simulate Verified Payment</button>
        <button type="button" class="btn btn--outline" id="gw-verify-fail">Simulate Failed Payment</button>
      </div>
      <button type="button" class="btn btn--ghost btn--block btn--sm" id="gw-pay-later" style="margin-top:0.75rem">Close &amp; Leave Unpaid (Pending)</button>
    `,
    {
      onMount: (root) => {
        const handleSim = async (outcome, triggerBtn) => {
          const otherBtn = root.querySelector(outcome === 'success' ? '#gw-verify-fail' : '#gw-verify-ok');
          if (otherBtn) otherBtn.disabled = true;
          try {
            const ver = await runButtonProgress(
              triggerBtn,
              async () => {
                const sim = await api.post('/api/payments/simulate-test', {
                  provider_order_id: intent.provider_order_id,
                  outcome,
                });
                return api.post('/api/payments/verify-test', sim.callback_payload);
              },
              {
                loadingText: 'Verifying...',
                successText: 'Verified',
                errorText: 'Failed',
                restoreOnSuccess: false,
              }
            );
            closeModal();
            toast('Payment signature verified! Order confirmed.', 'success');
            onDone(ver.order);
          } catch (err) {
            closeModal();
            toast(err.message, 'error');
            onDone(err.data?.details?.order || order);
          }
        };
        root.querySelector('#gw-verify-ok')?.addEventListener('click', (e) => handleSim('success', e.currentTarget));
        root.querySelector('#gw-verify-fail')?.addEventListener('click', (e) => handleSim('failed', e.currentTarget));
        root.querySelector('#gw-pay-later')?.addEventListener('click', () => {
          closeModal();
          onDone(order);
        });
      },
    }
  );
}

export function renderOrderConfirmation(container, order) {
  container.innerHTML = `
    <section class="section section--cream">
      <div class="container" style="max-width:740px">
        <div class="card" style="text-align:center;padding:2.2rem">
          <div style="width:68px;height:68px;border-radius:50%;margin:0 auto 1rem;background:var(--status-success-bg);color:var(--status-success);display:flex;align-items:center;justify-content:center;font-size:2rem">✓</div>
          <span class="eyebrow">Order Received</span>
          <h1>Thank You, ${escapeHtml(order.customer_name)}!</h1>
          <p class="muted">Your order ID is <strong style="color:var(--boond-navy);font-size:1.05rem">${escapeHtml(order.order_number)}</strong></p>

          <div style="display:flex;justify-content:center;gap:0.6rem;flex-wrap:wrap;margin:0.8rem 0 1.4rem">
            <span class="badge badge--${escapeHtml(order.order_status)}">Order: ${escapeHtml(order.order_status)}</span>
            <span class="badge badge--${escapeHtml(order.payment_status)}">Payment: ${escapeHtml(order.payment_status.replaceAll('_', ' '))}</span>
          </div>

          <div style="text-align:left;background:var(--boond-cream);padding:1.1rem;border-radius:14px;margin-bottom:1.25rem">
            ${(order.items || []).map((it) => `
              <div style="display:flex;justify-content:space-between;padding:0.35rem 0;border-bottom:1px dashed var(--boond-border)">
                <span>${escapeHtml(it.product_name)} (${escapeHtml(it.variant_label)}) × ${it.quantity}</span>
                <strong>${formatINR(it.line_total_inr)}</strong>
              </div>
            `).join('')}
            <div class="summary-row summary-row--total" style="border-top:none;margin-top:0.25rem;padding-top:0.4rem">
              <span>Total (${escapeHtml(order.payment_method)})</span>
              <span>${formatINR(order.total_inr)}</span>
            </div>
            <p class="muted" style="font-size:0.84rem;margin:0.5rem 0 0">
              Delivering to: ${escapeHtml(order.address_line)}, ${escapeHtml(order.city)}, ${escapeHtml(order.state)} — ${escapeHtml(order.pincode)}
            </p>
            <p class="muted" style="font-size:0.82rem;margin:0.25rem 0 0">Placed on ${formatDate(order.created_at)}</p>
          </div>

          <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap">
            <a href="/track?order=${encodeURIComponent(order.order_number)}" data-link class="btn btn--primary">Track This Order</a>
            <a href="/shop" data-link class="btn btn--ghost">Continue Shopping</a>
          </div>
        </div>
      </div>
    </section>
  `;
}
