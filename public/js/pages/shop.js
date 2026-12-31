/**
 * BOOND — Immersive Scroll-Driven Shop Exhibition
 * ------------------------------------------------
 * Transforms /shop into a cinematic vertical product exhibition:
 *  - Sticky full-bleed stage with Apple-style scroll-driven cross-transitions
 *  - Unique dynamic environment per product (curated + automatic procedural worlds)
 *  - Live DB catalog via /api/products (category, search, sort preserved)
 *  - Compositor-only transform/opacity choreography (zero scroll re-renders)
 *  - Full Android tablet, mobile, desktop, keyboard & reduced-motion support
 */

import { state } from '../store.js';
import { api } from '../api.js';
import { escapeHtml, formatINR, prefersReducedMotion } from '../utils.js';
import { resolveProductEnvironment, renderProductScene } from '../product-scene.js';
import {
  initPillTabs,
  updatePillTabs,
  renderOriginDropdownButton,
  bindOriginDropdownButton,
  openOriginMenu,
  closeAllOriginMenus,
  triggerHandoffEnter,
} from '../interactions.js';
import { refreshReveals } from '../parallax.js';

const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured', triggerLabel: 'Sort: Featured' },
  { value: 'price_asc', label: 'Price: Low to High', triggerLabel: 'Sort: Low → High' },
  { value: 'price_desc', label: 'Price: High to Low', triggerLabel: 'Sort: High → Low' },
  { value: 'name', label: 'Name: A–Z', triggerLabel: 'Sort: A–Z' },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;

/**
 * Adds a gentle dwell plateau around every integer scene index so natural scrolling
 * rests confidently on each product before transitioning smoothly to the next.
 */
function mapWithDwell(rawPos, maxIdx) {
  if (maxIdx <= 0) return 0;
  const clamped = clamp(rawPos, 0, maxIdx);
  const base = Math.floor(clamped);
  if (base >= maxIdx) return maxIdx;
  const frac = clamped - base;
  const dwell = 0.16;
  if (frac <= dwell) return base;
  if (frac >= 1 - dwell) return base + 1;
  const inner = (frac - dwell) / (1 - dwell * 2);
  return base + easeInOutSine(inner);
}

/**
 * Zero-dependency, compositor-only scroll choreographer for the Shop Exhibition.
 * Reads scroll position on rAF and mutates transform/opacity directly on cached nodes.
 */
