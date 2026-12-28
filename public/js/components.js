import { escapeHtml, formatINR, formatDate, renderStars } from './utils.js';

export function renderProductCard(product) {
  const hasSale = product.compare_at_price_inr > product.price_inr;
  const savePct = hasSale
    ? Math.round(((product.compare_at_price_inr - product.price_inr) / product.compare_at_price_inr) * 100)
    : 0;
  const stockBadge = product.stock <= 0
    ? '<span class="stock-pill stock-pill--out">Out of stock</span>'
    : product.stock <= product.low_stock_threshold
      ? `<span class="stock-pill stock-pill--low">Only ${product.stock} left</span>`
      : `<span class="stock-pill">${product.stock} in stock</span>`;

  return `
    <article class="product-card reveal">
      <a href="/products/${encodeURIComponent(product.slug)}" data-link class="product-card__media" aria-label="View ${escapeHtml(product.name)}">
        <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)} — ${escapeHtml(product.shape_style)} paper soap" loading="lazy" />
        <span class="product-card__badge">${Number(product.sheet_count || 50)} Sheets</span>
        ${hasSale && savePct >= 5 ? `<span class="product-card__badge product-card__badge--sale">-${savePct}%</span>` : ''}
      </a>
      <div class="product-card__body">
        <span class="product-card__shape">${escapeHtml(product.shape_style || product.category_name || 'BOOND Edition')}</span>
        <h3 class="product-card__title">
          <a href="/products/${encodeURIComponent(product.slug)}" data-link>${escapeHtml(product.name)}</a>
        </h3>
        <p class="product-card__desc">${escapeHtml(product.short_description)}</p>
        <div class="product-card__meta">
          <div>
            <span class="price">${formatINR(product.price_inr)}</span>
            ${hasSale ? `<span class="price-old">${formatINR(product.compare_at_price_inr)}</span>` : ''}
          </div>
          ${stockBadge}
        </div>
        <div class="product-card__actions">
          <a href="/products/${encodeURIComponent(product.slug)}" data-link class="btn btn--ghost btn--sm">View Details</a>
          <button type="button" class="btn btn--primary btn--sm" data-add-to-cart="${product.id}" ${product.stock <= 0 ? 'disabled' : ''}>
            ${product.stock <= 0 ? 'Sold Out' : 'Add to Cart'}
          </button>
        </div>
      </div>
    </article>
  `;
}

