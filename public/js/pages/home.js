import { state } from '../store.js';
import { escapeHtml } from '../utils.js';
import {
  renderProductCard,
  renderWhyFeatures,
  renderHowItWorks,
  bindHowItWorks,
  renderReviewsSection,
  renderFaqSection,
} from '../components.js';

export function renderHomePage(container) {
  const s = state.settings || {};
  const featured = state.products.filter((p) => p.is_featured);
  const collection = featured.length ? featured : state.products;

  container.innerHTML = `
    <!-- SECTION 1 — HERO (Parallax + Official Banner + Water Droplets) -->
    <section class="hero">
      <svg class="hero__arch" viewBox="0 0 800 320" fill="none" aria-hidden="true" data-parallax="0.08">
        <path d="M20 300 H120 C120 205 210 175 260 185 C270 115 350 75 400 22 C450 75 530 115 540 185 C590 175 680 205 680 300 H780" stroke="#FF851B" stroke-width="10" stroke-linecap="round"/>
      </svg>

      <div class="droplet-layer" aria-hidden="true">
        <span class="drop drop--1" data-parallax="-0.22"></span>
        <span class="drop drop--2" data-parallax="0.18"></span>
        <span class="drop drop--3" data-parallax="-0.16"></span>
        <span class="drop drop--4" data-parallax="0.24"></span>
        <span class="drop drop--5" data-parallax="-0.14"></span>
      </div>

      <div class="container hero__grid">
        <div class="hero__copy">
          <span class="hero__hindi">${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}</span>
          <h1 class="hero__title">${escapeHtml(s.hero_heading || 'Safai Ab Har Shape Mein!')}</h1>
          <p class="hero__subtitle">${escapeHtml(s.hero_subheading || 'Chhoti si BOOND, roz ki safai ka naya andaaz.')}</p>
          <div class="hero__ctas">
            <a href="#collection" class="btn btn--primary btn--lg" id="hero-explore-btn">Explore Products</a>
            <a href="/shop" data-link class="btn btn--saffron btn--lg">Shop Now</a>
          </div>
          <div class="hero__highlights">
            <span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg> Ultra Thin</span>
            <span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg> Travel Friendly</span>
            <span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg> 50 Sheets / Pack</span>
          </div>
        </div>

        <div class="hero__visual">
          <div class="hero__banner-card" data-parallax="0.1">
            <img src="${escapeHtml(s.banner_url || '/assets/brand/banner.webp')}" alt="BOOND official brand banner — छोटी सी बूंद, बड़ी सफ़ाई।" />
          </div>
          <div class="hero__floating-badge" data-parallax="-0.08">
            <i></i> ${escapeHtml(s.tagline_secondary || 'Har Shape Mein Safai.')}
          </div>
        </div>
      </div>

      <div class="hero__wave" aria-hidden="true">
        <svg viewBox="0 0 1440 80" preserveAspectRatio="none">
          <path d="M0,36 C240,86 480,-4 720,42 C960,88 1200,14 1440,48 L1440,80 L0,80 Z" fill="#FFFFFF"/>
        </svg>
      </div>
    </section>

    <!-- SECTION 2 — MEET BOOND -->
    <section class="section section--white">
      <div class="container intro-grid">
        <div class="intro-media reveal" data-parallax="0.06">
          <img src="/assets/brand/product-collection.webp" alt="Complete BOOND shaped paper soap collection" loading="lazy" />
        </div>
        <div class="reveal">
          <span class="eyebrow"><span class="eyebrow__dot"></span> Modern Indian Hygiene</span>
          <h2 style="font-size:clamp(2rem,3.6vw,2.7rem);margin-bottom:0.85rem">${escapeHtml(s.intro_heading || 'Meet BOOND')}</h2>
          <p style="font-size:1.08rem;color:var(--boond-ink);margin-bottom:1.1rem">
            ${escapeHtml(s.intro_text || 'BOOND brings a creative twist to everyday handwashing with uniquely shaped, portable paper soap products.')}
          </p>
          <p class="muted">
            Slip a pocket-slim case into your jeans, backpack, laptop sleeve, or saree clutch. Zero liquid spills, no bulky bottles — just fresh everyday handwashing whenever you need it.
          </p>
          <div class="intro-stats">
            <div class="intro-stat"><strong>50</strong><span>Sheets / Pack</span></div>
            <div class="intro-stat"><strong>5</strong><span>Iconic Shapes</span></div>
            <div class="intro-stat"><strong>₹69+</strong><span>Pocket Price</span></div>
          </div>
          <div style="margin-top:1.5rem">
            <a href="/story" data-link class="btn btn--outline">Read Our Story</a>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 3 — EXPLORE OUR COLLECTION (Database Driven) -->
    <section class="section section--cream" id="collection">
      <div class="container">
        <div class="section-head reveal">
          <span class="eyebrow eyebrow--saffron"><span class="eyebrow__dot"></span> Pick Your Shape</span>
          <h2>Explore Our Collection</h2>
          <p>Every edition packs 50 ultra-thin paper soap sheets inside an individual protective case. Live pricing and stock straight from our store.</p>
        </div>

        <div class="product-grid product-grid--home">
          ${collection.map(renderProductCard).join('')}
        </div>

        <div style="text-align:center;margin-top:2.2rem" class="reveal">
          <a href="/shop" data-link class="btn btn--primary">View Full Catalog &amp; Filters</a>
        </div>
      </div>
    </section>

    <!-- SECTION 4 — WHY BOOND? -->
    <section class="section section--light">
      <div class="container">
        <div class="section-head reveal">
          <span class="eyebrow">Everyday Essentials, Reimagined</span>
          <h2>Why BOOND?</h2>
          <p>Built for Indian commutes, campuses, road trips, and cafés — practical, neat, and genuinely fun to carry.</p>
        </div>
        ${renderWhyFeatures()}
      </div>
    </section>

    <!-- SECTION 5 — INTERACTIVE HOW IT WORKS -->
    <section class="section section--white">
      <div class="container">
        <div class="section-head reveal">
          <span class="eyebrow eyebrow--saffron">Simple 3-Step Routine</span>
          <h2>How It Works</h2>
          <p>Click each step below to see how effortless everyday handwashing becomes with BOOND.</p>
        </div>
        ${renderHowItWorks()}
      </div>
    </section>

    <!-- SECTION 6 — LARGE PARALLAX PRODUCT SHOWCASE -->
    <section class="showcase">
      <div class="droplet-layer" aria-hidden="true">
        <span class="drop drop--1" data-parallax="-0.2" style="opacity:0.45"></span>
        <span class="drop drop--3" data-parallax="0.22" style="opacity:0.38"></span>
        <span class="drop drop--4" data-parallax="-0.15" style="opacity:0.35"></span>
      </div>
      <div class="container" style="position:relative;z-index:2">
        <div class="section-head reveal" style="margin-bottom:2rem">
          <span class="eyebrow" style="background:rgba(255,255,255,0.14);color:#FFD4A6">Different Styles • Same Freshness</span>
          <h2 style="color:#fff">${escapeHtml(s.showcase_heading || 'Har Shape. Same Freshness.')}</h2>
          <p style="color:rgba(255,255,255,0.82)">${escapeHtml(s.showcase_text || 'Carry the edition that matches your vibe — from late-night gaming to early-morning trains.')}</p>
        </div>

        <div class="showcase__floats">
          ${state.products.slice(0, 5).map((p, i) => `
            <a href="/products/${encodeURIComponent(p.slug)}" data-link class="showcase__cutout" data-parallax="${(i % 2 === 0 ? -0.09 : 0.09).toFixed(2)}">
              <img src="${escapeHtml(p.cutout_url || p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />
              <span>${escapeHtml(p.name)}</span>
            </a>
          `).join('')}
        </div>

        <div class="showcase__stage reveal">
          <div class="showcase__lineup" data-parallax="0.06">
            <img src="/assets/brand/product-lineup.webp" alt="All BOOND paper soap shapes lined up together" loading="lazy" style="width:100%;height:auto;display:block" />
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 7 — BRAND STORY -->
    <section class="section section--white">
      <div class="container story-grid">
        <div class="story-card reveal" data-parallax="-0.04">
          <img src="/assets/brand/logo-nav.png" alt="BOOND official brand logo" class="story-card__logo" loading="lazy" />
          <p class="story-quote">“${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}”</p>
          <p class="muted" style="margin:1rem 0 0;font-size:0.92rem">
            Designed with a nod to timeless Indian warmth — pairing the scalloped arch heritage mark with bold, modern pocket utility.
          </p>
        </div>
        <div class="story-copy reveal">
          <span class="eyebrow eyebrow--saffron"><span class="eyebrow__dot"></span> Our Story</span>
          <h2 style="font-size:clamp(1.9rem,3.6vw,2.65rem);margin-bottom:1rem">${escapeHtml(s.story_heading || 'Ek Chhoti Si BOOND, Ek Naya Idea.')}</h2>
          ${(Array.isArray(s.story_paragraphs) ? s.story_paragraphs : []).slice(0, 2).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
          <div style="margin-top:1.3rem;display:flex;flex-wrap:wrap;gap:0.75rem">
            <a href="/story" data-link class="btn btn--primary">Read Full Story</a>
            <a href="/contact" data-link class="btn btn--ghost">Partner / Bulk Order</a>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 8 — GENUINE CUSTOMER REVIEWS -->
    <section class="section section--cream">
      <div class="container">
        <div class="section-head reveal">
          <span class="eyebrow">Real Feedback</span>
          <h2>Customer Reviews</h2>
          <p>Only genuine customer reviews stored in our database appear here.</p>
        </div>
        ${renderReviewsSection(state.reviews)}
      </div>
    </section>

    <!-- SECTION 9 — FAQ -->
    <section class="section section--light">
      <div class="container">
        <div class="section-head reveal">
          <span class="eyebrow eyebrow--saffron">Got Questions?</span>
          <h2>Frequently Asked Questions</h2>
          <p>Everything you need to know about using, storing, and ordering BOOND.</p>
        </div>
        ${renderFaqSection(s.faq_items)}
      </div>
    </section>
  `;

  bindHowItWorks(container);

  const exploreBtn = container.querySelector('#hero-explore-btn');
  exploreBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    container.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' });
  });
}
