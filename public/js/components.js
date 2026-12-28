import { escapeHtml, formatINR, formatDate, renderStars } from './utils.js';

export const COLLECTION_IDENTITY = [
  {
    slug: 'gamer-boond',
    key: 'gamer',
    num: '01',
    name: 'GAMER BOOND',
    shape: 'Gaming Controller',
    tagline: 'Game On, Germs Gone!',
    watermark: 'GAMER • PLAY',
    colorDot: '#7776D8',
    btnClass: 'btn--lemon',
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15" cy="11" r="1"/><circle cx="17.5" cy="13" r="1"/></svg>',
  },
  {
    slug: 'travel-boond',
    key: 'travel',
    num: '02',
    name: 'TRAVEL BOOND',
    shape: 'Indian Railway Ticket',
    tagline: 'Safar Mein Safai!',
    watermark: 'TRAVEL • SAFAR',
    colorDot: '#FF851B',
    btnClass: 'btn--primary',
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="15" x2="12" y2="15"/></svg>',
  },
  {
    slug: 'aqua-boond',
    key: 'aqua',
    num: '03',
    name: 'AQUA BOOND',
    shape: 'Water Bottle',
    tagline: 'Freshness Har Pal!',
    watermark: 'AQUA • FRESH',
    colorDot: '#168BD2',
    btnClass: 'btn--primary',
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
  },
  {
    slug: 'nature-boond',
    key: 'nature',
    num: '04',
    name: 'NATURE BOOND',
    shape: 'Leaf',
    tagline: 'Prakriti Jaisi Taazgi!',
    watermark: 'NATURE • LEAF',
    colorDot: '#2F7D20',
    btnClass: 'btn--primary',
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>',
  },
  {
    slug: 'fashion-boond',
    key: 'fashion',
    num: '05',
    name: 'FASHION BOOND',
    shape: 'T-Shirt',
    tagline: 'Style Bhi, Safai Bhi!',
    watermark: 'FASHION • STYLE',
    colorDot: '#7776D8',
    btnClass: 'btn--primary',
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>',
  },
];

