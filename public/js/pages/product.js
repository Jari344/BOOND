import { api } from '../api.js';
import { state, addToCart } from '../store.js';
import { escapeHtml, formatINR, formatDate, renderStars, toast, analyticsTrack } from '../utils.js';
import { renderProductCard, renderWishlistButton } from '../components.js';
import { refreshReveals } from '../parallax.js';
import { playSharedProductArrival, openGalleryLightbox } from '../motion.js';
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
      <section class="section pdp-section">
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

  document.title = product.seo_title || `${product.name} — ${product.shape_style} Paper Soap | BOOND`;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', product.seo_description || product.short_description || '');

  const hasSale = product.compare_at_price_inr > product.price_inr;
  const savePct = Number(product.discount_percent) > 0 ? Math.round(Number(product.discount_percent)) : 0;

  let selectedVariant = variants[0];
  let qty = 1;
  let currentImgIdx = 0;

  analyticsTrack('view_item', { item_name: product.name, value: product.price_inr });

  const stockLabel = product.stock <= 0
    ? '<span class="stock-pill stock-pill--out">Out of Stock</span>'
    : product.stock <= product.low_stock_threshold
      ? `<span class="stock-pill stock-pill--low">Low stock — only ${product.stock} left</span>`
      : `<span class="stock-pill">In Stock (${product.stock} available)</span>`;

  container.innerHTML = `
    <section class="section section--cream pdp-section">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="/" data-link>Home</a> /
          <a href="/shop" data-link>Shop</a> /
          <span>${escapeHtml(product.name)}</span>
        </nav>

        <div class="pdp-grid">
          <!-- Interactive Swipeable Gallery + Zoom + Lightbox -->
          <div class="pdp-gallery">
            <div class="pdp-gallery__main img-shell" id="pdp-zoom-box" title="Hover or click to zoom">
              <img src="${escapeHtml(gallery[0])}" alt="${escapeHtml(product.name)}" id="pdp-main-img" />
              ${gallery.length > 1 ? `
                <button type="button" class="pdp-gallery__nav pdp-gallery__nav--prev" id="pdp-img-prev" aria-label="Previous image">‹</button>
                <button type="button" class="pdp-gallery__nav pdp-gallery__nav--next" id="pdp-img-next" aria-label="Next image">›</button>
              ` : ''}
              <button type="button" class="pdp-gallery__expand" id="pdp-lightbox-btn" aria-label="Open full-screen gallery">Expand ⤢</button>
            </div>
            <p class="muted" style="font-size:0.78rem;margin:0.5rem 0 0;text-align:center">
              ${gallery.length > 1 ? 'Swipe, use arrow keys, or tap thumbnails · ' : ''}Hover to zoom · Tap Expand for full screen
            </p>
            <div class="pdp-gallery__thumbs" role="tablist" aria-label="Product gallery">
              ${gallery.map((imgUrl, i) => `
                <button type="button" role="tab" aria-selected="${i === 0}" class="pdp-thumb img-shell ${i === 0 ? 'is-active' : ''}" data-thumb-idx="${i}" aria-label="View image ${i + 1}">
                  <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(product.name)} view ${i + 1}" />
                </button>
              `).join('')}
            </div>
          </div>

          <!-- Product Info -->
          <div class="pdp-info">
            <span class="eyebrow">${escapeHtml(product.shape_style || product.category_name || 'BOOND Edition')}</span>
            <h1>${escapeHtml(product.name)}</h1>
            ${product.tagline ? `<p style="font-size:1.05rem;font-weight:600;color:var(--accent-dark);margin:0 0 0.7rem">${escapeHtml(product.tagline)}</p>` : ''}
            <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap">
              ${product.review_count > 0
                ? `<span class="review-stars" style="margin:0">${renderStars(product.rating_avg)}</span><span class="muted" style="font-size:0.86rem">${product.rating_avg} (${product.review_count} reviews)</span>`
                : '<span class="muted" style="font-size:0.86rem">No reviews yet</span>'}
              ${stockLabel}
            </div>

            <div class="pdp-price-row">
              <span class="price tabular-nums" id="pdp-price">${formatINR(selectedVariant.price_inr)}</span>
              ${hasSale ? `<span class="price-old tabular-nums" style="font-size:1.05rem">${formatINR(product.compare_at_price_inr)}</span>` : ''}
              ${savePct >= 1 ? `<span class="badge badge--Delivered">Save ${savePct}%</span>` : ''}
            </div>

            <p style="font-size:1rem;color:var(--ink-secondary)">${escapeHtml(product.description)}</p>

            <div>
              <strong style="font-size:0.78rem;color:var(--ink-muted);text-transform:uppercase;letter-spacing:0.08em">Choose Pack Variant</strong>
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
              <span class="muted tabular-nums" style="font-size:0.82rem">SKU: ${escapeHtml(product.sku)}</span>
            </div>

            <div class="pdp-actions" id="pdp-primary-actions">
              <button type="button" class="btn btn--primary btn--lg" id="pdp-add-btn" ${product.stock <= 0 ? 'disabled' : ''}>
                ${product.stock <= 0 ? 'Out of Stock' : 'Add to Bag'}
              </button>
              <button type="button" class="btn btn--saffron btn--lg" id="pdp-buy-btn" ${product.stock <= 0 ? 'disabled' : ''}>
                Buy Now
              </button>
              ${renderWishlistButton(product.id, { inline: true })}
            </div>

            <div class="card" style="padding:1.1rem 1.25rem;background:var(--bg-warm-2)">
              <strong style="display:block;color:var(--ink-dark);margin-bottom:0.25rem;font-size:0.9rem">Protective Packaging &amp; Care</strong>
              <p style="font-size:0.88rem;margin:0 0 0.35rem;color:var(--ink-secondary)">${escapeHtml(product.packaging_info || 'Individual moisture-resistant pocket sleeve.')}</p>
              <p class="muted" style="font-size:0.84rem;margin:0">${escapeHtml(product.usage_notes || 'Pull one sheet with dry fingers, add water, lather gently, and rinse.')}</p>
            </div>
          </div>
        </div>

        <!-- Specifications -->
        <div style="margin-top:3.5rem">
          <h2 style="margin-bottom:1.1rem">Specifications</h2>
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

        <!-- Customer Reviews -->
        <div style="margin-top:3.5rem">
          <h2 style="margin-bottom:1.25rem">Customer Reviews</h2>
          <div class="checkout-grid">
            <div id="pdp-reviews-list"></div>
            <div class="card">
              <h3 style="margin-bottom:0.3rem">Write a Review</h3>
              <p class="muted" style="font-size:0.86rem;margin-bottom:1rem">Share your honest experience with ${escapeHtml(product.name)}.</p>
              <form id="pdp-review-form">
                <div class="field"><label for="rev-name">Your Name</label><input id="rev-name" name="author_name" required value="${escapeHtml(state.user?.name || '')}" /></div>
                <div class="field"><label for="rev-email">Email (optional — verifies purchase)</label><input id="rev-email" name="author_email" type="email" value="${escapeHtml(state.user?.email || '')}" /></div>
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
                <div class="field"><label for="rev-title">Headline</label><input id="rev-title" name="title" placeholder="Short summary" /></div>
                <div class="field"><label for="rev-comment">Your Review</label><textarea id="rev-comment" name="comment" required minlength="10" placeholder="Tell others how you carry and use this edition..."></textarea></div>
                <button type="submit" class="btn btn--primary btn--block">Submit Review</button>
              </form>
            </div>
          </div>
        </div>

        ${related.length ? `
          <div style="margin-top:3.8rem">
            <h2 style="margin-bottom:1.25rem">You May Also Like</h2>
            <div class="product-grid">${related.map(renderProductCard).join('')}</div>
          </div>
        ` : ''}
      </div>
    </section>
  `;

  // Floating Liquid Glass Sticky Quick-Buy Bar
  const stickyBar = document.createElement('div');
  stickyBar.className = 'pdp-sticky-bar';
  stickyBar.innerHTML = `
    <div style="min-width:0">
      <strong style="display:block;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(product.name)}</strong>
      <span class="tabular-nums" id="pdp-sticky-price" style="font-size:0.8rem;opacity:0.75">${formatINR(selectedVariant.price_inr)}</span>
    </div>
    <button type="button" class="btn btn--light btn--sm" id="pdp-sticky-add" ${product.stock <= 0 ? 'disabled' : ''}>
      ${product.stock <= 0 ? 'Sold Out' : 'Add to Bag'}
    </button>
  `;
  document.body.appendChild(stickyBar);

  const actionsEl = container.querySelector('#pdp-primary-actions');
  if (actionsEl && 'IntersectionObserver' in window) {
    const stickyObs = new IntersectionObserver(
      (entries) => {
        if (!stickyBar.isConnected) {
          stickyObs.disconnect();
          return;
        }
        stickyBar.classList.toggle('is-visible', !entries[0].isIntersecting);
      },
      { threshold: 0.1 }
    );
    stickyObs.observe(actionsEl);
  }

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
        <p style="color:var(--ink-secondary)">${escapeHtml(r.comment)}</p>
        <div class="review-card__meta">
          <strong>${escapeHtml(r.author_name)}</strong>
          <span>${r.is_verified_purchase ? '<span class="verified-tag">✓ Verified Buyer</span> · ' : ''}${formatDate(r.created_at)}</span>
        </div>
      </article>
    `).join('');
  }
  paintReviews();

  // Gallery switching + swipe + keyboard + lightbox + shared element arrival
  const zoomBox = container.querySelector('#pdp-zoom-box');
  const mainImg = container.querySelector('#pdp-main-img');
  hydrateProgressiveImages(container);
  playSharedProductArrival(mainImg, product.slug);
  if (showedSkeleton) triggerHandoffEnter(container.querySelector('.pdp-grid'));

  const goToImage = (idx) => {
    const nextIdx = ((idx % gallery.length) + gallery.length) % gallery.length;
    if (nextIdx === currentImgIdx) return;
    currentImgIdx = nextIdx;
    const nextUrl = gallery[currentImgIdx];
    container.querySelectorAll('[data-thumb-idx]').forEach((b) => {
      const act = Number(b.dataset.thumbIdx) === currentImgIdx;
      b.classList.toggle('is-active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    zoomBox.classList.remove('is-loaded', 'is-error', 'is-zoomed');
    zoomBox.querySelector('.img-shell__fallback')?.remove();
    mainImg.classList.add('is-switching');
    mainImg.dataset.imgHydrated = '0';
    mainImg.src = nextUrl;
    hydrateProgressiveImages(zoomBox.parentElement);
    window.setTimeout(() => mainImg.classList.remove('is-switching'), 160);
  };

  container.querySelectorAll('[data-thumb-idx]').forEach((btn) =>
    btn.addEventListener('click', () => goToImage(Number(btn.dataset.thumbIdx)))
  );
  container.querySelector('#pdp-img-prev')?.addEventListener('click', (e) => { e.stopPropagation(); goToImage(currentImgIdx - 1); });
  container.querySelector('#pdp-img-next')?.addEventListener('click', (e) => { e.stopPropagation(); goToImage(currentImgIdx + 1); });
  container.querySelector('#pdp-lightbox-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openGalleryLightbox(gallery, currentImgIdx, product.name);
  });

  // Route-scoped keyboard navigation (ArrowLeft / ArrowRight) on gallery
  if (gallery.length > 1) {
    const onPdpKey = (e) => {
      if (!zoomBox.isConnected) {
        document.removeEventListener('keydown', onPdpKey);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      if (document.querySelector('.modal-backdrop.is-open, .lightbox-backdrop.is-open')) return;
      goToImage(e.key === 'ArrowRight' ? currentImgIdx + 1 : currentImgIdx - 1);
    };
    document.addEventListener('keydown', onPdpKey);
  }

  // Swipe support on gallery stage
  let swipeStartX = 0;
  let swipeActive = false;
  zoomBox.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    swipeStartX = e.clientX;
    swipeActive = true;
  });
  zoomBox.addEventListener('pointerup', (e) => {
    if (!swipeActive) return;
    swipeActive = false;
    const dx = e.clientX - swipeStartX;
    if (Math.abs(dx) > 48 && gallery.length > 1) {
      goToImage(dx < 0 ? currentImgIdx + 1 : currentImgIdx - 1);
    }
  });

  // Pointer-tracking zoom (desktop fine pointer)
  zoomBox.addEventListener('mousemove', (e) => {
    if (window.matchMedia?.('(pointer: coarse)').matches) return;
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

  // Variants
  const priceEl = container.querySelector('#pdp-price');
  const stickyPriceEl = stickyBar.querySelector('#pdp-sticky-price');
  container.querySelectorAll('[data-variant-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedVariant = variants[Number(btn.dataset.variantIdx)] || variants[0];
      priceEl.textContent = formatINR(selectedVariant.price_inr);
      if (stickyPriceEl) stickyPriceEl.textContent = formatINR(selectedVariant.price_inr);
      container.querySelectorAll('[data-variant-idx]').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });

  // Qty
  const qtyVal = container.querySelector('#pdp-qty-val');
  container.querySelector('#pdp-qty-dec').addEventListener('click', () => { qty = Math.max(1, qty - 1); qtyVal.textContent = String(qty); });
  container.querySelector('#pdp-qty-inc').addEventListener('click', () => { qty = Math.min(Math.max(1, product.stock), qty + 1); qtyVal.textContent = String(qty); });

  const handleAdd = (btn) => {
    const result = addToCart(product, { variantLabel: selectedVariant.label, quantity: qty, openDrawer: true });
    if (!result.added) return;
    if (result.promise) {
      runButtonProgress(btn, () => result.promise, { loadingText: 'Adding...', successText: 'Added', errorText: 'Retry' }).catch(() => {});
    } else {
      flashButtonSuccess(btn, 'Added to Bag', 950);
    }
  };

  container.querySelector('#pdp-add-btn')?.addEventListener('click', (e) => handleAdd(e.currentTarget));
  stickyBar.querySelector('#pdp-sticky-add')?.addEventListener('click', (e) => handleAdd(e.currentTarget));
  container.querySelector('#pdp-buy-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const result = addToCart(product, { variantLabel: selectedVariant.label, quantity: qty, openDrawer: false });
    if (!result.added) return;
    if (result.promise) {
      try {
        await runButtonProgress(btn, () => result.promise, { loadingText: 'Preparing...', successText: 'Ready', errorText: 'Retry', restoreOnSuccess: false });
      } catch {
        return;
      }
    }
    navigate('/checkout');
  });

  // Review submit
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
        { loadingText: 'Posting...', successText: 'Posted', errorText: 'Retry' }
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  refreshReveals();
}