function createShopScrollEngine({ exhibitionEl, hudEl, trackEl, stageEl, stopsEl, railEl, footerHudEl, countEl, progressFillEl, scrollCueEl, scenes, envs }) {
  let rafId = null;
  let destroyed = false;
  let activeIdx = -1;
  let segPx = 800;
  let maxIdx = Math.max(0, scenes.length - 1);
  let trackTopAbs = 0;

  const reducedMq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const isReduced = () => Boolean(reducedMq?.matches);

  // Cache DOM refs once so scroll loop never triggers querySelector or layout reads
  const sceneRefs = scenes.map((el) => ({
    el,
    bg: el.querySelector('.ps-scene__bg'),
    fx: el.querySelector('.ps-scene__fx-layer'),
    copy: el.querySelector('.ps-scene__copy'),
    visual: el.querySelector('.ps-scene__visual'),
    baseTilt: Number(el.dataset.baseTilt || 0),
    accent: el.dataset.sceneAccent || '#E07A22',
    isOffscreen: true,
    isInteractive: false,
  }));

  const railItems = railEl ? [...railEl.querySelectorAll('.shop-rail__item')] : [];

  function setActiveIndex(nextIdx) {
    if (nextIdx === activeIdx) return;
    activeIdx = nextIdx;
    const accent = sceneRefs[activeIdx]?.accent || '#E07A22';
    exhibitionEl.style.setProperty('--active-accent', accent);

    if (countEl) {
      countEl.textContent = `${String(activeIdx + 1).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')}`;
    }
    for (let i = 0; i < railItems.length; i++) {
      const isAct = i === activeIdx;
      railItems[i].classList.toggle('is-active', isAct);
      railItems[i].setAttribute('aria-current', isAct ? 'true' : 'false');
    }
  }

  function applyStaticReducedState() {
    trackEl.style.height = 'auto';
    if (stopsEl) stopsEl.innerHTML = '';
    for (const ref of sceneRefs) {
      ref.el.classList.add('is-live', 'is-interactive');
      ref.el.classList.remove('is-offscreen');
      ref.el.style.opacity = '';
      ref.el.style.visibility = '';
      ref.el.style.zIndex = '';
      ref.el.setAttribute('aria-hidden', 'false');
      if ('inert' in ref.el) ref.el.inert = false;
      if (ref.bg) ref.bg.style.transform = '';
      if (ref.fx) { ref.fx.style.transform = ''; ref.fx.style.opacity = ''; }
      if (ref.copy) { ref.copy.style.transform = ''; ref.copy.style.opacity = ''; }
      if (ref.visual) { ref.visual.style.transform = ''; ref.visual.style.opacity = ''; }
    }
    railEl?.classList.add('is-hidden');
    footerHudEl?.classList.add('is-hidden');
  }

  function measure() {
    if (destroyed || !exhibitionEl.isConnected) return;
    if (isReduced()) {
      applyStaticReducedState();
      return;
    }

    const vh = Math.max(480, window.innerHeight || 800);
    const isNarrow = window.innerWidth <= 768;
    segPx = Math.round(vh * (isNarrow ? 1.04 : 1.14));
    maxIdx = Math.max(0, scenes.length - 1);

    const totalHeight = vh + maxIdx * segPx;
    trackEl.style.height = `${totalHeight}px`;

    const rect = trackEl.getBoundingClientRect();
    trackTopAbs = rect.top + (window.scrollY || window.pageYOffset || 0);

    // Position semantic scroll stops (used by rail jump, Index jump & anchor links)
    if (stopsEl) {
      stopsEl.innerHTML = scenes
        .map((s, i) => `<div class="shop-stop" id="scene-${escapeHtml(s.dataset.sceneSlug || i)}" style="top:${i * segPx}px"></div>`)
        .join('');
    }

    const single = scenes.length <= 1;
    railEl?.classList.toggle('is-hidden', single);
    footerHudEl?.classList.toggle('is-hidden', single);
    updateFrame();
  }

  function updateFrame() {
    rafId = null;
    if (destroyed || !exhibitionEl.isConnected) return;
    if (isReduced()) {
      applyStaticReducedState();
      return;
    }

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const vh = Math.max(480, window.innerHeight || 800);
    const isCompact = window.innerWidth <= 768;
    const localScroll = scrollY - trackTopAbs;
    const maxScroll = Math.max(0, maxIdx * segPx);

    // Hide floating HUD, rail & progress pill once scrolled past sticky track into finale/footer
    const pastTrack = localScroll > maxScroll + vh * 0.22;
    hudEl?.classList.toggle('is-hidden', pastTrack);
    if (scenes.length > 1) {
      railEl?.classList.toggle('is-hidden', pastTrack);
      footerHudEl?.classList.toggle('is-hidden', pastTrack);
    }

    const rawPos = maxIdx > 0 ? clamp(localScroll / segPx, 0, maxIdx) : 0;
    const virtualIdx = mapWithDwell(rawPos, maxIdx);
    const overallProgress = maxIdx > 0 ? rawPos / maxIdx : 1;

    if (progressFillEl) {
      progressFillEl.style.transform = `scaleX(${overallProgress.toFixed(4)})`;
    }
    if (scrollCueEl) {
      scrollCueEl.classList.toggle('is-gone', rawPos > 0.14 || scenes.length <= 1);
    }

    const roundedActive = Math.round(virtualIdx);
    setActiveIndex(roundedActive);

    const productTravelIn = isCompact ? 22 : 30;
    const productTravelOut = isCompact ? 18 : 24;
    const bgShift = isCompact ? 3.2 : 4.5;
    const fxShift = isCompact ? 9 : 13;

    for (let i = 0; i < sceneRefs.length; i++) {
      const ref = sceneRefs[i];
      const d = i - virtualIdx;
      const absD = Math.abs(d);

      // Cull distant scenes completely (zero animation & compositing overhead)
      if (absD > 1.08) {
        if (!ref.isOffscreen) {
          ref.isOffscreen = true;
          ref.el.classList.remove('is-live', 'is-interactive');
          ref.el.classList.add('is-offscreen');
          ref.el.style.opacity = '0';
          ref.el.style.visibility = 'hidden';
          ref.el.setAttribute('aria-hidden', 'true');
          if ('inert' in ref.el) ref.el.inert = true;
          ref.isInteractive = false;
        }
        continue;
      }

      if (ref.isOffscreen) {
        ref.isOffscreen = false;
        ref.el.classList.remove('is-offscreen');
        ref.el.classList.add('is-live');
        ref.el.style.visibility = 'visible';
      }

      let sceneOpacity = 1;
      let bgScale = 1.03;
      let bgY = 0;
      let fxOpacity = 1;
      let fxY = 0;
      let pY = 0;
      let pScale = 1;
      let pRot = 0;
      let pOpacity = 1;
      let cY = 0;
      let cOpacity = 1;
      let zIdx = 2;

      if (d > 0) {
        // Incoming scene rising smoothly from bottom while previous cross-fades out
        const u = clamp(1 - d, 0, 1);
        const uEase = easeOutCubic(u);
        sceneOpacity = smoothstep(0.0, 0.78, u);
        bgScale = 1.11 - 0.08 * uEase;
        bgY = (1 - u) * bgShift;
        fxOpacity = smoothstep(0.08, 0.88, u);
        fxY = (1 - u) * fxShift;
        pY = (1 - uEase) * productTravelIn;
        pScale = 0.82 + 0.18 * uEase;
        pRot = (1 - uEase) * ref.baseTilt * 2.2;
        pOpacity = smoothstep(0.05, 0.62, u);
        // Editorial text arrives cleanly slightly behind the lead product
        const tText = smoothstep(0.24, 0.90, u);
        cY = (1 - tText) * (isCompact ? 22 : 34);
        cOpacity = tText;
        zIdx = 3; // Incoming environment softly veils over outgoing scene
      } else if (d < 0) {
        // Outgoing scene receding gently upward as next scene arrives
        const u = clamp(1 + d, 0, 1); // 1 (center) -> 0 (exited)
        const out = 1 - u;
        const outEase = easeInOutSine(out);
        sceneOpacity = smoothstep(0.04, 0.86, u);
        bgScale = 1.03 - outEase * 0.04;
        bgY = -out * (bgShift * 0.85);
        fxOpacity = smoothstep(0.18, 0.92, u);
        fxY = -out * (fxShift * 0.8);
        pY = -outEase * productTravelOut;
        pScale = 1 - outEase * 0.14;
        pRot = -outEase * ref.baseTilt * 1.6;
        pOpacity = smoothstep(0.22, 0.90, u);
        // Outgoing copy clears early so two titles never fight for attention
        const tText = smoothstep(0.42, 0.90, u);
        cY = -(1 - tText) * (isCompact ? 16 : 26);
        cOpacity = tText;
        zIdx = 2;
      } else {
        zIdx = 3;
      }

      const isAct = i === roundedActive;
      if (isAct !== ref.isInteractive) {
        ref.isInteractive = isAct;
        ref.el.classList.toggle('is-interactive', isAct);
        ref.el.setAttribute('aria-hidden', isAct ? 'false' : 'true');
        if ('inert' in ref.el) ref.el.inert = !isAct;
      }

      ref.el.style.zIndex = String(zIdx);
      ref.el.style.opacity = sceneOpacity.toFixed(3);
      if (ref.bg) {
        ref.bg.style.transform = `translate3d(0, ${bgY.toFixed(2)}%, 0) scale(${bgScale.toFixed(3)})`;
      }
      if (ref.fx) {
        ref.fx.style.opacity = fxOpacity.toFixed(3);
        ref.fx.style.transform = `translate3d(0, ${fxY.toFixed(2)}%, 0)`;
      }
      if (ref.visual) {
        ref.visual.style.opacity = pOpacity.toFixed(3);
        ref.visual.style.transform = `translate3d(0, ${pY.toFixed(2)}vh, 0) scale(${pScale.toFixed(3)}) rotate(${pRot.toFixed(2)}deg)`;
      }
      if (ref.copy) {
        ref.copy.style.opacity = cOpacity.toFixed(3);
        ref.copy.style.transform = `translate3d(0, ${cY.toFixed(1)}px, 0)`;
      }
    }
  }

  function schedule() {
    if (destroyed || rafId !== null) return;
    rafId = window.requestAnimationFrame(updateFrame);
  }

  function scrollToScene(idx) {
    const targetIdx = clamp(idx, 0, Math.max(0, scenes.length - 1));
    if (isReduced()) {
      scenes[targetIdx]?.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const targetY = trackTopAbs + targetIdx * segPx;
    window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
  }

  function onRailKeydown(e) {
    if (!scenes.length) return;
    const base = activeIdx >= 0 ? activeIdx : 0;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      scrollToScene(base + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      scrollToScene(base - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      scrollToScene(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      scrollToScene(scenes.length - 1);
    }
  }

  function onReducedChange() {
    measure();
  }

  railItems.forEach((btn) => {
    btn.addEventListener('click', () => scrollToScene(Number(btn.dataset.jumpIdx || 0)));
  });
  railEl?.addEventListener('keydown', onRailKeydown);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('orientationchange', measure, { passive: true });
  reducedMq?.addEventListener?.('change', onReducedChange);

  measure();

  return {
    scrollToScene,
    refresh: measure,
    getActiveIndex: () => Math.max(0, activeIdx),
    destroy() {
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      railEl?.removeEventListener('keydown', onRailKeydown);
      reducedMq?.removeEventListener?.('change', onReducedChange);
    },
  };
}

export function renderShopPage(container, query = {}) {
  const initialCategory = query.category || '';
  const initialSearch = query.search || '';
  const initialSort = SORT_OPTIONS.some((o) => o.value === query.sort) ? query.sort : 'featured';
  const initialProductSlug = query.product || '';

  let currentCat = initialCategory;
  let currentSearch = initialSearch;
  let currentSort = initialSort;
  let currentProducts = [];
  let reqSeq = 0;
  let searchTimer = null;
  let engine = null;
  let disposed = false;

  container.innerHTML = `
    <div class="shop-exhibition" id="shop-exhibition" data-header-surface="dark">
      <!-- Floating Liquid Glass Filter, Search, Sort & Index Bar -->
      <div class="shop-hud" id="shop-hud">
        <div class="shop-hud__bar" role="region" aria-label="Shop filters and sorting">
          <div class="shop-hud__cats" id="shop-cats" role="tablist" aria-label="Filter by category">
            <button type="button" role="tab" aria-selected="${!initialCategory ? 'true' : 'false'}" class="shop-hud__chip ${!initialCategory ? 'is-active' : ''}" data-cat="">All (${state.products.length})</button>
            ${(state.categories || []).map((c) => `
              <button type="button" role="tab" aria-selected="${initialCategory === c.slug ? 'true' : 'false'}" class="shop-hud__chip ${initialCategory === c.slug ? 'is-active' : ''}" data-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>
            `).join('')}
          </div>

          <div class="shop-hud__controls">
            <div class="shop-hud__search ${initialSearch ? 'has-value' : ''}" id="shop-search-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>
              <input type="search" id="shop-search" placeholder="Search..." enterkeyhint="search" value="${escapeHtml(initialSearch)}" aria-label="Search BOOND editions" />
              <button type="button" class="shop-hud__search-clear" id="shop-search-clear" aria-label="Clear search">×</button>
            </div>
            ${renderOriginDropdownButton({ id: 'shop-sort-btn', label: 'Sort: Featured', ariaLabel: 'Sort products' })}
            <button type="button" class="shop-hud__index-btn" id="shop-index-btn" aria-haspopup="menu" aria-expanded="false" aria-label="Jump to an edition">
              <span>Index</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Vertical Scroll-Driven Showcase Track & Sticky Stage -->
      <div class="shop-track" id="shop-track">
        <div class="shop-stops" id="shop-stops" aria-hidden="true"></div>
        <div class="shop-stage" id="shop-stage"></div>
      </div>

      <!-- Right-Edge Chapter Navigation Rail -->
      <nav class="shop-rail is-hidden" id="shop-rail" aria-label="Jump to edition"></nav>

      <!-- Bottom Scroll Cue & Exhibition Progress Pill -->
      <div class="shop-footer-hud is-hidden" id="shop-footer-hud" aria-hidden="true">
        <div class="shop-scroll-cue" id="shop-scroll-cue">
          <span class="shop-scroll-cue__mouse"></span>
          <span>Scroll to discover</span>
        </div>
        <div class="shop-progress-pill">
          <span id="shop-progress-count">01 / 01</span>
          <div class="shop-progress-track">
            <div class="shop-progress-fill" id="shop-progress-fill"></div>
          </div>
        </div>
      </div>

      <!-- Closing Bridge into Global Footer -->
      <section class="shop-finale" id="shop-finale" data-header-surface="dark">
        <div class="container">
          <span class="kicker kicker--light" style="justify-content:center">The Exhibition</span>
          <h2>Carry Clean Differently.</h2>
          <p id="shop-finale-sub">Every BOOND edition is crafted for real Indian pockets — free shipping above ₹${Number(state.settings?.free_shipping_above_inr ?? 299)}.</p>
          <div class="shop-finale__actions">
            <button type="button" class="btn btn--light" id="shop-back-top">Back to First Edition</button>
            <a href="/collections" data-link class="btn btn--glass-dark">Lookbook</a>
            <a href="/cart" data-link class="btn btn--glass-dark">View Bag</a>
          </div>
        </div>
      </section>
    </div>
  `;

  const exhibitionEl = container.querySelector('#shop-exhibition');
  const hudEl = container.querySelector('#shop-hud');
  const trackEl = container.querySelector('#shop-track');
  const stageEl = container.querySelector('#shop-stage');
  const stopsEl = container.querySelector('#shop-stops');
  const railEl = container.querySelector('#shop-rail');
  const footerHudEl = container.querySelector('#shop-footer-hud');
  const countEl = container.querySelector('#shop-progress-count');
  const progressFillEl = container.querySelector('#shop-progress-fill');
  const scrollCueEl = container.querySelector('#shop-scroll-cue');
  const catsEl = container.querySelector('#shop-cats');
  const searchWrap = container.querySelector('#shop-search-wrap');
  const searchInput = container.querySelector('#shop-search');
  const sortBtn = container.querySelector('#shop-sort-btn');
  const indexBtn = container.querySelector('#shop-index-btn');
  const finaleSub = container.querySelector('#shop-finale-sub');

  initPillTabs(catsEl, { itemSelector: '.shop-hud__chip', activeClass: 'is-active', keyboardNav: true });

  const sortControl = bindOriginDropdownButton(sortBtn, {
    options: SORT_OPTIONS,
    getValue: () => currentSort,
    align: 'end',
    ariaLabel: 'Sort products',
    onChange: (val) => {
      currentSort = val;
      syncUrlQuery();
      loadProducts();
    },
  });

  function syncUrlQuery() {
    const params = new URLSearchParams();
    if (currentCat) params.set('category', currentCat);
    if (currentSearch) params.set('search', currentSearch);
    if (currentSort && currentSort !== 'featured') params.set('sort', currentSort);
    const qs = params.toString();
    const nextUrl = qs ? `/shop?${qs}` : '/shop';
    if (window.location.pathname === '/shop' && (window.location.pathname + window.location.search) !== nextUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }

  function syncCatSelection(slug) {
    container.querySelectorAll('#shop-cats .shop-hud__chip').forEach((b) => {
      const active = (b.dataset.cat || '') === slug;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    updatePillTabs(catsEl);
  }

  function teardownEngine() {
    if (engine) {
      engine.destroy();
      engine = null;
    }
  }

  function renderEmptyState({ title, body, showReset = true }) {
    teardownEngine();
    currentProducts = [];
    trackEl.style.height = 'auto';
    stopsEl.innerHTML = '';
    railEl.innerHTML = '';
    railEl.classList.add('is-hidden');
    footerHudEl.classList.add('is-hidden');
    hudEl?.classList.remove('is-hidden');
    stageEl.innerHTML = `
      <div class="shop-empty-stage" data-header-surface="dark">
        <div class="shop-empty-card">
          <span class="eyebrow eyebrow--dark" style="margin-bottom:0.85rem"><span class="eyebrow__dot"></span> No Matches</span>
          <h2>${escapeHtml(title)}</h2>
          <p>${escapeHtml(body)}</p>
          ${showReset ? '<button type="button" class="btn btn--light" id="shop-reset-btn">Show All Editions</button>' : ''}
        </div>
      </div>
    `;
    stageEl.querySelector('#shop-reset-btn')?.addEventListener('click', () => {
      currentCat = '';
      currentSearch = '';
      currentSort = 'featured';
      if (searchInput) searchInput.value = '';
      searchWrap?.classList.remove('has-value');
      sortControl?.syncLabel?.();
      syncCatSelection('');
      syncUrlQuery();
      loadProducts();
    });
    trackEl.classList.remove('is-switching');
  }

  function paintProducts(products, { scrollToSlug = '', resetScroll = false } = {}) {
    if (disposed || !exhibitionEl.isConnected) return;
    teardownEngine();
    currentProducts = Array.isArray(products) ? products.filter((p) => p && p.is_active !== false && !p.is_archived) : [];

    if (!currentProducts.length) {
      renderEmptyState({
        title: 'No editions matched your search',
        body: 'Try clearing your filters or searching another shape to explore the full BOOND exhibition.',
      });
      return;
    }

    const envs = currentProducts.map((p, i) => resolveProductEnvironment(p, i));

    // Render all dynamic product scenes once; scroll engine animates GPU transform/opacity only
    stageEl.innerHTML = currentProducts
      .map((product, i) => renderProductScene(product, { index: i, total: currentProducts.length, env: envs[i] }))
      .join('');

    // Build right-edge chapter rail
    railEl.innerHTML = currentProducts
      .map((product, i) => `
        <button
          type="button"
          class="shop-rail__item ${i === 0 ? 'is-active' : ''}"
          data-jump-idx="${i}"
          aria-label="Jump to ${escapeHtml(product.name)}"
          aria-current="${i === 0 ? 'true' : 'false'}"
          style="--dot-accent:${escapeHtml(envs[i].accent)}"
        >
          <span class="shop-rail__label">${String(i + 1).padStart(2, '0')} · ${escapeHtml(product.name)}</span>
          <span class="shop-rail__dot" aria-hidden="true"></span>
        </button>
      `)
      .join('');

    if (finaleSub) {
      const freeAbove = Number(state.settings?.free_shipping_above_inr ?? 299);
      finaleSub.textContent = `${currentProducts.length} edition${currentProducts.length === 1 ? '' : 's'} shown — stocked live from our database. Free shipping above ₹${freeAbove}.`;
    }

    if (resetScroll) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'instant' });
    }

    const sceneEls = [...stageEl.querySelectorAll('.ps-scene')];
    engine = createShopScrollEngine({
      exhibitionEl,
      hudEl,
      trackEl,
      stageEl,
      stopsEl,
      railEl,
      footerHudEl,
      countEl,
      progressFillEl,
      scrollCueEl,
      scenes: sceneEls,
      envs,
    });

    trackEl.classList.remove('is-switching');
    triggerHandoffEnter(stageEl);

    if (scrollToSlug) {
      const matchIdx = currentProducts.findIndex((p) => p.slug === scrollToSlug);
      if (matchIdx >= 0) {
        window.requestAnimationFrame(() => engine?.scrollToScene(matchIdx));
      }
    }

    refreshReveals();
  }

  async function loadProducts({ initial = false } = {}) {
    const seq = ++reqSeq;

    // Instant 0ms render on default load when live DB catalog is already hydrated
    if (initial && state.loaded && !currentCat && !currentSearch && currentSort === 'featured' && state.products.length) {
      paintProducts(state.products, { scrollToSlug: initialProductSlug, resetScroll: false });
      return;
    }

    if (!initial) trackEl.classList.add('is-switching');

    const params = new URLSearchParams();
    if (currentCat) params.set('category', currentCat);
    if (currentSearch) params.set('search', currentSearch);
    if (currentSort) params.set('sort', currentSort);

    try {
      const res = await api.get(`/api/products?${params.toString()}`);
      if (disposed || seq !== reqSeq) return;
      paintProducts(res.products || [], {
        scrollToSlug: initial ? initialProductSlug : '',
        resetScroll: !initial,
      });
    } catch (err) {
      if (disposed || seq !== reqSeq) return;
      renderEmptyState({
        title: 'Unable to load editions',
        body: err?.message || 'Please check your connection and try again.',
        showReset: true,
      });
    }
  }

  // Category chip clicks
  container.querySelectorAll('#shop-cats .shop-hud__chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.cat || '';
      if (next === currentCat) return;
      currentCat = next;
      syncCatSelection(currentCat);
      syncUrlQuery();
      loadProducts();
    });
  });

  // Live debounced search
  searchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    searchWrap?.classList.toggle('has-value', val.length > 0);
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      currentSearch = val.trim();
      syncUrlQuery();
      loadProducts();
    }, 210);
  });

  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault();
      searchInput.value = '';
      searchWrap?.classList.remove('has-value');
      currentSearch = '';
      syncUrlQuery();
      loadProducts();
    }
  });

  container.querySelector('#shop-search-clear')?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    searchWrap?.classList.remove('has-value');
    currentSearch = '';
    syncUrlQuery();
    searchInput.focus();
    loadProducts();
  });

  // Quick-jump Index dropdown (reuses Origin-Aware Menu primitive!)
  indexBtn?.addEventListener('click', () => {
    if (!currentProducts.length) return;
    const activeIdx = engine?.getActiveIndex?.() ?? 0;
    openOriginMenu({
      trigger: indexBtn,
      align: 'end',
      ariaLabel: 'Jump to BOOND edition',
      headerHtml: `<strong>Edition Index</strong><span>${currentProducts.length} live edition${currentProducts.length === 1 ? '' : 's'}</span>`,
      items: currentProducts.map((p, i) => ({
        label: `${String(i + 1).padStart(2, '0')} · ${p.name} — ${formatINR(p.price_inr)}`,
        selected: i === activeIdx,
        badge: p.stock <= 0 ? 'Sold Out' : (p.stock <= p.low_stock_threshold ? `${p.stock} left` : ''),
        onSelect: () => engine?.scrollToScene(i),
      })),
    });
  });

  // Finale back-to-top button
  container.querySelector('#shop-back-top')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  // Sync URL on load for default state cleanly
  loadProducts({ initial: true });

  // Return route cleanup hook for app.js
  return () => {
    disposed = true;
    window.clearTimeout(searchTimer);
    closeAllOriginMenus({ restoreFocus: false });
    teardownEngine();
  };
}
