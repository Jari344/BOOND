/**
 * BOOND — Immersive Scroll-Driven Shop Exhibition (Performance-Optimized)
 * ------------------------------------------------------------------------
 *  - True 3D scroll-driven product roll/rotate (translate3d + rotate3d + scale)
 *  - Single rAF scroll loop with cached viewport metrics & dirty-checked DOM writes
 *  - Zero forced layout reads during scroll, zero inherited CSS variable cascades
 *  - IntersectionObserver + on-demand backdrop preloading (current + next only)
 *  - Automatic low-power / weak-device graceful FX scaling (.is-lite-fx)
 *  - Live DB catalog via /api/products (category, search, sort, cart, details intact)
 */

import { state } from '../store.js';
import { api } from '../api.js';
import { escapeHtml, formatINR, prefersReducedMotion } from '../utils.js';
import { resolveProductEnvironment, renderProductScene, hydrateSceneBackdrop } from '../product-scene.js';
import {
  initPillTabs,
  updatePillTabs,
  renderOriginDropdownButton,
  bindOriginDropdownButton,
  openOriginMenu,
  closeAllOriginMenus,
} from '../interactions.js';
import { refreshReveals } from '../parallax.js';

const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured', triggerLabel: 'Sort: Featured' },
  { value: 'price_asc', label: 'Price: Low to High', triggerLabel: 'Sort: Low → High' },
  { value: 'price_desc', label: 'Price: High to Low', triggerLabel: 'Sort: High → Low' },
  { value: 'name', label: 'Name: A–Z', triggerLabel: 'Sort: A–Z' },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / Math.max(0.0001, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;

/**
 * Gentle dwell plateau around each integer index so natural scrolling lands squarely
 * on every product before smoothly rolling and crossfading into the next world.
 */
function mapWithDwell(rawPos, maxIdx) {
  if (maxIdx <= 0) return 0;
  const clamped = clamp(rawPos, 0, maxIdx);
  const base = Math.floor(clamped);
  if (base >= maxIdx) return maxIdx;
  const frac = clamped - base;
  const dwell = 0.14;
  if (frac <= dwell) return base;
  if (frac >= 1 - dwell) return base + 1;
  return base + easeInOutSine((frac - dwell) / (1 - dwell * 2));
}

function detectWeakDevice() {
  if (typeof navigator === 'undefined') return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn?.saveData) return true;
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4) {
    return true;
  }
  if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory > 0 && navigator.deviceMemory <= 4) {
    return true;
  }
  return false;
}

function scheduleIdle(fn, fallbackMs = 140) {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: 600 });
    return () => window.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, fallbackMs);
  return () => window.clearTimeout(id);
}

/**
 * Zero-dependency, compositor-only scroll engine with dirty-checked writes,
 * cached metrics, IntersectionObserver preloading, and true 3D roll transitions.
 */
