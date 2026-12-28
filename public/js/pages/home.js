import { state } from '../store.js';
import { escapeHtml } from '../utils.js';
import {
  renderCollectionsLookbook,
  renderHowItWorks,
  bindHowItWorks,
  renderReviewsSection,
} from '../components.js';

function dropletSvg(color = '#168BD2', stroke = '#073B70') {
  return `<svg viewBox="0 0 40 52" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M20 3C20 3 5 22.5 5 33.5C5 42.06 11.72 49 20 49C28.28 49 35 42.06 35 33.5C35 22.5 20 3 20 3Z" fill="${color}" fill-opacity="0.28" stroke="${stroke}" stroke-width="2"/>
    <path d="M13 31C13 35.42 16 39 20 39" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`;
}

export function renderHomePage(container) {
  const s = state.settings || {};
  const products = state.products || [];

  const introSentence = 'NOT JUST SOAP. A LITTLE IDEA THAT GOES A LONG WAY.';
  const introWordsHtml = introSentence.split(' ').map((w, i) => {
    const cls = i === 3 || i === 4 ? 'scroll-word scroll-word--peri' : i === 8 || i === 9 ? 'scroll-word scroll-word--outline' : 'scroll-word';
    return `<span class="${cls}">${escapeHtml(w)}</span>`;
  }).join(' ');

  const bySlug = (slug) => products.find((p) => p.slug === slug);
  const pickImg = (slug, fallback) => {
    const p = bySlug(slug);
    return (p && (p.cutout_url || p.image_url)) || fallback;
  };
  const aqua = pickImg('aqua-boond', '/assets/products/aqua-boond-cut.png');
  const gamer = pickImg('gamer-boond', '/assets/products/gamer-boond-cut.png');
  const travel = pickImg('travel-boond', '/assets/products/travel-boond-cut.png');
  const nature = pickImg('nature-boond', '/assets/products/nature-boond-cut.png');
  const fashion = pickImg('fashion-boond', '/assets/products/fashion-boond-cut.png');

  container.innerHTML = `
    <!-- ==================== SECTION 1 — EDITORIAL LEMON HERO (5-LAYER PARALLAX) ==================== -->
    <section class="ed-hero" id="hero">
      <!-- Layer A: Background watermark (0.15x scroll speed) -->
      <div class="ed-hero__bg-layer" aria-hidden="true" data-hero-parallax="0.15">
        <span class="ed-hero__bg-word">BOOND</span>
      </div>

      <!-- Layer B: Decorative thin outlined circles (mixed speeds & opposing directions) -->
      <div class="ed-hero__orbit" aria-hidden="true">
        <div class="orbit-ring orbit-ring--lg" data-hero-parallax="0.22" data-hero-rotate="24"></div>
        <div class="orbit-ring orbit-ring--dash" data-hero-parallax="0.48" data-hero-rotate="-40"></div>
        <div class="orbit-ring orbit-ring--sm" data-hero-parallax="0.30" data-hero-drift-x="48" data-hero-rotate="55"></div>
        <div class="orbit-ring orbit-ring--xs" data-hero-parallax="1.22" data-hero-drift-x="-34"></div>
        <span class="orbit-dot orbit-dot--1" data-hero-parallax="0.88" data-hero-drift-x="-28"></span>
        <span class="orbit-dot orbit-dot--2" data-hero-parallax="0.25" data-hero-drift-x="36"></span>
        <span class="orbit-dot orbit-dot--3" data-hero-parallax="1.18" data-hero-drift-x="22"></span>
      </div>

      <!-- Top micro editorial meta -->
      <div class="container ed-hero__meta">
        <span class="ed-hero__meta-pill"><i></i> Edition 01 — 05 / Pocket Paper Soap</span>
        <span class="hindi-text" style="font-size:0.86rem;font-weight:700">${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}</span>
      </div>

      <!-- Central Layered Composition -->
      <div class="container ed-hero__stage">
        <!-- Layer C (Back): Oversized Solid + Outlined Typography behind product (0.35x) -->
        <h1 class="ed-hero__type-back" aria-label="The future of clean is here">
          <span class="ed-hero__line ed-hero__line--navy" data-hero-parallax="0.35" data-hero-drift-x="-55">THE FUTURE</span>
          <span class="ed-hero__line ed-hero__line--periwinkle" data-hero-parallax="0.40" data-hero-drift-x="62">OF CLEAN</span>
          <span class="ed-hero__line ed-hero__line--ghost-space">IS HERE</span>
        </h1>

        <!-- Layer D: Central Floating Product Composition (0.65x + rotation + scale) -->
        <div class="ed-hero__product-wrap" data-hero-parallax="0.65" data-hero-rotate="9" data-hero-scale="0.09">
          <div class="ed-hero__product-float">
            <img src="${escapeHtml(gamer)}" alt="Gamer BOOND controller paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--tl" data-hero-parallax="0.52" data-hero-drift-x="-42" data-base-rotate="-16" data-hero-rotate="-14" />
            <img src="${escapeHtml(travel)}" alt="Travel BOOND ticket paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--tr" data-hero-parallax="0.72" data-hero-drift-x="46" data-base-rotate="15" data-hero-rotate="16" />
            <img src="${escapeHtml(aqua)}" alt="Aqua BOOND bottle shaped pocket paper soap" class="ed-hero__main-cutout" />
            <img src="${escapeHtml(nature)}" alt="Nature BOOND leaf paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--bl" data-hero-parallax="0.80" data-hero-drift-x="-32" data-base-rotate="10" data-hero-rotate="12" />
            <img src="${escapeHtml(fashion)}" alt="Fashion BOOND t-shirt paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--br" data-hero-parallax="0.58" data-hero-drift-x="36" data-base-rotate="-12" data-hero-rotate="-16" />
          </div>
        </div>

        <!-- Layer C (Front): Overlapping Outlined Transparent-Fill Typography (0.35x opposing drift) -->
        <div class="ed-hero__type-front" aria-hidden="true">
          <span class="ed-hero__line ed-hero__line--ghost-space">THE FUTURE</span>
          <span class="ed-hero__line ed-hero__line--outline-peri" data-hero-parallax="0.40" data-hero-drift-x="62">OF CLEAN</span>
          <span class="ed-hero__line ed-hero__line--outline" data-hero-parallax="0.32" data-hero-drift-x="-68">IS HERE</span>
        </div>

        <!-- Layer E: Foreground Decorative Water Droplets & Stamp (1.15x!) -->
        <div class="ed-hero__fg-layer" aria-hidden="true">
          <div class="fg-drop fg-drop--1" data-hero-parallax="1.15" data-hero-rotate="-18">${dropletSvg('#168BD2', '#073B70')}</div>
          <div class="fg-drop fg-drop--2" data-hero-parallax="1.25" data-hero-rotate="22">${dropletSvg('#7776D8', '#073B70')}</div>
          <div class="fg-drop fg-drop--3" data-hero-parallax="1.12" data-hero-rotate="-12">${dropletSvg('#FF851B', '#073B70')}</div>
          <div class="fg-drop fg-drop--4" data-hero-parallax="1.18" data-hero-rotate="14">${dropletSvg('#168BD2', '#073B70')}</div>
          <div class="fg-stamp" data-hero-parallax="1.15" data-hero-rotate="48" data-base-rotate="-8">
            <span><strong>50</strong>Sheets<br/>Per Pack</span>
          </div>
        </div>
      </div>

      <!-- Bottom Copy & CTAs -->
      <div class="container ed-hero__footer">
        <div class="ed-hero__subcopy">
          <p class="ed-hero__tagline">CHHOTI SI BOOND, BADI SAFAI.</p>
          <p class="ed-hero__desc">${escapeHtml(s.hero_subheading || 'Discover a new way to carry everyday cleanliness. Different shapes, one fresh idea.')}</p>
        </div>
        <div class="ed-hero__ctas">
          <a href="#collections" class="btn btn--primary btn--lg" id="hero-explore-btn">Explore Collection</a>
          <a href="#intro" class="btn btn--outline btn--lg" id="hero-discover-btn">Discover BOOND</a>
        </div>
      </div>
    </section>

    <!-- Editorial Marquee Strip -->
    <div class="marquee-strip" aria-hidden="true">
      <div class="marquee-track">
        <span>GAMER BOOND</span><span class="sep">✦</span>
        <span>TRAVEL BOOND</span><span class="sep">✦</span>
        <span>AQUA BOOND</span><span class="sep">✦</span>
        <span>NATURE BOOND</span><span class="sep">✦</span>
        <span>FASHION BOOND</span><span class="sep">✦</span>
        <span>CHHOTI SI BOOND, BADI SAFAI</span><span class="sep">✦</span>
        <span>GAMER BOOND</span><span class="sep">✦</span>
        <span>TRAVEL BOOND</span><span class="sep">✦</span>
        <span>AQUA BOOND</span><span class="sep">✦</span>
        <span>NATURE BOOND</span><span class="sep">✦</span>
        <span>FASHION BOOND</span><span class="sep">✦</span>
        <span>CHHOTI SI BOOND, BADI SAFAI</span><span class="sep">✦</span>
      </div>
    </div>

    <!-- ==================== SECTION 2 — INTRODUCTION (Scroll-Lit Oversized Type) ==================== -->
    <section class="section section--cream ed-intro" id="intro">
      <div class="container">
        <span class="kicker kicker--periwinkle">The Concept</span>
        <h2 class="ed-intro__headline" data-scroll-words>
          ${introWordsHtml}
        </h2>

        <div class="ed-intro__grid">
          <div class="ed-intro__media" data-parallax="-0.16" data-parallax-rotate="-2">
            <img src="/assets/brand/product-collection.webp" alt="Complete BOOND shaped paper soap collection" loading="lazy" />
            <span class="ed-intro__media-cap">05 Iconic Pocket Shapes</span>
          </div>

          <div class="ed-intro__copy reveal">
            <p style="font-size:1.2rem;font-weight:600;color:var(--boond-navy)">
              ${escapeHtml(s.intro_text || 'BOOND brings a creative twist to everyday handwashing with uniquely shaped, portable paper soap products.')}
            </p>
            <p class="muted">
              No leaky travel bottles. No dull packets hidden at the bottom of your bag. Just ultra-thin, quick-dissolving soap sheets tucked inside collectible cases shaped like the things young India actually carries and loves.
            </p>
            <div class="ed-intro__metrics">
              <div class="ed-metric"><strong>50</strong><span>Sheets / Case</span></div>
              <div class="ed-metric"><strong>05</strong><span>Signature Shapes</span></div>
              <div class="ed-metric"><strong>0%</strong><span>Liquid Spills</span></div>
              <div class="ed-metric"><strong>₹69+</strong><span>Pocket Pricing</span></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.75rem">
              <a href="/shop" data-link class="btn btn--primary">Shop All Editions</a>
              <a href="/story" data-link class="btn btn--outline">Our Story</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== SECTION 3 — 5 SIGNATURE PRODUCT COLLECTIONS ==================== -->
    <section id="collections">
      <div class="ed-collections-head">
        <div class="container">
          <div class="ed-collections-head__row">
            <div>
              <span class="kicker kicker--saffron">Five Identities • One Fresh Idea</span>
              <h2>Pick Your <span class="text-outline--navy">Shape.</span></h2>
            </div>
            <p class="muted" style="max-width:420px;margin:0">
              Each BOOND edition carries its own colour, silhouette, and mood — all stocked live from our store database.
            </p>
          </div>
          <div class="col-jump-strip">
            ${products.filter((p) => p.is_active !== false && !p.is_archived).map((p) => `
              <a href="#col-${escapeHtml(p.slug)}" class="col-jump-chip" data-scroll-target="#col-${escapeHtml(p.slug)}">
                <i style="background:${escapeHtml(p.accent_color || '#7776D8')}"></i> ${escapeHtml(p.name)}
              </a>
            `).join('')}
          </div>
        </div>
      </div>

      ${renderCollectionsLookbook(products)}
    </section>

    <!-- ==================== SECTION 4 — HOW IT WORKS ==================== -->
    <section class="section ed-how">
      <div class="container">
        <div class="ed-how__head">
          <div>
            <span class="kicker">Simple Ritual</span>
            <h2>Three Steps.<br/><span class="text-outline--navy">One Fresh Feeling.</span></h2>
          </div>
          <p style="max-width:360px;margin:0;color:var(--boond-navy);font-weight:500">
            Select each step below to see how dry paper soap transforms into fresh lather anywhere.
          </p>
        </div>
        ${renderHowItWorks()}
      </div>
    </section>

    <!-- ==================== SECTION 5 — WHY BOOND (Asymmetrical Editorial Layout) ==================== -->
    <section class="section section--cream">
      <div class="container why-layout">
        <div class="why-sticky">
          <span class="kicker kicker--periwinkle">Designed For Real Life</span>
          <h2>Why <span class="text-outline--periwinkle">BOOND</span><br/>Works Better.</h2>
          <p class="muted" style="max-width:420px">
            Thoughtfully engineered for Indian trains, campuses, street food stops, office desks, and long weekend drives.
          </p>
          <div class="why-lineup-frame" data-parallax="0.14" data-parallax-rotate="1.5">
            <img src="/assets/brand/product-lineup.webp" alt="BOOND full shaped paper soap lineup" loading="lazy" />
          </div>
        </div>

        <div class="why-list">
          <div class="why-row reveal">
            <span class="why-row__num">01</span>
            <div>
              <h3>Portable Design</h3>
              <p>Featherlight and slimmer than a compact mirror. Slides effortlessly into denim pockets, card wallets, sling bags, and college pouches.</p>
            </div>
          </div>
          <div class="why-row reveal">
            <span class="why-row__num">02</span>
            <div>
              <h3>Creative Shapes</h3>
              <p>From a deep-navy gaming controller to an iconic Indian railway ticket — everyday hygiene redesigned as something you actually enjoy carrying.</p>
            </div>
          </div>
          <div class="why-row reveal">
            <span class="why-row__num">03</span>
            <div>
              <h3>Individual Protective Packaging</h3>
              <p>Every BOOND edition sits inside its own moisture-resistant protective sleeve so all 50 thin sheets stay crisp, flat, and dry until use.</p>
            </div>
          </div>
          <div class="why-row reveal">
            <span class="why-row__num">04</span>
            <div>
              <h3>Convenient Everyday Use</h3>
              <p>Solid dry format means zero cabin-bag liquid hassles and zero spills. Pull one sheet, add water, rinse clean — anywhere, anytime.</p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== SECTION 6 — BRAND STORY (Deep Navy Editorial Stage) ==================== -->
    <section class="ed-story">
      <div class="ed-story__watermark" aria-hidden="true" data-parallax-x="-0.45">SMALL DROP • BIG IDEA</div>

      <div class="container ed-story__grid">
        <div class="ed-story__copy reveal">
          <span class="kicker kicker--lemon">Our Story</span>
          <h2 class="ed-story__title">
            Small Drop.<br/><span class="accent">Big Idea.</span>
          </h2>
          ${(Array.isArray(s.story_paragraphs) ? s.story_paragraphs : []).slice(0, 3).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
          <div style="margin-top:1.8rem;display:flex;flex-wrap:wrap;gap:0.8rem">
            <a href="/story" data-link class="btn btn--lemon">Read Full Story</a>
            <a href="/contact" data-link class="btn btn--ghost" style="color:#fff;border-color:rgba(255,255,255,0.45)">Bulk / Gifting</a>
          </div>
        </div>

        <div class="ed-story__visual">
          <div class="ed-story__card" data-parallax="-0.18" data-parallax-rotate="2.5">
            <img src="/assets/brand/logo-nav.png" alt="BOOND official brand mark" loading="lazy" />
            <p class="ed-story__quote">“${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}”</p>
            <p class="muted" style="margin:0;font-size:0.94rem">
              Rooted in modern Indian warmth — uniting heritage scalloped arch geometry with bold, playful pocket utility.
            </p>
          </div>
          <img src="${escapeHtml(aqua)}" alt="" class="ed-story__float-drop" aria-hidden="true" data-parallax="0.32" data-parallax-rotate="-16" loading="lazy" />
        </div>
      </div>
    </section>

    <!-- Genuine Customer Reviews Band (Real DB Only) -->
    <section class="reviews-band">
      <div class="container">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:1rem;margin-bottom:2rem">
          <div>
            <span class="kicker">Community Notes</span>
            <h2 style="font-size:clamp(1.8rem,3.4vw,2.6rem);text-transform:uppercase;margin:0">Customer Reviews</h2>
          </div>
          <span class="muted" style="font-size:0.88rem">Only genuine reviews submitted by real buyers appear here.</span>
        </div>
        ${renderReviewsSection(state.reviews)}
      </div>
    </section>

    <!-- ==================== SECTION 7 — FINAL CTA (Lemon Cream) ==================== -->
    <section class="ed-cta">
      <div class="ed-cta__circle" aria-hidden="true" data-parallax="0.16" data-parallax-scale="0.14"></div>
      <img src="${escapeHtml(gamer)}" alt="" class="ed-cta__cut ed-cta__cut--l" aria-hidden="true" data-parallax="-0.3" data-parallax-rotate="-18" loading="lazy" />
      <img src="${escapeHtml(travel)}" alt="" class="ed-cta__cut ed-cta__cut--r" aria-hidden="true" data-parallax="0.3" data-parallax-rotate="18" loading="lazy" />

      <div class="container ed-cta__inner reveal">
        <span class="kicker" style="justify-content:center">Ready To Carry Freshness?</span>
        <h2 class="ed-cta__title">${escapeHtml(s.cta_heading || 'READY FOR A FRESH NEW IDEA?')}</h2>
        <p class="ed-cta__sub">Free shipping across India on orders above ₹${Number(s.free_shipping_above_inr || 299)}. Pick your shape today.</p>
        <a href="/shop" data-link class="btn btn--primary btn--lg">Shop BOOND</a>
      </div>
    </section>
  `;

  bindHowItWorks(container);

  container.querySelector('#hero-explore-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    container.querySelector('#collections')?.scrollIntoView({ behavior: 'smooth' });
  });
  container.querySelector('#hero-discover-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    container.querySelector('#intro')?.scrollIntoView({ behavior: 'smooth' });
  });
  container.querySelectorAll('[data-scroll-target]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      container.querySelector(a.dataset.scrollTarget)?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}