export function renderProductCard(product) {
  const hasSale = product.compare_at_price_inr > product.price_inr;
  const savePct = hasSale
    ? Math.round(((product.compare_at_price_inr - product.price_inr) / product.compare_at_price_inr) * 100)
    : 0;
  const stockBadge = product.stock <= 0
    ? '<span class="stock-pill stock-pill--out">Sold out</span>'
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
          <a href="/products/${encodeURIComponent(product.slug)}" data-link class="btn btn--ghost btn--sm">Details</a>
          <button type="button" class="btn btn--primary btn--sm" data-add-to-cart="${product.id}" ${product.stock <= 0 ? 'disabled' : ''}>
            ${product.stock <= 0 ? 'Sold Out' : 'Add to Cart'}
          </button>
        </div>
      </div>
    </article>
  `;
}

export function renderCollectionsLookbook(products) {
  return COLLECTION_IDENTITY.map((meta, idx) => {
    const product = products.find((p) => p.slug === meta.slug);
    const flipped = idx % 2 === 1;
    const bgDriftX = flipped ? 0.55 : -0.55;
    const imgRot = flipped ? 10 : -10;
    const imgUrl = product?.cutout_url || product?.image_url || `/assets/products/${meta.slug}-cut.png`;
    const price = product ? formatINR(product.price_inr) : '₹79';
    const mrp = product && product.compare_at_price_inr > product.price_inr ? formatINR(product.compare_at_price_inr) : '';
    const stockText = !product
      ? 'Available'
      : product.stock <= 0
        ? 'Out of Stock'
        : product.stock <= product.low_stock_threshold
          ? `Only ${product.stock} Left`
          : `${product.stock} In Stock`;

    return `
      <article class="col-band col-band--${meta.key} ${flipped ? 'col-band--flip' : ''}" id="col-${meta.key}">
        <div class="col-band__bg-type" aria-hidden="true" data-parallax-x="${bgDriftX}">
          ${escapeHtml(meta.watermark)} • ${escapeHtml(meta.watermark)} • ${escapeHtml(meta.watermark)}
        </div>

        <div class="container col-band__grid">
          <div class="col-band__visual">
            <span class="col-band__num" aria-hidden="true" data-parallax="-0.2">${meta.num}</span>
            <div class="col-band__ring" aria-hidden="true" data-parallax="0.18" data-parallax-rotate="25"></div>
            <div class="col-band__ring col-band__ring--inner" aria-hidden="true" data-parallax="-0.22" data-parallax-rotate="-35"></div>
            <a href="/products/${encodeURIComponent(meta.slug)}" data-link aria-label="Explore ${escapeHtml(meta.name)}" style="display:flex;justify-content:center;align-items:center">
              <img
                src="${escapeHtml(imgUrl)}"
                alt="${escapeHtml(meta.name)} — ${escapeHtml(meta.shape)} pocket paper soap"
                class="col-band__cutout"
                loading="lazy"
                data-parallax="-0.28"
                data-parallax-rotate="${imgRot}"
              />
            </a>
          </div>

          <div class="col-band__copy reveal">
            <div class="col-band__shape-badge">
              ${meta.icon}
              <span>Edition ${meta.num} • ${escapeHtml(meta.shape)}</span>
            </div>
            <h3 class="col-band__title">${escapeHtml(meta.name)}</h3>
            <p class="col-band__tagline">${escapeHtml(meta.tagline)}</p>
            <p class="col-band__desc">
              ${escapeHtml(product?.short_description || `Uniquely shaped ${meta.shape.toLowerCase()} pocket case packing 50 ultra-thin, quick-dissolving paper soap sheets.`)}
            </p>
            <div class="col-band__price-row">
              <span class="col-band__price">${price}</span>
              ${mrp ? `<span class="col-band__mrp">${mrp}</span>` : ''}
              <span class="col-band__stock">${escapeHtml(stockText)}</span>
            </div>
            <div class="col-band__actions">
              <a href="/products/${encodeURIComponent(meta.slug)}" data-link class="btn ${meta.btnClass}">Explore Edition</a>
              ${product ? `
                <button type="button" class="btn btn--ghost" style="${meta.key === 'gamer' ? 'color:#fff;border-color:rgba(255,255,255,0.45)' : 'border-color:var(--col-ink);color:var(--col-ink)'}" data-add-to-cart="${product.id}" ${product.stock <= 0 ? 'disabled' : ''}>
                  ${product.stock <= 0 ? 'Sold Out' : 'Add to Cart'}
                </button>
              ` : ''}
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
      title: 'Portable Design',
      desc: 'Ultra-thin sheets tuck neatly into pockets, wallets, sling bags, and college pouches.',
      icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M9 6V4h6v2"/><line x1="4" y1="12" x2="20" y2="12"/></svg>',
    },
    {
      title: 'Creative Shapes',
      desc: 'Controller, railway ticket, water bottle, leaf & T-shirt designs crafted to spark joy.',
      icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>',
    },
    {
      title: 'Individual Protective Packaging',
      desc: 'Each edition arrives inside its own moisture-resistant pocket sleeve keeping sheets crisp.',
      icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    },
    {
      title: 'Convenient Everyday Use',
      desc: 'Zero liquid spills on trains, flights, desks, and café stops — dissolves cleanly in water.',
      icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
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
    desc: 'Open your BOOND case with dry fingers and pull out one ultra-thin paper soap sheet.',
    badge: 'Step 01 • Pull Dry',
    stageTitle: 'One Thin Sheet. Zero Mess.',
    stageDesc: 'Every sheet stays crisp inside its protective pocket case until the moment you need it.',
    visual: '<div class="soap-sheet-demo"><span>BOOND</span><span style="opacity:0.65;font-size:0.62rem">SHEET</span></div>',
  },
  {
    num: 2,
    title: 'Add water.',
    desc: 'Hold the sheet on your palm and add a few drops of clean water from any tap or bottle.',
    badge: 'Step 02 • Activate',
    stageTitle: 'Dissolves Into Smooth Lather',
    stageDesc: 'Solid dry paper soap turns instantly into rich, gentle lather — zero bottle leaks.',
    visual: '<div class="bubble-cluster"><span></span><span></span><span></span><span></span></div>',
  },
  {
    num: 3,
    title: 'Wash your hands.',
    desc: 'Rub palms together gently, rinse clean with water, and carry on feeling fresh.',
    badge: 'Step 03 • Rinse Fresh',
    stageTitle: 'Fresh Hands Anywhere',
    stageDesc: 'Ready for the next stop — college, commute, road trip, or café.',
    visual: '<div style="color:var(--boond-navy)"><svg width="86" height="86" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/><path d="M9.5 14.5a3 3 0 0 0 3 2.5"/></svg></div>',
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
            <span class="step-btn__arrow" aria-hidden="true">→</span>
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
        <p class="muted">We never display fake testimonials. Every review shown here comes from real BOOND customers.</p>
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
          ${r.product_name ? `<a href="/products/${encodeURIComponent(r.product_slug)}" data-link style="font-size:0.8rem;color:var(--boond-periwinkle-dark);font-weight:700;text-transform:uppercase;letter-spacing:0.06em">${escapeHtml(r.product_name)}</a>` : ''}
          <div class="review-card__meta">
            <strong>${escapeHtml(r.author_name)}</strong>
            <span>${r.is_verified_purchase ? '<span class="verified-tag">✓ Verified</span> • ' : ''}${formatDate(r.created_at)}</span>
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