export function renderWhyFeatures() {
  const features = [
    {
      title: 'Compact & Portable',
      desc: 'Ultra-thin sheets tuck neatly into pockets, wallets, and pencil pouches.',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M9 6V4h6v2"/><line x1="4" y1="12" x2="20" y2="12"/></svg>',
    },
    {
      title: 'Easy to Carry',
      desc: 'Zero liquid spills. Solid dry format built for trains, metros, and flights.',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><line x1="16" y1="8" x2="2" y2="22"/></svg>',
    },
    {
      title: 'Creative Shapes',
      desc: 'Controller, railway ticket, bottle, leaf & T-shirt designs you love showing off.',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>',
    },
    {
      title: 'Protective Packaging',
      desc: 'Each edition comes in an individual moisture-resistant sleeve to keep sheets crisp.',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    },
    {
      title: 'Everyday Convenience',
      desc: 'Quick-dissolving sheets made for college, office desks, street food, and travel.',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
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
    title: 'Take a sheet.',
    desc: 'Open your BOOND case with dry fingers and slip out a single ultra-thin paper soap sheet.',
    badge: 'Step 01 • Pull Dry',
    stageTitle: 'One Thin Sheet, Zero Mess',
    stageDesc: 'Every sheet stays crisp and separate inside its protective pocket sleeve until you need it.',
    visual: '<div class="soap-sheet-demo">BOOND<br/>SHEET</div>',
  },
  {
    num: 2,
    title: 'Add water.',
    desc: 'Hold the sheet on your palm and add a few drops of clean water under any tap or bottle.',
    badge: 'Step 02 • Activate',
    stageTitle: 'Dissolves Into Smooth Lather',
    stageDesc: 'Water softens the dry paper soap immediately — no bottles, no drips in your bag.',
    visual: '<div class="bubble-cluster"><span></span><span></span><span></span><span></span></div>',
  },
  {
    num: 3,
    title: 'Wash your hands.',
    desc: 'Rub your palms together gently for a fresh, comfortable wash and rinse clean with water.',
    badge: 'Step 03 • Rinse Fresh',
    stageTitle: 'Fresh Hands Anywhere',
    stageDesc: 'Quick, easy, and ready for the next stop on your journey.',
    visual: '<div style="color:var(--boond-blue)"><svg width="88" height="88" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/><path d="M9.5 14.5a3 3 0 0 0 3 2.5"/></svg></div>',
  },
];

export function renderHowItWorks() {
  const s0 = HOW_IT_WORKS_STEPS[0];
  return `
    <div class="steps-shell" id="how-it-works">
      <div class="steps-list">
        ${HOW_IT_WORKS_STEPS.map((s, idx) => `
          <button type="button" class="step-btn ${idx === 0 ? 'is-active' : ''}" data-step-idx="${idx}">
            <div class="step-btn__num">0${s.num}</div>
            <div>
              <h3>${escapeHtml(s.title)}</h3>
              <p>${escapeHtml(s.desc)}</p>
            </div>
          </button>
        `).join('')}
      </div>
      <div class="steps-stage" id="steps-stage">
        <div class="steps-stage__visual" id="steps-stage-visual">${s0.visual}</div>
        <span class="steps-stage__badge" id="steps-stage-badge">${escapeHtml(s0.badge)}</span>
        <h3 id="steps-stage-title">${escapeHtml(s0.stageTitle)}</h3>
        <p class="muted" id="steps-stage-desc" style="max-width:340px;margin:0">${escapeHtml(s0.stageDesc)}</p>
      </div>
    </div>
  `;
}

export function bindHowItWorks(container) {
  const root = container.querySelector('#how-it-works');
  if (!root) return;
  const btns = root.querySelectorAll('[data-step-idx]');
  const visual = root.querySelector('#steps-stage-visual');
  const badge = root.querySelector('#steps-stage-badge');
  const title = root.querySelector('#steps-stage-title');
  const desc = root.querySelector('#steps-stage-desc');

  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stepIdx);
      const s = HOW_IT_WORKS_STEPS[idx];
      if (!s) return;
      btns.forEach((b) => b.classList.toggle('is-active', b === btn));
      visual.innerHTML = s.visual;
      badge.textContent = s.badge;
      title.textContent = s.stageTitle;
      desc.textContent = s.stageDesc;
    });
  });
}

export function renderReviewsSection(reviews, { showCta = true } = {}) {
  if (!reviews || reviews.length === 0) {
    return `
      <div class="empty-state-box reveal">
        <span class="eyebrow">100% Genuine Reviews</span>
        <h3>No customer reviews posted yet</h3>
        <p class="muted">We never display fake testimonials. Every review you see here is submitted by real BOOND customers.</p>
        ${showCta ? '<a href="/shop" data-link class="btn btn--primary btn--sm">Explore Editions &amp; Review</a>' : ''}
      </div>
    `;
  }
  return `
    <div class="reviews-grid">
      ${reviews.map((r) => `
        <article class="review-card reveal">
          <div class="review-stars" aria-label="${r.rating} out of 5 stars">${renderStars(r.rating)}</div>
          ${r.title ? `<h4 style="margin-bottom:0.35rem">${escapeHtml(r.title)}</h4>` : ''}
          <p style="margin-bottom:0.5rem">${escapeHtml(r.comment)}</p>
          ${r.product_name ? `<a href="/products/${encodeURIComponent(r.product_slug)}" data-link style="font-size:0.82rem;color:var(--boond-blue);font-weight:700">${escapeHtml(r.product_name)}</a>` : ''}
          <div class="review-card__meta">
            <strong>${escapeHtml(r.author_name)}</strong>
            <span>${r.is_verified_purchase ? '<span class="verified-tag">✓ Verified Buyer</span> • ' : ''}${formatDate(r.created_at)}</span>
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
        <details class="faq-item reveal" ${idx === 0 ? 'open' : ''}>
          <summary>${escapeHtml(item.q)}</summary>
          <div class="faq-item__body">${escapeHtml(item.a)}</div>
        </details>
      `).join('')}
    </div>
  `;
}
