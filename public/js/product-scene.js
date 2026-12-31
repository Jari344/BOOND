/**
 * BOOND — Reusable Scroll-Driven Product Scene Component
 * ------------------------------------------------------
 * Builds full-bleed cinematic product environments directly from live DB records.
 *  - Curated photorealistic worlds for signature editions (Railway, Water, Gaming,
 *    Botanical, Fashion Atelier) with dedicated desktop & mobile optimized assets.
 *  - Automatic, distinct procedural environment synthesis for ANY newly added or
 *    custom product based on its name, shape, category, accent color, and imagery.
 *  - Zero hardcoded product names, prices, stock, or catalog order.
 */

import { escapeHtml, formatINR, renderStars } from './utils.js';
import { renderWishlistButton } from './components.js';

/* ==================== Color Utilities (Accent → Harmonious Environment) ==================== */
function parseHex(hex) {
  const clean = String(hex || '').trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 224, g: 122, b: 34 }; // BOOND saffron fallback
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hashSeed(input) {
  const str = String(input || 'boond');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

/* ==================== Curated & Automatic Environment Registry ==================== */
const CURATED_SCENES = {
  railway: {
    key: 'railway',
    label: 'Indian Railway · Dusk Platform',
    motif: 'railway',
    bgBase: '#080E1A',
    accent: '#E8832A',
    rim: '#FFB976',
    glow: 'rgba(232, 131, 42, 0.34)',
    glowSecondary: 'rgba(24, 58, 118, 0.42)',
    imageDesktop: '/assets/scenes/travel-railway-desktop.webp',
    imageMobile: '/assets/scenes/travel-railway-mobile.webp',
    imagePosition: 'center center',
    productTilt: -2.2,
    matches: ['travel', 'ticket', 'rail', 'train', 'metro', 'commute', 'safar', 'journey', 'express'],
  },
  water: {
    key: 'water',
    label: 'Pure Water · Sunlit Sanctuary',
    motif: 'water',
    bgBase: '#031522',
    accent: '#27AEF0',
    rim: '#8EE0FF',
    glow: 'rgba(39, 174, 240, 0.36)',
    glowSecondary: 'rgba(9, 76, 130, 0.45)',
    imageDesktop: '/assets/scenes/aqua-water-desktop.webp',
    imageMobile: '/assets/scenes/aqua-water-mobile.webp',
    imagePosition: 'center 40%',
    productTilt: 1.4,
    matches: ['aqua', 'bottle', 'water', 'ocean', 'marine', 'rain', 'splash', 'hydro', 'wave'],
  },
  gaming: {
    key: 'gaming',
    label: 'Dark Studio · Ambient Rig',
    motif: 'gaming',
    bgBase: '#050814',
    accent: '#3B8CFF',
    rim: '#90C4FF',
    glow: 'rgba(43, 120, 255, 0.34)',
    glowSecondary: 'rgba(13, 39, 98, 0.5)',
    imageDesktop: '/assets/scenes/gamer-studio-desktop.webp',
    imageMobile: '/assets/scenes/gamer-studio-mobile.webp',
    imagePosition: 'center center',
    productTilt: -1.6,
    matches: ['gamer', 'gaming', 'controller', 'gamepad', 'console', 'esport', 'arcade', 'pixel', 'play'],
  },
  botanical: {
    key: 'botanical',
    label: 'Emerald Canopy · Morning Dew',
    motif: 'botanical',
    bgBase: '#06130A',
    accent: '#59C144',
    rim: '#A9EE8F',
    glow: 'rgba(89, 193, 68, 0.30)',
    glowSecondary: 'rgba(20, 72, 34, 0.46)',
    imageDesktop: '/assets/scenes/nature-botanical-desktop.webp',
    imageMobile: '/assets/scenes/nature-botanical-mobile.webp',
    imagePosition: 'center center',
    productTilt: 2.0,
    matches: ['nature', 'leaf', 'green', 'forest', 'botanical', 'herb', 'neem', 'tulsi', 'aloe', 'garden', 'dew'],
  },
  atelier: {
    key: 'atelier',
    label: 'Midnight Atelier · Runway Light',
    motif: 'atelier',
    bgBase: '#050A16',
    accent: '#4FA4F5',
    rim: '#9ED2FF',
    glow: 'rgba(79, 164, 245, 0.30)',
    glowSecondary: 'rgba(18, 49, 99, 0.48)',
    imageDesktop: '/assets/scenes/fashion-atelier-desktop.webp',
    imageMobile: '/assets/scenes/fashion-atelier-mobile.webp',
    imagePosition: 'center top',
    productTilt: -1.2,
    matches: ['fashion', 'shirt', 'tshirt', 't-shirt', 'tee', 'jersey', 'style', 'atelier', 'apparel', 'wardrobe', 'couture'],
  },
};

const SEMANTIC_PROCEDURAL = [
  {
    key: 'citrus',
    label: 'Sunlit Orchard · Warm Mist',
    motif: 'sunburst',
    hue: 34,
    sat: 86,
    matches: ['citrus', 'lemon', 'lime', 'orange', 'mango', 'sunny', 'summer', 'zest', 'tangerine'],
  },
  {
    key: 'floral',
    label: 'Velvet Conservatory · Soft Bloom',
    motif: 'petals',
    hue: 340,
    sat: 64,
    matches: ['rose', 'floral', 'sakura', 'cherry', 'bloom', 'flower', 'lotus', 'petal', 'heart', 'valentine'],
  },
  {
    key: 'lavender',
    label: 'Twilight Mist · Calm Aura',
    motif: 'rings',
    hue: 262,
    sat: 58,
    matches: ['lavender', 'violet', 'purple', 'calm', 'sleep', 'night', 'dream', 'moon', 'dusk'],
  },
  {
    key: 'coffee',
    label: 'Warm Roastery · Amber Grain',
    motif: 'horizon',
    hue: 24,
    sat: 62,
    matches: ['coffee', 'espresso', 'mocha', 'cocoa', 'sand', 'amber', 'spice', 'chai', 'wood'],
  },
  {
    key: 'mint',
    label: 'Glacial Air · Crisp Refraction',
    motif: 'prism',
    hue: 168,
    sat: 72,
    matches: ['mint', 'ice', 'frost', 'cool', 'breeze', 'eucalyptus', 'glacier', 'menthol', 'cloud'],
  },
  {
    key: 'cosmos',
    label: 'Deep Horizon · Orbital Glow',
    motif: 'orbit',
    hue: 218,
    sat: 76,
    matches: ['space', 'star', 'cosmos', 'astro', 'galaxy', 'rocket', 'cyber', 'tech', 'classic', 'drop'],
  },
];

const PROCEDURAL_MOTIFS = ['rings', 'sunburst', 'prism', 'horizon', 'petals', 'orbit'];

function buildProceduralPalette(hue, sat = 66, seed = 0) {
  const safeSat = Math.max(36, Math.min(88, sat));
  const bgHue = (hue + 4) % 360;
  const secondaryHue = (hue + (seed % 2 === 0 ? 32 : -28) + 360) % 360;
  return {
    bgBase: `hsl(${bgHue}, ${Math.round(safeSat * 0.42)}%, 7%)`,
    accent: `hsl(${hue}, ${safeSat}%, 58%)`,
    rim: `hsl(${hue}, ${Math.min(92, safeSat + 12)}%, 78%)`,
    glow: `hsla(${hue}, ${safeSat}%, 54%, 0.34)`,
    glowSecondary: `hsla(${secondaryHue}, ${Math.round(safeSat * 0.72)}%, 36%, 0.38)`,
  };
}

/**
 * Resolves a unique visual environment for any DB product.
 * Guarantees curated environments never duplicate on custom products and newly added
 * products automatically receive distinct color-harmonized, artwork-tinted scenes.
 */
export function resolveProductEnvironment(product = {}, index = 0) {
  const haystack = [
    product.slug,
    product.name,
    product.shape_style,
    product.category_slug,
    product.category_name,
    product.tagline,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // 1. Check curated photorealistic environments
  for (const scene of Object.values(CURATED_SCENES)) {
    if (scene.matches.some((kw) => haystack.includes(kw))) {
      return {
        ...scene,
        isCurated: true,
        isProcedural: false,
      };
    }
  }

  // 2. Automatic semantic theme or accent-color synthesized world
  const seed = hashSeed(`${product.slug || product.id || index}-${product.name || ''}`);
  const semantic = SEMANTIC_PROCEDURAL.find((p) => p.matches.some((kw) => haystack.includes(kw)));
  const hasCustomAccent = Boolean(product.accent_color && /^#[0-9a-f]{3,6}$/i.test(product.accent_color.trim()));

  let hue;
  let sat;
  if (hasCustomAccent && !semantic) {
    const { r, g, b } = parseHex(product.accent_color);
    const hsl = rgbToHsl(r, g, b);
    // Shift hue slightly by seed if multiple custom products share default accent
    hue = hsl.s < 14 ? (seed % 360) : hsl.h;
    sat = hsl.s < 14 ? 54 : Math.max(46, Math.min(84, hsl.s));
  } else if (semantic) {
    hue = semantic.hue + ((seed % 14) - 7);
    sat = semantic.sat;
  } else {
    hue = (seed * 47 + index * 67) % 360;
    sat = 64;
  }

  const palette = buildProceduralPalette(hue, sat, seed);
  const motif = semantic ? semantic.motif : PROCEDURAL_MOTIFS[(seed + index) % PROCEDURAL_MOTIFS.length];
  const label = semantic
    ? semantic.label
    : `${product.category_name || product.shape_style || 'Signature'} · Studio Atmosphere`;

  return {
    key: semantic ? semantic.key : `edition-${motif}`,
    label,
    motif,
    ...palette,
    imageDesktop: '',
    imageMobile: '',
    artworkWash: product.image_url || product.cutout_url || '',
    imagePosition: 'center center',
    productTilt: (seed % 2 === 0 ? 1 : -1) * (1.1 + (seed % 12) / 10),
    isCurated: false,
    isProcedural: true,
    angle: (seed % 120) - 60,
  };
}

/* ==================== Environment-Specific Atmospheric Detail Layers ==================== */
function renderEnvironmentMotifs(env) {
  switch (env.motif) {
    case 'railway':
      return `
        <div class="ps-fx ps-fx--railway" aria-hidden="true">
          <div class="ps-fx__rail-shaft"></div>
          <div class="ps-fx__lamp-bokeh ps-fx__lamp-bokeh--1"></div>
          <div class="ps-fx__lamp-bokeh ps-fx__lamp-bokeh--2"></div>
          <svg class="ps-fx__tracks" viewBox="0 0 1200 320" preserveAspectRatio="xMidYMax slice">
            <line x1="220" y1="320" x2="582" y2="28" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.5"/>
            <line x1="980" y1="320" x2="618" y2="28" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.5"/>
          </svg>
          <div class="ps-fx__motes">
            <span></span><span></span><span></span>
          </div>
          <div class="ps-fx__ticket-ticks"></div>
        </div>
      `;

    case 'water':
      return `
        <div class="ps-fx ps-fx--water" aria-hidden="true">
          <div class="ps-fx__caustic"></div>
          <div class="ps-fx__ripple ps-fx__ripple--1"></div>
          <div class="ps-fx__ripple ps-fx__ripple--2"></div>
          <div class="ps-fx__bubbles">
            <span></span><span></span><span></span><span></span>
          </div>
        </div>
      `;

    case 'gaming':
      return `
        <div class="ps-fx ps-fx--gaming" aria-hidden="true">
          <div class="ps-fx__rim-beam ps-fx__rim-beam--l"></div>
          <div class="ps-fx__rim-beam ps-fx__rim-beam--r"></div>
          <div class="ps-fx__grid-floor"></div>
          <svg class="ps-fx__hud-ticks" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet">
            <path d="M90 120V86H124" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.26"/>
            <path d="M710 120V86H676" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.26"/>
            <path d="M90 380V414H124" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.26"/>
            <path d="M710 380V414H676" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.26"/>
            <circle cx="400" cy="250" r="185" fill="none" stroke="currentColor" stroke-width="0.9" stroke-dasharray="4 10" stroke-opacity="0.18"/>
          </svg>
        </div>
      `;

    case 'botanical':
      return `
        <div class="ps-fx ps-fx--botanical" aria-hidden="true">
          <div class="ps-fx__sunbeam"></div>
          <svg class="ps-fx__veins" viewBox="0 0 600 600" preserveAspectRatio="xMidYMid meet">
            <path d="M300 560 C295 410, 305 220, 310 40" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.14"/>
            <path d="M302 440 C240 400, 170 360, 110 310" fill="none" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.12"/>
            <path d="M303 370 C370 325, 435 280, 495 235" fill="none" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.12"/>
          </svg>
          <div class="ps-fx__motes ps-fx__motes--dew">
            <span></span><span></span><span></span>
          </div>
        </div>
      `;

    case 'atelier':
      return `
        <div class="ps-fx ps-fx--atelier" aria-hidden="true">
          <div class="ps-fx__softbox"></div>
          <div class="ps-fx__stripe ps-fx__stripe--1"></div>
          <div class="ps-fx__stripe ps-fx__stripe--2"></div>
          <div class="ps-fx__runway-line"></div>
        </div>
      `;

    case 'sunburst':
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__proc-arc ps-fx__proc-arc--1"></div>
          <div class="ps-fx__proc-arc ps-fx__proc-arc--2"></div>
          <div class="ps-fx__motes"><span></span><span></span><span></span><span></span></div>
        </div>
      `;

    case 'petals':
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__proc-orb ps-fx__proc-orb--a"></div>
          <div class="ps-fx__proc-orb ps-fx__proc-orb--b"></div>
          <div class="ps-fx__ripple ps-fx__ripple--1"></div>
        </div>
      `;

    case 'prism':
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__stripe ps-fx__stripe--1"></div>
          <div class="ps-fx__proc-diamond"></div>
          <div class="ps-fx__motes ps-fx__motes--dew"><span></span><span></span><span></span><span></span></div>
        </div>
      `;

    case 'horizon':
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__softbox"></div>
          <div class="ps-fx__runway-line"></div>
          <div class="ps-fx__proc-orb ps-fx__proc-orb--a"></div>
        </div>
      `;

    case 'orbit':
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__proc-ring ps-fx__proc-ring--1"></div>
          <div class="ps-fx__proc-ring ps-fx__proc-ring--2"></div>
          <div class="ps-fx__motes"><span></span><span></span><span></span><span></span><span></span></div>
        </div>
      `;

    default:
      return `
        <div class="ps-fx ps-fx--procedural" aria-hidden="true">
          <div class="ps-fx__ripple ps-fx__ripple--1"></div>
          <div class="ps-fx__ripple ps-fx__ripple--2"></div>
          <div class="ps-fx__proc-orb ps-fx__proc-orb--a"></div>
        </div>
      `;
  }
}

function buildStockHtml(product) {
  const stock = Number(product.stock ?? 0);
  const low = Number(product.low_stock_threshold ?? 15);
  if (stock <= 0) {
    return `<span class="ps-stock ps-stock--out"><i></i>Out of stock</span>`;
  }
  if (stock <= low) {
    return `<span class="ps-stock ps-stock--low"><i></i>Only ${stock} left</span>`;
  }
  return `<span class="ps-stock ps-stock--in"><i></i>In stock · ${stock} available</span>`;
}

/**
 * Hydrates deferred backdrop & product images for a scene on demand.
 * Prevents stacked absolute-positioned scenes from eagerly downloading on initial load.
 */
export function hydrateSceneBackdrop(sceneEl) {
  if (!sceneEl || sceneEl.dataset.mediaHydrated === '1') return;
  sceneEl.dataset.mediaHydrated = '1';

  const source = sceneEl.querySelector('source[data-srcset]');
  if (source) {
    source.srcset = source.dataset.srcset;
    source.removeAttribute('data-srcset');
  }
  const bgImg = sceneEl.querySelector('img[data-bg-src]');
  if (bgImg) {
    bgImg.src = bgImg.dataset.bgSrc;
    bgImg.removeAttribute('data-bg-src');
  }
  const prodImg = sceneEl.querySelector('img[data-product-src]');
  if (prodImg) {
    prodImg.src = prodImg.dataset.productSrc;
    prodImg.removeAttribute('data-product-src');
  }
}

/**
 * Renders a single full-bleed cinematic product scene.
 * Only scene 0 loads immediately; scene 1 is preloaded after mount; scenes 2+ hydrate on scroll.
 */
export function renderProductScene(product, { index = 0, total = 1, env = null } = {}) {
  const resolvedEnv = env || resolveProductEnvironment(product, index);
  const num = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  const isCutout = Boolean(product.cutout_url);
  const heroImg = product.cutout_url || product.image_url || '/assets/brand/product-collection.webp';
  const hasSale = Number(product.compare_at_price_inr) > Number(product.price_inr);
  const savePct = Number(product.discount_percent) > 0
    ? Math.round(Number(product.discount_percent))
    : (hasSale
        ? Math.round(((Number(product.compare_at_price_inr) - Number(product.price_inr)) / Number(product.compare_at_price_inr)) * 100)
        : 0);

  const sheets = Number(product.sheet_count || 50);
  const weight = Number(product.weight_grams || 0);
  const hasReviews = Number(product.review_count || 0) > 0;
  const specBits = [
    `${sheets} sheets`,
    weight > 0 ? `${weight} g` : '',
    product.category_name || '',
  ].filter(Boolean);

  // Only the first scene puts real src in initial HTML so browsers don't eagerly download all stacked worlds
  const eager = index === 0;
  const priorityAttr = eager ? 'fetchpriority="high"' : '';

  const bgMediaHtml = resolvedEnv.isCurated
    ? `
      <picture class="ps-scene__picture">
        <source
          media="(max-width: 768px)"
          ${eager ? `srcset="${escapeHtml(resolvedEnv.imageMobile)}"` : `data-srcset="${escapeHtml(resolvedEnv.imageMobile)}"`}
          type="image/webp"
        />
        <img
          ${eager ? `src="${escapeHtml(resolvedEnv.imageDesktop)}"` : `data-bg-src="${escapeHtml(resolvedEnv.imageDesktop)}"`}
          alt=""
          class="ps-scene__bg-img"
          style="object-position:${escapeHtml(resolvedEnv.imagePosition)}"
          decoding="async"
          ${priorityAttr}
        />
      </picture>
    `
    : `
      <div class="ps-scene__procedural-bg">
        ${resolvedEnv.artworkWash
          ? `<img ${eager ? `src="${escapeHtml(resolvedEnv.artworkWash)}"` : `data-bg-src="${escapeHtml(resolvedEnv.artworkWash)}"`} alt="" class="ps-scene__artwork-wash" decoding="async" />`
          : ''}
      </div>
    `;

  return `
    <article
      class="ps-scene ps-scene--${escapeHtml(resolvedEnv.key)} ${resolvedEnv.isProcedural ? 'ps-scene--procedural' : ''} ${eager ? 'is-live is-active is-interactive' : 'is-offscreen'}"
      data-scene-idx="${index}"
      data-scene-slug="${escapeHtml(product.slug)}"
      data-scene-name="${escapeHtml(product.name)}"
      data-scene-env="${escapeHtml(resolvedEnv.label)}"
      data-scene-accent="${escapeHtml(resolvedEnv.accent)}"
      data-media-hydrated="${eager ? '1' : '0'}"
      data-base-tilt="${resolvedEnv.productTilt}"
      data-header-surface="dark"
      aria-label="${escapeHtml(product.name)}"
      aria-hidden="${eager ? 'false' : 'true'}"
      style="
        --scene-bg:${escapeHtml(resolvedEnv.bgBase)};
        --scene-accent:${escapeHtml(resolvedEnv.accent)};
        --scene-rim:${escapeHtml(resolvedEnv.rim)};
        --scene-glow:${escapeHtml(resolvedEnv.glow)};
        --scene-glow-2:${escapeHtml(resolvedEnv.glowSecondary)};
      "
    >
      <!-- Layer 1: Full-Bleed Environment Backdrop -->
      <div class="ps-scene__bg" aria-hidden="true">
        ${bgMediaHtml}
        <div class="ps-scene__tint"></div>
      </div>

      <!-- Layer 2: Environment-Specific Atmospheric Motifs -->
      <div class="ps-scene__fx-layer" aria-hidden="true">
        ${renderEnvironmentMotifs(resolvedEnv)}
      </div>

      <!-- Layer 3: Directional Readability Scrim -->
      <div class="ps-scene__scrim" aria-hidden="true"></div>

      <!-- Layer 4: Foreground Showcase Grid -->
      <div class="container ps-scene__inner">
        <!-- Product Narrative & Commerce HUD -->
        <div class="ps-scene__copy">
          <div class="ps-scene__eyebrow-row">
            <span class="ps-scene__index tabular-nums">${num} <span class="ps-scene__index-sep">/</span> ${totalStr}</span>
            <span class="ps-scene__shape-pill">
              <i aria-hidden="true"></i>
              ${escapeHtml(product.shape_style || product.category_name || 'BOOND Edition')}
            </span>
          </div>

          <h2 class="ps-scene__title">${escapeHtml(product.name)}</h2>
          ${product.tagline ? `<p class="ps-scene__tagline">${escapeHtml(product.tagline)}</p>` : ''}
          <p class="ps-scene__desc">${escapeHtml(product.short_description || product.description || '')}</p>

          <div class="ps-scene__meta-line">
            ${specBits.map((b) => `<span>${escapeHtml(b)}</span>`).join('<span class="ps-dot" aria-hidden="true">·</span>')}
            ${hasReviews
              ? `<span class="ps-dot" aria-hidden="true">·</span><span class="ps-rating" aria-label="${product.rating_avg} out of 5 stars">${renderStars(product.rating_avg)} <small>${product.rating_avg}</small></span>`
              : ''}
          </div>

          <div class="ps-scene__price-row">
            <div class="ps-scene__price-group">
              <span class="ps-scene__price tabular-nums">${formatINR(product.price_inr)}</span>
              ${hasSale ? `<span class="ps-scene__mrp tabular-nums">${formatINR(product.compare_at_price_inr)}</span>` : ''}
              ${savePct >= 1 ? `<span class="ps-scene__save tabular-nums">−${savePct}%</span>` : ''}
            </div>
            ${buildStockHtml(product)}
          </div>

          <div class="ps-scene__actions">
            <button
              type="button"
              class="btn btn--light btn--lg ps-scene__cta"
              data-add-to-cart="${Number(product.id)}"
              ${Number(product.stock) <= 0 ? 'disabled' : ''}
            >
              ${Number(product.stock) <= 0 ? 'Sold Out' : 'Add to Bag'}
            </button>
            <a
              href="/products/${encodeURIComponent(product.slug)}"
              data-link
              class="btn btn--glass-dark btn--lg ps-scene__details"
            >
              View Details
              <span aria-hidden="true" class="ps-arrow">→</span>
            </a>
            ${renderWishlistButton(product.id, { inline: true, dark: true })}
          </div>
        </div>

        <!-- Dominant Physical Product Stage -->
        <div class="ps-scene__visual">
          <div class="ps-scene__halo" aria-hidden="true"></div>
          <div class="ps-scene__ring" aria-hidden="true"></div>
          <div class="ps-scene__pedestal-shadow" aria-hidden="true"></div>
          <a
            href="/products/${encodeURIComponent(product.slug)}"
            data-link
            class="ps-scene__product-link"
            aria-label="Inspect ${escapeHtml(product.name)}"
          >
            <div class="ps-scene__product-wrap ${isCutout ? 'ps-scene__product-wrap--cutout' : 'ps-scene__product-wrap--framed'}">
              <img
                ${eager ? `src="${escapeHtml(heroImg)}"` : `data-product-src="${escapeHtml(heroImg)}"`}
                alt="${escapeHtml(product.name)} — ${escapeHtml(product.shape_style || 'BOOND pocket paper soap')}"
                class="ps-scene__product-img"
                decoding="async"
                ${priorityAttr}
              />
            </div>
          </a>
        </div>
      </div>

      <!-- Subtle Environment Watermark Caption -->
      <div class="ps-scene__env-label" aria-hidden="true">
        <span>${escapeHtml(resolvedEnv.label)}</span>
      </div>
    </article>
  `;
}
