import { escapeHtml, formatINR, formatDate, renderStars } from './utils.js';
import { isWishlisted } from './store.js';

const HEART_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;

export const COLLECTION_IDENTITY = [
  { slug: 'gamer-boond', key: 'gamer', num: '01', name: 'GAMER BOOND', shape: 'Gaming Controller', tagline: 'Game On, Germs Gone!', colorDot: '#2F6BFF' },
  { slug: 'travel-boond', key: 'travel', num: '02', name: 'TRAVEL BOOND', shape: 'Indian Railway Ticket', tagline: 'Safar Mein Safai!', colorDot: '#E07A22' },
  { slug: 'aqua-boond', key: 'aqua', num: '03', name: 'AQUA BOOND', shape: 'Water Bottle', tagline: 'Freshness Har Pal!', colorDot: '#168BD2' },
  { slug: 'nature-boond', key: 'nature', num: '04', name: 'NATURE BOOND', shape: 'Leaf', tagline: 'Prakriti Jaisi Taazgi!', colorDot: '#3B9E38' },
  { slug: 'fashion-boond', key: 'fashion', num: '05', name: 'FASHION BOOND', shape: 'T-Shirt', tagline: 'Style Bhi, Safai Bhi!', colorDot: '#6C84FF' },
];

export function renderWishlistButton(productId, { inline = false, dark = false } = {}) {
  const saved = isWishlisted(productId);
  const cls = ['wish-btn', inline ? 'wish-btn--inline' : '', dark ? 'wish-btn--dark' : '', saved ? 'is-saved' : ''].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" data-wish-toggle="${productId}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="${saved ? 'Remove from wishlist' : 'Save to wishlist'}" title="Wishlist">${HEART_SVG}</button>`;
}

export function renderProductCard(product) {
  const hasSale = product.compare_at_price_inr > product.price_inr;
  const savePct = Number(product.discount_percent) > 0
    ? Math.round(Number(product.discount_percent))
    : (hasSale ? Math.round(((product.compare_at_price_inr - product.price_inr) / product.compare_at_price_inr) * 100) : 0);
  const stockBadge = product.stock <= 0
    ? '<span class="stock-pill stock-pill--out">Out of stock</span>'
    : product.stock <= product.low_stock_threshold
      ? `<span class="stock-pill stock-pill--low">Only ${product.stock} left</span>`
      : `<span class="stock-pill">${product.stock} in stock</span>`;

  return `
    <article class="product-card reveal">
      <div class="product-card__media img-shell">
        <a href="/products/${encodeURIComponent(product.slug)}" data-link aria-label="View ${escapeHtml(product.name)}" style="display:block;width:100%;height:100%">
          <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)} — ${escapeHtml(product.shape_style)} paper soap" loading="lazy" />
        </a>
        <span class="product-card__badge">${Number(product.sheet_count || 50)} Sheets</span>
        ${savePct >= 1 ? `<span class="product-card__badge product-card__badge--sale">−${savePct}%</span>` : ''}
        ${renderWishlistButton(product.id)}
      </div>
      <div class="product-card__body">
        <span class="product-card__shape">${escapeHtml(product.shape_style || product.category_name || 'BOOND Edition')}</span>
        <h3 class="product-card__title">
          <a href="/products/${encodeURIComponent(product.slug)}" data-link>${escapeHtml(product.name)}</a>
        </h3>
        ${product.tagline ? `<p class="product-card__tagline">${escapeHtml(product.tagline)}</p>` : ''}
        <p class="product-card__desc">${escapeHtml(product.short_description)}</p>
        <div class="product-card__meta">
          <div>
            <span class="price tabular-nums">${formatINR(product.price_inr)}</span>
            ${hasSale ? `<span class="price-old tabular-nums">${formatINR(product.compare_at_price_inr)}</span>` : ''}
          </div>
          ${stockBadge}
        </div>
        <div class="product-card__actions">
          <a href="/products/${encodeURIComponent(product.slug)}" data-link class="btn btn--ghost btn--sm">Details</a>
          <button type="button" class="btn btn--primary btn--sm" data-add-to-cart="${product.id}" ${product.stock <= 0 ? 'disabled' : ''}>
            ${product.stock <= 0 ? 'Sold Out' : 'Add to Bag'}
          </button>
        </div>
      </div>
    </article>
  `;
}

export function renderCollectionsLookbook(products = []) {
  const activeProducts = Array.isArray(products) ? products.filter((p) => p && p.is_active !== false && !p.is_archived) : [];
  if (!activeProducts.length) return '';

  return activeProducts.map((product, idx) => {
    const isDarkBand = idx % 2 === 0;
    const flipped = idx % 2 === 1;
    const num = String(idx + 1).padStart(2, '0');
    const bgDriftX = flipped ? 0.45 : -0.45;
    const imgRot = flipped ? 7 : -7;
    const displayName = product.name;
    const displayShape = product.shape_style || product.category_name || 'Pocket Edition';
    const displayTagline = product.tagline || 'Har Shape Mein Safai.';
    const watermark = `${displayName.split(' ')[0].toUpperCase()} · ${displayShape.split(' ')[0].toUpperCase()}`;
    const imgUrl = product.cutout_url || product.image_url || '/assets/brand/product-collection.webp';
    const isCutout = Boolean(product.cutout_url);
    const hasSale = product.compare_at_price_inr > product.price_inr;
    const savePct = Number(product.discount_percent) > 0 ? Math.round(Number(product.discount_percent)) : 0;
    const stockText = product.stock <= 0
      ? 'Out of Stock'
      : product.stock <= product.low_stock_threshold
        ? `Only ${product.stock} Left`
        : `${product.stock} In Stock`;

    return `
      <article class="col-band ${flipped ? 'col-band--flip' : ''}" id="col-${escapeHtml(product.slug)}" style="--col-accent:${escapeHtml(product.accent_color || '#E07A22')}">
        <div class="col-band__bg-type" aria-hidden="true" data-parallax-x="${bgDriftX}">
          ${escapeHtml(watermark)} · ${escapeHtml(watermark)} · ${escapeHtml(watermark)}
        </div>

        <div class="container col-band__grid">
          <div class="col-band__visual">
            <span class="col-band__num" aria-hidden="true">${num}</span>
            <div class="col-band__ring" aria-hidden="true" data-parallax="0.16" data-parallax-rotate="18"></div>
            <a href="/products/${encodeURIComponent(product.slug)}" data-link aria-label="Explore ${escapeHtml(displayName)}" style="display:flex;justify-content:center;align-items:center">
              <img
                src="${escapeHtml(imgUrl)}"
                alt="${escapeHtml(displayName)} — ${escapeHtml(displayShape)} pocket paper soap"
                class="col-band__cutout"
                style="${isCutout ? '' : 'border-radius:16px'}"
                loading="lazy"
                data-parallax="-0.22"
                data-parallax-rotate="${imgRot}"
              />
            </a>
          </div>

          <div class="col-band__copy reveal">
            <div class="col-band__shape-badge">
              <i></i>
              <span>Edition ${num} · ${escapeHtml(displayShape)}</span>
            </div>
            <h3 class="col-band__title">${escapeHtml(displayName)}</h3>
            <p class="col-band__tagline">${escapeHtml(displayTagline)}</p>
            <p class="col-band__desc">${escapeHtml(product.short_description)}</p>
            <div class="col-band__price-row">
              <span class="col-band__price tabular-nums">${formatINR(product.price_inr)}</span>
              ${hasSale ? `<span class="col-band__mrp tabular-nums">${formatINR(product.compare_at_price_inr)}</span>` : ''}
              ${savePct >= 1 ? `<span class="col-band__stock">−${savePct}%</span>` : ''}
              <span class="col-band__stock">${escapeHtml(stockText)}</span>
            </div>
            <div class="col-band__actions">
              <a href="/products/${encodeURIComponent(product.slug)}" data-link class="btn ${isDarkBand ? 'btn--light' : 'btn--primary'}">Explore Edition</a>
              <button
                type="button"
                class="btn ${isDarkBand ? 'btn--glass-dark' : 'btn--ghost'}"
                data-add-to-cart="${product.id}"
                ${product.stock <= 0 ? 'disabled' : ''}
              >
                ${product.stock <= 0 ? 'Sold Out' : 'Add to Bag'}
              </button>
              ${renderWishlistButton(product.id, { inline: true, dark: isDarkBand })}
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

