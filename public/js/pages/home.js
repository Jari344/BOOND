import { state } from '../store.js';
import { escapeHtml } from '../utils.js';
import {
  renderCollectionsLookbook,
  renderHowItWorks,
  bindHowItWorks,
  renderReviewsSection,
} from '../components.js';

export function renderHomePage(container) {
  const s = state.settings || {};
  const products = (state.products || []).filter((p) => p && p.is_active !== false && !p.is_archived);

  const minPrice = products.length
    ? Math.min(...products.map((p) => Number(p.price_inr || 0)))
    : 49;
  const editionCount = products.length || 5;

  const introSentence = s.intro_heading || 'Not just soap. A quiet ritual engineered for your pocket.';
  const introWords = introSentence.split(/\s+/);
  const introWordsHtml = introWords.map((w, i) => {
    const cls = i >= introWords.length - 3 ? 'scroll-word scroll-word--accent' : 'scroll-word';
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
    <!-- ==================== SECTION 1: OBSIDIAN STUDIO HERO ==================== -->
    <section class="ed-hero" id="hero">
      <div class="ed-hero__bg-layer" aria-hidden="true" data-hero-parallax="0.2">
        <span class="ed-hero__bg-word">BOOND</span>
      </div>
      <div class="ed-hero__orbit" aria-hidden="true">
        <div class="orbit-ring orbit-ring--lg" data-hero-parallax="0.26" data-hero-rotate="16"></div>
        <div class="orbit-ring orbit-ring--sm" data-hero-parallax="0.4" data-hero-rotate="-24"></div>
      </div>

      <div class="container ed-hero__meta">
        <span class="ed-hero__meta-pill"><i></i> Edition 01 — ${String(editionCount).padStart(2, '0')} · Pocket Paper Soap</span>
        <span class="hindi-text" style="font-size:0.86rem">${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}</span>
      </div>

      <div class="container ed-hero__stage">
        <div class="ed-hero__copy">
          <h1 class="ed-hero__title">
            ${escapeHtml(s.hero_heading || 'The Future of Clean Is Here.')}
            <span>${escapeHtml(s.tagline_secondary || 'Different shapes, one quiet idea.')}</span>
          </h1>
          <p class="ed-hero__desc">
            ${escapeHtml(s.hero_subheading || 'Sculpted pocket paper soap crafted for everyday Indian carry. Five iconic shapes, fifty ultra-thin sheets inside each protective case.')}
          </p>
          <div class="ed-hero__ctas">
            <a href="#collections" class="btn btn--light btn--lg" id="hero-explore-btn">Explore Editions</a>
            <a href="/shop" data-link class="btn btn--glass-dark btn--lg">Shop All</a>
          </div>
        </div>

        <div class="ed-hero__product-wrap" data-hero-parallax="0.65" data-hero-rotate="6" data-hero-scale="0.06">
          <div class="ed-hero__product-float">
            <img src="${escapeHtml(gamer)}" alt="Gamer BOOND controller paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--tl" data-hero-parallax="0.48" data-hero-drift-x="-34" data-base-rotate="-14" data-hero-rotate="-12" />
            <img src="${escapeHtml(travel)}" alt="Travel BOOND ticket paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--tr" data-hero-parallax="0.72" data-hero-drift-x="36" data-base-rotate="12" data-hero-rotate="14" />
            <img src="${escapeHtml(aqua)}" alt="Aqua BOOND bottle shaped pocket paper soap" class="ed-hero__main-cutout" />
            <img src="${escapeHtml(nature)}" alt="Nature BOOND leaf paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--bl" data-hero-parallax="0.8" data-hero-drift-x="-28" data-base-rotate="8" data-hero-rotate="10" />
            <img src="${escapeHtml(fashion)}" alt="Fashion BOOND t-shirt paper soap" class="ed-hero__side-cutout ed-hero__side-cutout--br" data-hero-parallax="0.56" data-hero-drift-x="32" data-base-rotate="-10" data-hero-rotate="-12" />
          </div>
        </div>
      </div>

      <div class="container ed-hero__footer">
        <div class="hero-stats-strip">
          <div class="hero-stat"><strong data-roll-number="50">50</strong>sheets / pack</div>
          <div class="hero-stat"><strong data-roll-number="${editionCount}">${editionCount}</strong>signature shapes</div>
          <div class="hero-stat"><strong data-roll-number="${minPrice}" data-roll-prefix="₹" data-roll-suffix="+">₹${minPrice}+</strong>starting price</div>
          <div class="hero-stat"><strong>0%</strong>liquid spills</div>
        </div>
        <span>Free shipping across India above ₹${Number(s.free_shipping_above_inr || 299)}</span>
      </div>
    </section>

    <!-- Subtle Editorial Ticker -->
    <div class="marquee-strip" aria-hidden="true">
      <div class="marquee-track">
        ${[...products, ...products].map((p) => `<span>${escapeHtml(p.name)}</span><span class="sep">·</span>`).join('')}
        <span>Chhoti Si Boond, Badi Safai</span><span class="sep">·</span>
      </div>
    </div>

    <!-- ==================== SECTION 2: SCROLL-LIT MANIFESTO ==================== -->
    <section class="section ed-intro" id="intro">
      <div class="container">
        <span class="kicker">The Concept</span>
        <h2 class="ed-intro__headline" data-scroll-words>${introWordsHtml}</h2>

        <div class="ed-intro__grid">
          <div class="ed-intro__media" data-parallax="-0.12" data-parallax-rotate="-1.2">
            <img src="/assets/brand/product-collection.webp" alt="Complete BOOND shaped paper soap collection" loading="lazy" />
            <span class="ed-intro__media-cap">${String(editionCount).padStart(2, '0')} Iconic Pocket Shapes</span>
          </div>

          <div class="ed-intro__copy reveal">
            <p style="font-size:1.12rem;font-weight:500;color:var(--ink-dark)">
              ${escapeHtml(s.intro_text || 'BOOND brings a tactile, minimal twist to everyday handwashing with uniquely shaped, portable paper soap cases.')}
            </p>
            <p class="muted">
              No leaky travel bottles. No dull packets hidden at the bottom of your bag. Just ultra-thin, quick-dissolving soap sheets tucked inside collectible dry cases built to go everywhere.
            </p>
            <div class="ed-intro__metrics">
              <div class="ed-metric"><strong data-roll-number="50">50</strong><span>Sheets / Case</span></div>
              <div class="ed-metric"><strong data-roll-number="${editionCount}">${editionCount}</strong><span>Signature Shapes</span></div>
              <div class="ed-metric"><strong data-roll-number="0" data-roll-suffix="%">0%</strong><span>Liquid Spills</span></div>
              <div class="ed-metric"><strong data-roll-number="${minPrice}" data-roll-prefix="₹" data-roll-suffix="+">₹${minPrice}+</strong><span>Pocket Pricing</span></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.65rem">
              <a href="/shop" data-link class="btn btn--primary">Shop All Editions</a>
              <a href="/story" data-link class="btn btn--outline">Our Story</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== SECTION 3: ALTERNATING EDITORIAL COLLECTIONS ==================== -->
    <section id="collections">
      <div class="ed-collections-head">
        <div class="container">
          <div class="ed-collections-head__row">
            <div>
              <span class="kicker">Signature Editions</span>
              <h2>Pick Your Shape.</h2>
            </div>
            <p class="muted" style="max-width:410px;margin:0">
              Each BOOND edition carries its own silhouette, color accent, and story — stocked live from our store catalog.
            </p>
          </div>
          <div class="col-jump-strip">
            ${products.map((p) => `
              <a href="#col-${escapeHtml(p.slug)}" class="col-jump-chip" data-scroll-target="#col-${escapeHtml(p.slug)}">
                <i style="background:${escapeHtml(p.accent_color || '#E07A22')}"></i> ${escapeHtml(p.name)}
              </a>
            `).join('')}
          </div>
        </div>
      </div>

      ${renderCollectionsLookbook(products)}
    </section>

    <!-- ==================== SECTION 4: HOW IT WORKS ==================== -->
    <section class="section ed-how">
      <div class="container">
        <div class="ed-how__head">
          <div>
            <span class="kicker">Simple Ritual</span>
            <h2>Three Steps.<br/>One Fresh Feeling.</h2>
          </div>
          <p class="muted" style="max-width:340px;margin:0">
            Select each step to see how dry paper soap transforms into fresh lather anywhere.
          </p>
        </div>
        ${renderHowItWorks()}
      </div>
    </section>

    <!-- ==================== SECTION 5: WHY BOOND ==================== -->
    <section class="section section--cream">
      <div class="container why-layout">
        <div class="why-sticky">
          <span class="kicker">Designed For Real Life</span>
          <h2>Why BOOND<br/>Works Better.</h2>
          <p class="muted" style="max-width:400px">
            Thoughtfully shaped for Indian trains, campuses, street food stops, office desks, and long weekend drives.
          </p>
          <div class="why-lineup-frame" data-parallax="0.1" data-parallax-rotate="1">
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

    <!-- ==================== SECTION 6: BRAND STORY (OBSIDIAN) ==================== -->
    <section class="ed-story">
      <div class="ed-story__watermark" aria-hidden="true" data-parallax-x="-0.35">SMALL DROP · BIG IDEA</div>
      <div class="container ed-story__grid">
        <div class="ed-story__copy reveal">
          <span class="kicker kicker--light">Our Story</span>
          <h2 class="ed-story__title">
            Small Drop.<br/><span class="accent">Big Idea.</span>
          </h2>
          ${(Array.isArray(s.story_paragraphs) ? s.story_paragraphs : []).slice(0, 3).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
          <div style="margin-top:1.8rem;display:flex;flex-wrap:wrap;gap:0.75rem">
            <a href="/story" data-link class="btn btn--light">Read Full Story</a>
            <a href="/contact" data-link class="btn btn--glass-dark">Bulk &amp; Gifting</a>
          </div>
        </div>

        <div class="ed-story__visual">
          <div class="ed-story__card" data-parallax="-0.14" data-parallax-rotate="1.5">
            <img src="/assets/brand/logo-nav.png" alt="BOOND official brand mark" loading="lazy" />
            <p class="ed-story__quote hindi-text">“${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}”</p>
            <p style="margin:0;font-size:0.94rem;color:var(--ink-light-muted)">
              Rooted in modern Indian warmth — uniting heritage scalloped arch geometry with minimal pocket utility.
            </p>
          </div>
          <img src="${escapeHtml(aqua)}" alt="" class="ed-story__float-drop" aria-hidden="true" data-parallax="0.24" data-parallax-rotate="-12" loading="lazy" />
        </div>
      </div>
    </section>

    <!-- Genuine Customer Reviews -->
    <section class="reviews-band">
      <div class="container">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:1rem;margin-bottom:2rem">
          <div>
            <span class="kicker">Community Notes</span>
            <h2 style="font-size:clamp(1.75rem,3.2vw,2.4rem);margin:0">Customer Reviews</h2>
          </div>
          <span class="muted" style="font-size:0.86rem">Only genuine reviews submitted by real buyers appear here.</span>
        </div>
        ${renderReviewsSection(state.reviews)}
      </div>
    </section>

    <!-- ==================== SECTION 7: FINAL CTA ==================== -->
    <section class="ed-cta">
      <img src="${escapeHtml(gamer)}" alt="" class="ed-cta__cut ed-cta__cut--l" aria-hidden="true" data-parallax="-0.22" data-parallax-rotate="-14" loading="lazy" />
      <img src="${escapeHtml(travel)}" alt="" class="ed-cta__cut ed-cta__cut--r" aria-hidden="true" data-parallax="0.22" data-parallax-rotate="14" loading="lazy" />
      <div class="container ed-cta__inner reveal">
        <span class="kicker" style="justify-content:center">Ready to Carry Freshness?</span>
        <h2 class="ed-cta__title">${escapeHtml(s.cta_heading || 'Ready to Carry Clean Differently?')}</h2>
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
  container.querySelectorAll('[data-scroll-target]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      container.querySelector(a.dataset.scrollTarget)?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}
