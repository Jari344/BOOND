import { api } from '../api.js';
import { state, addToCart } from '../store.js';
import { escapeHtml, formatINR, formatDate, renderStars, toast, analyticsTrack } from '../utils.js';
import { renderProductCard } from '../components.js';
import { refreshReveals } from '../parallax.js';
import {
  pdpSkeletonHtml,
  withDelayedSkeleton,
  triggerHandoffEnter,
  hydrateProgressiveImages,
  runButtonProgress,
  flashButtonSuccess,
} from '../interactions.js';

export async function renderProductDetailPage(container, slug, navigate) {
  let data;
  let showedSkeleton = false;
  try {
    const out = await withDelayedSkeleton(
      container,
      pdpSkeletonHtml,
      () => api.get(`/api/products/${encodeURIComponent(slug)}`),
      { delayMs: 85, minShowMs: 180 }
    );
    data = out.result;
    showedSkeleton = out.showedSkeleton;
  } catch {
    container.innerHTML = `
      <section class="section">
        <div class="container">
          <div class="empty-state-box">
            <h2>Product Not Found</h2>
            <p class="muted">This BOOND edition may have moved or is currently unavailable.</p>
            <a href="/shop" data-link class="btn btn--primary">Back to Shop</a>
          </div>
        </div>
      </section>
    `;
    return;
  }

  const { product, related } = data;
  let reviews = data.reviews || [];
  const rawGallery = Array.isArray(product.gallery) ? product.gallery.filter(Boolean) : [];
  const gallery = product.image_url
    ? [product.image_url, ...rawGallery.filter((u) => u !== product.image_url)]
    : (rawGallery.length ? rawGallery : ['/assets/brand/product-collection.webp']);
  const variants = Array.isArray(product.variants) && product.variants.length
    ? product.variants
    : [{ label: `Single Pack (${product.sheet_count || 50} Sheets)`, price_inr: product.price_inr }];

  // Apply SEO title & meta description from database
  document.title = product.seo_title || `${product.name} — ${product.shape_style} Paper Soap | BOOND`;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', product.seo_description || product.short_description || '');

  const hasSale = product.compare_at_price_inr > product.price_inr;
  const savePct = Number(product.discount_percent) > 0 ? Math.round(Number(product.discount_percent)) : 0;

  let selectedVariant = variants[0];
  let qty = 1;

  analyticsTrack('view_item', { item_name: product.name, value: product.price_inr });

  const stockLabel = product.stock <= 0
    ? '<span class="stock-pill stock-pill--out">Out of Stock</span>'
    : product.stock <= product.low_stock_threshold
      ? `<span class="stock-pill stock-pill--low">Low stock — only ${product.stock} left</span>`
      : `<span class="stock-pill">In Stock (${product.stock} available)</span>`;

  container.innerHTML = `
    <section class="section section--cream" style="padding-top:1.75rem">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="/" data-link>Home</a> /
          <a href="/shop" data-link>Shop</a> /
          <span>${escapeHtml(product.name)}</span>
        </nav>

        <div class="pdp-grid">
          <!-- Gallery with Image Zoom -->
          <div class="pdp-gallery">
            <div class="pdp-gallery__main img-shell" id="pdp-zoom-box" title="Click or hover to zoom">
              <img src="${escapeHtml(gallery[0])}" alt="${escapeHtml(product.name)}" id="pdp-main-img" />
            </div>
            <p class="muted" style="font-size:0.8rem;margin:0.45rem 0 0;text-align:center">Tip: Hover (or tap) image to zoom in</p>
            <div class="pdp-gallery__thumbs">
              ${gallery.map((imgUrl, i) => `
                <button type="button" class="pdp-thumb img-shell ${i === 0 ? 'is-active' : ''}" data-thumb="${escapeHtml(imgUrl)}" aria-label="View image ${i + 1}">
                  <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(product.name)} view ${i + 1}" />
                </button>
              `).join('')}
            </div>
          </div>

          <!-- Product Info -->
          <div class="pdp-info">
            <span class="eyebrow">${escapeHtml(product.shape_style || product.category_name || 'BOOND Edition')}</span>
            <h1>${escapeHtml(product.name)}</h1>
            ${product.tagline ? `<p style="font-family:var(--font-grotesk);font-size:1.1rem;font-weight:700;color:var(--boond-periwinkle-dark);margin:0 0 0.7rem">${escapeHtml(product.tagline)}</p>` : ''}
            <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap">
              ${product.review_count > 0
                ? `<span class="review-stars" style="margin:0">${renderStars(product.rating_avg)}</span><span class="muted" style="font-size:0.88rem">${product.rating_avg} (${product.review_count} reviews)</span>`
                : '<span class="muted" style="font-size:0.88rem">No reviews yet</span>'}
              ${stockLabel}
            </div>

            <div class="pdp-price-row">
              <span class="price" id="pdp-price">${formatINR(selectedVariant.price_inr)}</span>
              ${hasSale ? `<span class="price-old" style="font-size:1.05rem">${formatINR(product.compare_at_price_inr)}</span>` : ''}
              ${savePct >= 1 ? `<span class="badge badge--Delivered">Save ${savePct}%</span>` : ''}
            </div>

            <p style="font-size:1.02rem">${escapeHtml(product.description)}</p>

            <div>
              <strong style="font-size:0.86rem;color:var(--boond-navy);text-transform:uppercase;letter-spacing:0.04em">Choose Pack Variant</strong>
              <div class="variant-list" id="pdp-variants">
                ${variants.map((v, idx) => `
                  <button type="button" class="variant-btn ${idx === 0 ? 'is-active' : ''}" data-variant-idx="${idx}">
                    ${escapeHtml(v.label)} — ${formatINR(v.price_inr)}
                  </button>
                `).join('')}
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap">
              <div class="qty-pill" style="height:44px">
                <button type="button" id="pdp-qty-dec" style="width:40px;height:42px" aria-label="Decrease quantity">−</button>
                <span id="pdp-qty-val" style="min-width:34px;font-size:1rem">1</span>
                <button type="button" id="pdp-qty-inc" style="width:40px;height:42px" aria-label="Increase quantity">+</button>
              </div>
              <span class="muted" style="font-size:0.84rem">SKU: ${escapeHtml(product.sku)}</span>
            </div>

            <div class="pdp-actions">
              <button type="button" class="btn btn--primary btn--lg" id="pdp-add-btn" ${product.stock <= 0 ? 'disabled' : ''}>
                ${product.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}
              </button>
              <button type="button" class="btn btn--saffron btn--lg" id="pdp-buy-btn" ${product.stock <= 0 ? 'disabled' : ''}>
                Buy Now
              </button>
            </div>

            <div class="card" style="padding:1rem 1.2rem;background:var(--boond-light-blue);border-color:rgba(22,139,210,0.2)">
              <strong style="display:block;color:var(--boond-navy);margin-bottom:0.25rem">Protective Packaging &amp; Care</strong>
              <p style="font-size:0.9rem;margin:0 0 0.45rem">${escapeHtml(product.packaging_info || 'Individual moisture-resistant pocket sleeve.')}</p>
              <p class="muted" style="font-size:0.85rem;margin:0">${escapeHtml(product.usage_notes || 'Pull one sheet with dry fingers, add water, lather gently, and rinse.')}</p>
            </div>
          </div>
        </div>

        <!-- Specifications -->
        <div style="margin-top:3rem">
          <h2>Product Specifications</h2>
          <table class="spec-table">
            <tbody>
              <tr><th>Product Name</th><td>${escapeHtml(product.name)}</td></tr>
              <tr><th>Design Shape</th><td>${escapeHtml(product.shape_style)}</td></tr>
              <tr><th>Sheets Included</th><td>${Number(product.sheet_count || 50)} ultra-thin paper soap sheets</td></tr>
              <tr><th>Dimensions</th><td>${escapeHtml(product.dimensions || 'Pocket-slim')}</td></tr>
              <tr><th>Approx. Weight</th><td>${Number(product.weight_grams || 22)} g</td></tr>
              ${(product.specifications || []).map((sp) => `<tr><th>${escapeHtml(sp.label)}</th><td>${escapeHtml(sp.value)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>

        <!-- Customer Reviews + Submit Form -->
        <div style="margin-top:3.2rem">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:1rem;margin-bottom:1.25rem">
            <h2 style="margin:0">Customer Reviews</h2>
          </div>

          <div class="checkout-grid">
            <div id="pdp-reviews-list"></div>

            <div class="card">
              <h3 style="margin-bottom:0.3rem">Write a Review</h3>
              <p class="muted" style="font-size:0.86rem;margin-bottom:1rem">Share your honest experience with ${escapeHtml(product.name)}.</p>
              <form id="pdp-review-form">
                <div class="field">
                  <label for="rev-name">Your Name</label>
                  <input id="rev-name" name="author_name" required value="${escapeHtml(state.user?.name || '')}" />
                </div>
                <div class="field">
                  <label for="rev-email">Email (optional — used to verify purchase)</label>
                  <input id="rev-email" name="author_email" type="email" value="${escapeHtml(state.user?.email || '')}" />
                </div>
                <div class="field">
                  <label for="rev-rating">Rating</label>
                  <select id="rev-rating" name="rating" required>
                    <option value="5">★★★★★ — Loved it</option>
                    <option value="4">★★★★☆ — Very good</option>
                    <option value="3">★★★☆☆ — Good</option>
                    <option value="2">★★☆☆☆ — Fair</option>
                    <option value="1">★☆☆☆☆ — Needs improvement</option>
                  </select>
                </div>
                <div class="field">
                  <label for="rev-title">Headline</label>
                  <input id="rev-title" name="title" placeholder="Short summary" />
                </div>
                <div class="field">
                  <label for="rev-comment">Your Review</label>
                  <textarea id="rev-comment" name="comment" required minlength="10" placeholder="Tell others how you carry and use this edition..."></textarea>
                </div>
                <button type="submit" class="btn btn--primary btn--block">Submit Review</button>
              </form>
            </div>
          </div>
        </div>

        <!-- Related Products -->
        ${related.length ? `
          <div style="margin-top:3.6rem">
            <h2 style="margin-bottom:1.25rem">You May Also Like</h2>
            <div class="product-grid">
              ${related.map(renderProductCard).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    </section>
  `;

  function paintReviews() {
    const host = container.querySelector('#pdp-reviews-list');
    if (!reviews.length) {
      host.innerHTML = `
        <div class="empty-state-box">
          <h3>Be the first to review ${escapeHtml(product.name)}</h3>
          <p class="muted" style="margin:0">We only display real reviews submitted by customers.</p>
        </div>
      `;
      return;
    }
    host.innerHTML = reviews.map((r) => `
      <article class="review-card" style="margin-bottom:0.9rem">
        <div class="review-stars">${renderStars(r.rating)}</div>
        ${r.title ? `<h4 style="margin-bottom:0.25rem">${escapeHtml(r.title)}</h4>` : ''}
        <p>${escapeHtml(r.comment)}</p>
        <div class="review-card__meta">
          <strong>${escapeHtml(r.author_name)}</strong>
          <span>${r.is_verified_purchase ? '<span class="verified-tag">✓ Verified Buyer</span> • ' : ''}${formatDate(r.created_at)}</span>
        </div>
      </article>
    `).join('');
  }
  paintReviews();

  // Gallery thumbnail switching & zoom
  const zoomBox = container.querySelector('#pdp-zoom-box');
  const mainImg = container.querySelector('#pdp-main-img');
  hydrateProgressiveImages(container);
  if (showedSkeleton) triggerHandoffEnter(container.querySelector('.pdp-grid'));

  container.querySelectorAll('[data-thumb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextUrl = btn.dataset.thumb;
      if (mainImg.getAttribute('src') === nextUrl) return;
      container.querySelectorAll('[data-thumb]').forEach((b) => b.classList.toggle('is-active', b === btn));
      zoomBox.classList.remove('is-loaded', 'is-error');
      zoomBox.querySelector('.img-shell__fallback')?.remove();
      mainImg.classList.add('is-switching');
      mainImg.dataset.imgHydrated = '0';
      mainImg.src = nextUrl;
      hydrateProgressiveImages(zoomBox.parentElement);
      window.setTimeout(() => mainImg.classList.remove('is-switching'), 160);
    });
  });
  zoomBox.addEventListener('mousemove', (e) => {
    const rect = zoomBox.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    zoomBox.classList.add('is-zoomed');
    mainImg.style.transformOrigin = `${x}% ${y}%`;
  });
  zoomBox.addEventListener('mouseleave', () => {
    zoomBox.classList.remove('is-zoomed');
    mainImg.style.transformOrigin = 'center center';
  });
  zoomBox.addEventListener('click', () => {
    zoomBox.classList.toggle('is-zoomed');
  });

  // Variant selector
  const priceEl = container.querySelector('#pdp-price');
  container.querySelectorAll('[data-variant-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedVariant = variants[Number(btn.dataset.variantIdx)] || variants[0];
      priceEl.textContent = formatINR(selectedVariant.price_inr);
      container.querySelectorAll('[data-variant-idx]').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });

  // Quantity selector
  const qtyVal = container.querySelector('#pdp-qty-val');
  container.querySelector('#pdp-qty-dec').addEventListener('click', () => {
    qty = Math.max(1, qty - 1);
    qtyVal.textContent = String(qty);
  });
  container.querySelector('#pdp-qty-inc').addEventListener('click', () => {
    qty = Math.min(Math.max(1, product.stock), qty + 1);
    qtyVal.textContent = String(qty);
  });

  // Add to cart & Buy Now with real Button-to-Progress state
  container.querySelector('#pdp-add-btn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const result = addToCart(product, { variantLabel: selectedVariant.label, quantity: qty, openDrawer: true });
    if (!result.added) return;
    if (result.promise) {
      runButtonProgress(btn, () => result.promise, {
        loadingText: 'Adding...',
        successText: 'Added to Bag',
        errorText: 'Retry',
      }).catch(() => {});
    } else {
      flashButtonSuccess(btn, 'Added to Bag', 950);
    }
  });
  container.querySelector('#pdp-buy-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const result = addToCart(product, { variantLabel: selectedVariant.label, quantity: qty, openDrawer: false });
    if (!result.added) return;
    if (result.promise) {
      try {
        await runButtonProgress(btn, () => result.promise, {
          loadingText: 'Preparing...',
          successText: 'Ready',
          errorText: 'Retry',
          restoreOnSuccess: false,
        });
      } catch {
        return;
      }
    }
    navigate('/checkout');
  });

  // Submit review
  container.querySelector('#pdp-review-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      await runButtonProgress(
        btn,
        async () => {
          const res = await api.post(`/api/products/${encodeURIComponent(product.slug)}/reviews`, {
            author_name: form.author_name.value.trim(),
            author_email: form.author_email.value.trim(),
            rating: Number(form.rating.value),
            title: form.title.value.trim(),
            comment: form.comment.value.trim(),
          });
          reviews = [res.review, ...reviews];
          state.reviews = [{ ...res.review, product_name: product.name, product_slug: product.slug }, ...state.reviews];
          paintReviews();
          form.reset();
          toast('Thank you! Your review has been posted.', 'success');
        },
        { loadingText: 'Posting...', successText: 'Review Posted', errorText: 'Retry' }
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  refreshReveals();
}