export function renderWhyFeatures() {
  const features = [
    {
      title: 'Pocket-First Form',
      desc: 'Ultra-thin dry sheets tuck cleanly into denim pockets, card wallets, sling bags, and college pouches.',
      icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M9 6V4h6v2"/><line x1="4" y1="12" x2="20" y2="12"/></svg>',
    },
    {
      title: 'Sculptural Silhouettes',
      desc: 'Controller, railway ticket, water bottle, leaf, and T-shirt cases designed to spark joy every day.',
      icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>',
    },
    {
      title: 'Dry-Seal Cases',
      desc: 'Every edition lives inside its own moisture-resistant protective sleeve keeping all 50 sheets crisp.',
      icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    },
    {
      title: 'Zero Liquid Hassles',
      desc: 'No spills on trains, flights, desks, or cafés — just solid dry paper soap that dissolves on contact.',
      icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
    },
  ];
  return `
    <div class="features-grid">
      ${features.map((f) => `
        <div class="feature-card reveal">
          <div class="feature-card__icon">${f.icon}</div>
          <h3>${escapeHtml(f.title)}</h3>
          <p>${escapeHtml(f.desc)}</p>
        </div>
      `).join('')}
    </div>
  `;
}

export const HOW_IT_WORKS_STEPS = [
  {
    num: 1,
    title: 'Take a dry sheet.',
    desc: 'Open your BOOND case with dry fingers and pull out one ultra-thin paper soap sheet.',
    badge: 'Step 01 · Pull Dry',
    stageTitle: 'One Thin Sheet. Zero Mess.',
    stageDesc: 'Every sheet stays crisp inside its protective pocket case until the moment you need it.',
    visual: '<div class="soap-sheet-demo"><span>BOOND</span><span style="opacity:0.55;font-size:0.6rem">SHEET</span></div>',
  },
  {
    num: 2,
    title: 'Add water.',
    desc: 'Hold the sheet on your palm and add a few drops of clean water from any tap or bottle.',
    badge: 'Step 02 · Activate',
    stageTitle: 'Dissolves Into Smooth Lather',
    stageDesc: 'Solid dry paper soap turns instantly into rich, gentle lather — zero bottle leaks.',
    visual: '<div class="bubble-cluster"><span></span><span></span><span></span><span></span></div>',
  },
  {
    num: 3,
    title: 'Wash and rinse.',
    desc: 'Rub palms together gently, rinse clean with water, and carry on feeling fresh.',
    badge: 'Step 03 · Rinse Fresh',
    stageTitle: 'Fresh Hands Anywhere',
    stageDesc: 'Ready for the next stop — campus, commute, road trip, or café.',
    visual: '<div style="color:var(--ink-light)"><svg width="78" height="78" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/><path d="M9.5 14.5a3 3 0 0 0 3 2.5"/></svg></div>',
  },
];