function createShopScrollEngine({ exhibitionEl, hudEl, trackEl, stopsEl, railEl, footerHudEl, countEl, progressFillEl, scrollCueEl, scenes }) {
  let rafId = null;
  let stopObserver = null;
  let cancelPreload = null;
  let destroyed = false;
  let activeIdx = -1;
  let lastProgress = -1;
  let lastPastTrack = null;
  let lastCueGone = null;

  // Cached layout metrics (never read inside the scroll frame)
  let vh = 800;
  let isCompact = false;
  let segPx = 860;
  let maxScroll = 0;
  let trackTopAbs = 0;
  const maxIdx = Math.max(0, scenes.length - 1);

  const reducedMq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const isReduced = () => Boolean(reducedMq?.matches);

  const sceneRefs = scenes.map((el, idx) => ({
    idx,
    el,
    bg: el.querySelector('.ps-scene__bg'),
    fx: el.querySelector('.ps-scene__fx-layer'),
    copy: el.querySelector('.ps-scene__copy'),
    visual: el.querySelector('.ps-scene__visual'),
    accent: el.dataset.sceneAccent || '#E07A22',
    rollDir: idx % 2 === 0 ? 1 : -1,
    isOffscreen: idx !== 0,
    isActive: idx === 0,
    isInteractive: idx === 0,
    isTransitioning: false,
    // Last committed style values for zero-redundant-write dirty checking
    lastO: '',
    lastZ: '',
    lastBgT: '',
    lastFxO: '',
    lastFxT: '',
    lastVisO: '',
    lastVisT: '',
    lastCopyO: '',
    lastCopyT: '',
  }));

  const railItems = railEl ? [...railEl.querySelectorAll('.shop-rail__item')] : [];

  // Create semantic scroll-stop elements ONCE (updated via style.top only on resize)
  const stopNodes = [];
  if (stopsEl) {
    stopsEl.innerHTML = scenes
      .map((s, i) => `<div class="shop-stop" id="scene-${escapeHtml(s.dataset.sceneSlug || i)}" data-stop-idx="${i}"></div>`)
      .join('');
    stopNodes.push(...stopsEl.querySelectorAll('.shop-stop'));
  }

  function hydrateWindow(centerIdx) {
    if (destroyed) return;
    const prev = sceneRefs[centerIdx - 1];
    const curr = sceneRefs[centerIdx];
    const next = sceneRefs[centerIdx + 1];
    if (curr) hydrateSceneBackdrop(curr.el);
    if (next) hydrateSceneBackdrop(next.el);
    if (prev) hydrateSceneBackdrop(prev.el);
  }

  function setActiveIndex(nextIdx) {
    if (nextIdx === activeIdx) return;
    const prevIdx = activeIdx;
    activeIdx = nextIdx;

    // Update only the two tiny leaf chrome nodes (zero ancestor CSS var cascade!)
    const accent = sceneRefs[activeIdx]?.accent || '#E07A22';
    if (progressFillEl) progressFillEl.style.backgroundColor = accent;
    if (scrollCueEl) scrollCueEl.style.setProperty('--cue-accent', accent);
    if (countEl) {
      countEl.textContent = `${String(activeIdx + 1).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')}`;
    }

    if (prevIdx >= 0 && railItems[prevIdx]) {
      railItems[prevIdx].classList.remove('is-active');
      railItems[prevIdx].setAttribute('aria-current', 'false');
    }
    if (railItems[activeIdx]) {
      railItems[activeIdx].classList.add('is-active');
      railItems[activeIdx].setAttribute('aria-current', 'true');
    }

    // Preload ONLY current + immediate next/previous backgrounds
    hydrateWindow(activeIdx);
  }

  function setupStopObserver() {
    stopObserver?.disconnect();
    stopObserver = null;
    if (isReduced() || !('IntersectionObserver' in window) || !stopNodes.length) return;

    stopObserver = new IntersectionObserver(
      (entries) => {
        if (destroyed) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.dataset.stopIdx || 0);
            hydrateWindow(idx);
          }
        }
      },
      { rootMargin: '40% 0px 40% 0px', threshold: 0 }
    );
    for (const node of stopNodes) stopObserver.observe(node);
  }

  function applyStaticReducedState() {
    stopObserver?.disconnect();
    trackEl.style.height = 'auto';
    for (const ref of sceneRefs) {
      hydrateSceneBackdrop(ref.el);
      ref.el.classList.add('is-live', 'is-active', 'is-interactive');
      ref.el.classList.remove('is-offscreen');
      ref.el.style.opacity = '';
      ref.el.style.visibility = '';
      ref.el.style.zIndex = '';
      ref.el.setAttribute('aria-hidden', 'false');
      if ('inert' in ref.el) ref.el.inert = false;
      if (ref.bg) ref.bg.style.transform = '';
      if (ref.fx) { ref.fx.style.transform = ''; ref.fx.style.opacity = ''; }
      if (ref.copy) { ref.copy.style.transform = ''; ref.copy.style.opacity = ''; }
      if (ref.visual) {
        ref.visual.classList.remove('is-transitioning');
        ref.visual.style.transform = '';
        ref.visual.style.opacity = '';
      }
      ref.lastO = ref.lastBgT = ref.lastFxO = ref.lastFxT = ref.lastVisO = ref.lastVisT = ref.lastCopyO = ref.lastCopyT = '';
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

    vh = Math.max(480, window.innerHeight || 800);
    isCompact = window.innerWidth <= 768;
    segPx = Math.round(vh * (isCompact ? 1.02 : 1.1));
    maxScroll = maxIdx * segPx;

    trackEl.style.height = `${vh + maxScroll}px`;
    const rect = trackEl.getBoundingClientRect();
    trackTopAbs = rect.top + (window.scrollY || window.pageYOffset || 0);

    for (let i = 0; i < stopNodes.length; i++) {
      stopNodes[i].style.top = `${i * segPx}px`;
    }

    lastPastTrack = null;
    lastCueGone = null;
    setupStopObserver();

    const single = scenes.length <= 1;
    railEl?.classList.toggle('is-hidden', single);
    footerHudEl?.classList.toggle('is-hidden', single);

    updateFrame();
  }

  function updateFrame() {
    rafId = null;
    if (destroyed || !exhibitionEl.isConnected || isReduced()) return;

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const localScroll = scrollY - trackTopAbs;

    const pastTrack = localScroll > maxScroll + vh * 0.22;
    if (pastTrack !== lastPastTrack) {
      lastPastTrack = pastTrack;
      hudEl?.classList.toggle('is-hidden', pastTrack);
      if (scenes.length > 1) {
        railEl?.classList.toggle('is-hidden', pastTrack);
        footerHudEl?.classList.toggle('is-hidden', pastTrack);
      }
    }

    const rawPos = maxIdx > 0 ? clamp(localScroll / segPx, 0, maxIdx) : 0;
    const virtualIdx = mapWithDwell(rawPos, maxIdx);
    const overallProgress = maxIdx > 0 ? rawPos / maxIdx : 1;

    if (progressFillEl && Math.abs(overallProgress - lastProgress) > 0.001) {
      lastProgress = overallProgress;
      progressFillEl.style.transform = `scaleX(${overallProgress.toFixed(4)})`;
    }

    const cueGone = rawPos > 0.14 || scenes.length <= 1;
    if (cueGone !== lastCueGone) {
      lastCueGone = cueGone;
      scrollCueEl?.classList.toggle('is-gone', cueGone);
    }

    const roundedActive = Math.round(virtualIdx);
    setActiveIndex(roundedActive);

    const enterY = isCompact ? 22 : 30;
    const exitY = isCompact ? 18 : 24;
    const enterRoll = isCompact ? 22 : 34;
    const exitRoll = isCompact ? 18 : 28;
    const bgShift = isCompact ? 3 : 4.2;
    const fxShift = isCompact ? 7 : 11;
    const copyInY = isCompact ? 20 : 30;
    const copyOutY = isCompact ? 14 : 22;

    for (let i = 0; i < sceneRefs.length; i++) {
      const ref = sceneRefs[i];
      const d = i - virtualIdx;
      const absD = Math.abs(d);

      // Cull distant scenes completely — stops rendering, painting, and ambient keyframes
      if (absD > 1.04) {
        if (!ref.isOffscreen) {
          ref.isOffscreen = true;
          ref.isActive = false;
          ref.isInteractive = false;
          ref.isTransitioning = false;
          ref.el.classList.remove('is-live', 'is-active', 'is-interactive');
          ref.el.classList.add('is-offscreen');
          ref.visual?.classList.remove('is-transitioning');
          ref.el.style.opacity = '0';
          ref.el.style.visibility = 'hidden';
          ref.el.setAttribute('aria-hidden', 'true');
          if ('inert' in ref.el) ref.el.inert = true;
          ref.lastO = '0';
        }
        continue;
      }

      if (ref.isOffscreen) {
        ref.isOffscreen = false;
        ref.el.classList.remove('is-offscreen');
        ref.el.classList.add('is-live');
        ref.el.style.visibility = 'visible';
        hydrateSceneBackdrop(ref.el);
      }

      const isAct = i === roundedActive;
      if (isAct !== ref.isActive) {
        ref.isActive = isAct;
        // Ambient CSS keyframes run strictly on the single active scene
        ref.el.classList.toggle('is-active', isAct);
      }
      if (isAct !== ref.isInteractive) {
        ref.isInteractive = isAct;
        ref.el.classList.toggle('is-interactive', isAct);
        ref.el.setAttribute('aria-hidden', isAct ? 'false' : 'true');
        if ('inert' in ref.el) ref.el.inert = !isAct;
      }

      const transitioning = absD > 0.004;
      if (transitioning !== ref.isTransitioning) {
        ref.isTransitioning = transitioning;
        // Promote GPU layer ONLY on the product hero during active 3D transition
        ref.visual?.classList.toggle('is-transitioning', transitioning);
      }

      let sceneO = 1;
      let bgScale = 1.02;
      let bgY = 0;
      let fxO = 1;
      let fxY = 0;
      let pY = 0;
      let pScale = 1;
      let pRoll = 0;
      let pO = 1;
      let cY = 0;
      let cO = 1;
      let zIdx = '3';
      let rx = 0.28;
      let rz = -0.14;

      if (d > 0) {
        // Incoming scene: product rolls up smoothly into 3D focus as its environment crossfades in
        const u = clamp(1 - d, 0, 1);
        const uEase = easeOutCubic(u);
        const inv = 1 - uEase;
        sceneO = smoothstep(0.0, 0.78, u);
        bgScale = 1.09 - 0.07 * uEase;
        bgY = (1 - u) * bgShift;
        fxO = smoothstep(0.14, 0.88, u);
        fxY = (1 - u) * fxShift;
        pY = inv * enterY;
        pScale = 0.80 + 0.20 * uEase;
        pRoll = -inv * enterRoll * ref.rollDir;
        pO = smoothstep(0.06, 0.58, u);
        const tText = smoothstep(0.24, 0.90, u);
        cY = (1 - tText) * copyInY;
        cO = tText;
        zIdx = '3';
      } else if (d < 0) {
        // Outgoing scene: product rolls gently away upward as the next world rises over it
        const u = clamp(1 + d, 0, 1);
        const out = 1 - u;
        const outEase = easeInOutSine(out);
        sceneO = smoothstep(0.04, 0.88, u);
        bgScale = 1.02 - outEase * 0.03;
        bgY = -out * (bgShift * 0.85);
        fxO = smoothstep(0.22, 0.92, u);
        fxY = -out * (fxShift * 0.8);
        pY = -outEase * exitY;
        pScale = 1 - outEase * 0.15;
        pRoll = outEase * exitRoll * ref.rollDir;
        pO = smoothstep(0.20, 0.88, u);
        rx = -0.26;
        rz = 0.14;
        const tText = smoothstep(0.42, 0.90, u);
        cY = -(1 - tText) * copyOutY;
        cO = tText;
        zIdx = '2';
      }

      // Dirty-check every CSS write — zero redundant style commits in dwell zones
      const oStr = sceneO.toFixed(3);
      if (oStr !== ref.lastO) {
        ref.lastO = oStr;
        ref.el.style.opacity = oStr;
      }
      if (zIdx !== ref.lastZ) {
        ref.lastZ = zIdx;
        ref.el.style.zIndex = zIdx;
      }
      if (ref.bg) {
        const bgT = `translate3d(0,${bgY.toFixed(2)}%,0) scale(${bgScale.toFixed(3)})`;
        if (bgT !== ref.lastBgT) {
          ref.lastBgT = bgT;
          ref.bg.style.transform = bgT;
        }
      }
      if (ref.fx) {
        const fxOStr = fxO.toFixed(3);
        const fxTStr = `translate3d(0,${fxY.toFixed(2)}%,0)`;
        if (fxOStr !== ref.lastFxO) {
          ref.lastFxO = fxOStr;
          ref.fx.style.opacity = fxOStr;
        }
        if (fxTStr !== ref.lastFxT) {
          ref.lastFxT = fxTStr;
          ref.fx.style.transform = fxTStr;
        }
      }
      if (ref.visual) {
        const visOStr = pO.toFixed(3);
        const visTStr = Math.abs(pRoll) < 0.05 && Math.abs(pY) < 0.05 && Math.abs(pScale - 1) < 0.002
          ? 'translate3d(0,0,0) scale(1)'
          : `translate3d(0,${pY.toFixed(2)}%,0) rotate3d(${rx},1,${rz},${pRoll.toFixed(2)}deg) scale(${pScale.toFixed(3)})`;
        if (visOStr !== ref.lastVisO) {
          ref.lastVisO = visOStr;
          ref.visual.style.opacity = visOStr;
        }
        if (visTStr !== ref.lastVisT) {
          ref.lastVisT = visTStr;
          ref.visual.style.transform = visTStr;
        }
      }
      if (ref.copy) {
        const copyOStr = cO.toFixed(3);
        const copyTStr = `translate3d(0,${cY.toFixed(1)}px,0)`;
        if (copyOStr !== ref.lastCopyO) {
          ref.lastCopyO = copyOStr;
          ref.copy.style.opacity = copyOStr;
        }
        if (copyTStr !== ref.lastCopyT) {
          ref.lastCopyT = copyTStr;
          ref.copy.style.transform = copyTStr;
        }
      }
    }
  }

  function schedule() {
    if (destroyed || rafId !== null) return;
    rafId = window.requestAnimationFrame(updateFrame);
  }

  function scrollToScene(idx) {
    const targetIdx = clamp(idx, 0, maxIdx);
    hydrateWindow(targetIdx);
    if (isReduced()) {
      scenes[targetIdx]?.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    window.scrollTo({ top: Math.max(0, trackTopAbs + targetIdx * segPx), behavior: 'smooth' });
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
      scrollToScene(maxIdx);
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

  // Preload ONLY scene 1 (the next product) after first paint settles
  if (sceneRefs[1] && !isReduced()) {
    cancelPreload = scheduleIdle(() => {
      if (!destroyed) hydrateSceneBackdrop(sceneRefs[1].el);
    }, 180);
  }

  return {
    scrollToScene,
    refresh: measure,
    getActiveIndex: () => Math.max(0, activeIdx),
    destroy() {
      destroyed = true;
      cancelPreload?.();
      stopObserver?.disconnect();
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
  const liteFx = detectWeakDevice();

  let currentCat = initialCategory;
  let currentSearch = initialSearch;
  let currentSort = initialSort;
  let currentProducts = [];
  let reqSeq = 0;
  let searchTimer = null;
  let engine = null;
  let disposed = false;

  container.innerHTML = `
    <div class="shop-exhibition ${liteFx ? 'is-lite-fx' : ''}" id="shop-exhibition" data-header-surface="dark">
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

      <div class="shop-track" id="shop-track">
        <div class="shop-stops" id="shop-stops" aria-hidden="true"></div>
        <div class="shop-stage" id="shop-stage"></div>
      </div>

      <nav class="shop-rail is-hidden" id="shop-rail" aria-label="Jump to edition"></nav>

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

    stageEl.innerHTML = currentProducts
      .map((product, i) => renderProductScene(product, { index: i, total: currentProducts.length, env: envs[i] }))
      .join('');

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
      stopsEl,
      railEl,
      footerHudEl,
      countEl,
      progressFillEl,
      scrollCueEl,
      scenes: sceneEls,
    });

    trackEl.classList.remove('is-switching');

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

  container.querySelector('#shop-back-top')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  loadProducts({ initial: true });

  return () => {
    disposed = true;
    window.clearTimeout(searchTimer);
    closeAllOriginMenus({ restoreFocus: false });
    teardownEngine();
  };
}