export function renderHowItWorks() {
  const s0 = HOW_IT_WORKS_STEPS[0];
  return `
    <div class="steps-shell" id="how-it-works">
      <div class="steps-list">
        ${HOW_IT_WORKS_STEPS.map((s, idx) => `
          <button type="button" class="step-btn ${idx === 0 ? 'is-active' : ''}" data-step-idx="${idx}" aria-pressed="${idx === 0 ? 'true' : 'false'}">
            <div class="step-btn__num">0${s.num}</div>
            <div>
              <h3>${escapeHtml(s.title)}</h3>
              <p>${escapeHtml(s.desc)}</p>
            </div>
            <span class="step-btn__arrow" aria-hidden="true">→</span>
          </button>
        `).join('')}
      </div>
      <div class="steps-stage" id="steps-stage">
        <div class="steps-stage__content-swap" id="steps-stage-swap" style="display:flex;flex-direction:column;align-items:center">
          <div class="steps-stage__visual" id="steps-stage-visual">${s0.visual}</div>
          <span class="steps-stage__badge" id="steps-stage-badge">${escapeHtml(s0.badge)}</span>
          <h3 id="steps-stage-title">${escapeHtml(s0.stageTitle)}</h3>
          <p class="muted" id="steps-stage-desc" style="max-width:340px;margin:0">${escapeHtml(s0.stageDesc)}</p>
        </div>
      </div>
    </div>
  `;
}

export function bindHowItWorks(container) {
  const root = container.querySelector('#how-it-works');
  if (!root) return;
  const btns = root.querySelectorAll('[data-step-idx]');
  const swap = root.querySelector('#steps-stage-swap');
  const visual = root.querySelector('#steps-stage-visual');
  const badge = root.querySelector('#steps-stage-badge');
  const title = root.querySelector('#steps-stage-title');
  const desc = root.querySelector('#steps-stage-desc');
  let swapTimer = null;

  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stepIdx);
      const s = HOW_IT_WORKS_STEPS[idx];
      if (!s || btn.classList.contains('is-active')) return;
      btns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const applyContent = () => {
        visual.innerHTML = s.visual;
        badge.textContent = s.badge;
        title.textContent = s.stageTitle;
        desc.textContent = s.stageDesc;
      };
      if (reduced || !swap) {
        applyContent();
        return;
      }
      window.clearTimeout(swapTimer);
      swap.classList.add('is-swapping');
      swapTimer = window.setTimeout(() => {
        applyContent();
        swap.classList.remove('is-swapping');
      }, 130);
    });
  });
}

export function renderReviewsSection(reviews, { showCta = true } = {}) {
  if (!reviews || reviews.length === 0) {
    return `
      <div class="empty-state-box reveal">
        <span class="eyebrow">100% Genuine Reviews</span>
        <h3>No customer reviews posted yet</h3>
        <p class="muted">We never display fake testimonials. Every review published here comes from real BOOND customers.</p>
        ${showCta ? '<a href="/shop" data-link class="btn btn--primary btn--sm">Explore Editions</a>' : ''}
      </div>
    `;
  }
  return `
    <div class="reviews-grid">
      ${reviews.map((r) => `
        <article class="review-card reveal">
          <div class="review-stars" aria-label="${r.rating} out of 5 stars">${renderStars(r.rating)}</div>
          ${r.title ? `<h4 style="margin-bottom:0.35rem">${escapeHtml(r.title)}</h4>` : ''}
          <p style="margin-bottom:0.6rem;color:var(--ink-secondary)">${escapeHtml(r.comment)}</p>
          ${r.product_name ? `<a href="/products/${encodeURIComponent(r.product_slug)}" data-link style="font-size:0.78rem;color:var(--accent-dark);font-weight:600">${escapeHtml(r.product_name)}</a>` : ''}
          <div class="review-card__meta">
            <strong>${escapeHtml(r.author_name)}</strong>
            <span>${r.is_verified_purchase ? '<span class="verified-tag">✓ Verified</span> · ' : ''}${formatDate(r.created_at)}</span>
          </div>
        </article>
      `).join('')}
    </div>
  `;
}

export function renderFaqSection(faqItems) {
  const items = Array.isArray(faqItems) ? faqItems : [];
  if (!items.length) return '';
  return `
    <div class="faq-list">
      ${items.map((item, idx) => `
        <details class="faq-item smooth-accordion reveal" ${idx === 0 ? 'open' : ''}>
          <summary>${escapeHtml(item.q)}</summary>
          <div class="accordion-panel">
            <div class="faq-item__body">${escapeHtml(item.a)}</div>
          </div>
        </details>
      `).join('')}
    </div>
  `;
}
