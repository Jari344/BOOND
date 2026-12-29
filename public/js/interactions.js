/**
 * BOOND — Reusable Micro-Interaction & Motion Primitives
 * Covers:
 *  1. Search Expand
 *  2. Skeleton Handoff & Progressive Images
 *  3. Tab Pill Glide
 *  4. Toggle Squash
 *  5. Origin-Aware Menu
 *  6. Button to Progress
 *  7. Hold to Confirm
 */

import { escapeHtml, formatINR, openModal, closeModal, prefersReducedMotion } from './utils.js';

const CHECK_ICON = `<svg class="btn-progress__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
const ALERT_ICON = `<svg class="btn-progress__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
const CARET_ICON = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
const IMG_FALLBACK_ICON = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>`;

/* ==========================================================================
   1. SEARCH EXPAND
   ========================================================================== */
export function initSearchExpand({ getProducts, onNavigate }) {
  const header = document.getElementById('site-header');
  const root = document.getElementById('search-expand');
  const form = document.getElementById('search-form');
  const openBtn = document.getElementById('search-open');
  const input = document.getElementById('search-input');
  const clearBtn = document.getElementById('search-clear');
  const closeBtn = document.getElementById('search-close');
  const panel = document.getElementById('search-results-panel');
  const resultsEl = document.getElementById('search-results');

  if (!root || !openBtn || !input || !resultsEl || !panel) {
    return { open: () => {}, close: () => {}, isOpen: () => false };
  }

  let isOpen = false;
  let activeIndex = -1;
  let lastHits = [];

  const syncClearBtn = () => {
    if (!clearBtn) return;
    clearBtn.hidden = input.value.length === 0;
  };

  const updateHighlight = (nextIndex) => {
    const items = [...resultsEl.querySelectorAll('.search-hit')];
    if (!items.length) {
      activeIndex = -1;
      return;
    }
    activeIndex = ((nextIndex % items.length) + items.length) % items.length;
    items.forEach((el, idx) => {
      const active = idx === activeIndex;
      el.classList.toggle('is-highlighted', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  };

  const renderHits = (rawQuery) => {
    const products = (typeof getProducts === 'function' ? getProducts() : []) || [];
    const term = String(rawQuery || '').trim().toLowerCase();
    const hits = term
      ? products.filter((p) =>
          (p.name || '').toLowerCase().includes(term) ||
          (p.shape_style || '').toLowerCase().includes(term) ||
          (p.short_description || '').toLowerCase().includes(term) ||
          (p.tagline || '').toLowerCase().includes(term)
        )
      : products.slice(0, 6);

    lastHits = hits;
    activeIndex = -1;

    if (!hits.length) {
      resultsEl.innerHTML = `
        <p class="muted" style="padding:1rem;text-align:center;margin:0;font-size:0.9rem">
          No editions match “${escapeHtml(rawQuery.trim())}”.
        </p>
      `;
      return;
    }

    const hitsHtml = hits.map((p) => `
      <a href="/products/${encodeURIComponent(p.slug)}" data-link class="search-hit" role="option" aria-selected="false">
        <div class="search-hit__media img-shell">
          <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />
        </div>
        <div style="flex:1;min-width:0">
          <strong style="color:var(--boond-navy);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</strong>
          <span class="muted" style="font-size:0.8rem">${escapeHtml(p.shape_style || 'BOOND Edition')}</span>
        </div>
        <strong style="color:var(--boond-navy);font-size:0.9rem">${formatINR(p.price_inr)}</strong>
      </a>
    `).join('');

    const footerHtml = term
      ? `<a href="/shop?search=${encodeURIComponent(rawQuery.trim())}" data-link class="search-hit__footer">
           <span>View all results for “${escapeHtml(rawQuery.trim())}”</span>
           <span aria-hidden="true">→</span>
         </a>`
      : `<a href="/shop" data-link class="search-hit__footer">
           <span>Browse full catalog (${products.length})</span>
           <span aria-hidden="true">→</span>
         </a>`;

    resultsEl.innerHTML = `${hitsHtml}${footerHtml}`;
    hydrateProgressiveImages(resultsEl);
  };

  const open = () => {
    closeAllOriginMenus();
    if (isOpen) {
      input.focus();
      return;
    }
    isOpen = true;
    root.classList.add('is-open');
    header?.classList.add('is-search-open');
    openBtn.setAttribute('aria-expanded', 'true');
    input.tabIndex = 0;
    if (clearBtn) clearBtn.tabIndex = 0;
    if (closeBtn) closeBtn.tabIndex = 0;
    syncClearBtn();
    renderHits(input.value);
    panel.classList.add('is-visible');
    panel.setAttribute('aria-hidden', 'false');

    // Focus smoothly without jumping scroll on mobile
    window.requestAnimationFrame(() => {
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    });
  };

  const close = ({ restoreFocus = false } = {}) => {
    if (!isOpen) return;
    isOpen = false;
    activeIndex = -1;
    panel.classList.remove('is-visible');
    panel.setAttribute('aria-hidden', 'true');
    root.classList.remove('is-open');
    header?.classList.remove('is-search-open');
    openBtn.setAttribute('aria-expanded', 'false');
    input.tabIndex = -1;
    if (clearBtn) clearBtn.tabIndex = -1;
    if (closeBtn) closeBtn.tabIndex = -1;
    if (restoreFocus) openBtn.focus();
  };

  const submitSearch = () => {
    const q = input.value.trim();
    if (activeIndex >= 0 && lastHits[activeIndex]) {
      const slug = lastHits[activeIndex].slug;
      close({ restoreFocus: false });
      onNavigate?.(`/products/${encodeURIComponent(slug)}`);
      return;
    }
    close({ restoreFocus: false });
    onNavigate?.(q ? `/shop?search=${encodeURIComponent(q)}` : '/shop');
  };

  openBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (!isOpen) open();
    else if (input.value.trim()) submitSearch();
    else input.focus();
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitSearch();
  });

  input.addEventListener('input', () => {
    syncClearBtn();
    renderHits(input.value);
    if (isOpen) {
      panel.classList.add('is-visible');
      panel.setAttribute('aria-hidden', 'false');
    }
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close({ restoreFocus: true });
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateHighlight(activeIndex + 1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateHighlight(activeIndex - 1);
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      submitSearch();
    }
  });

  clearBtn?.addEventListener('click', () => {
    input.value = '';
    syncClearBtn();
    renderHits('');
    input.focus();
  });

  closeBtn?.addEventListener('click', () => close({ restoreFocus: true }));

  document.addEventListener('pointerdown', (e) => {
    if (isOpen && !root.contains(e.target)) {
      close({ restoreFocus: false });
    }
  });

  return { open, close, isOpen: () => isOpen, refresh: () => isOpen && renderHits(input.value) };
}

/* ==========================================================================
   2. SKELETON HANDOFF & PROGRESSIVE IMAGES
   ========================================================================== */
export function productCardSkeletonHtml() {
  return `
    <div class="skel-card" aria-hidden="true">
      <div class="skel skel-card__media"></div>
      <div class="skel-card__body">
        <div class="skel" style="height:12px;width:44%"></div>
        <div class="skel" style="height:22px;width:76%"></div>
        <div class="skel" style="height:13px;width:96%"></div>
        <div class="skel" style="height:13px;width:68%"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:0.35rem">
          <div class="skel" style="height:24px;width:72px"></div>
          <div class="skel skel--round" style="height:20px;width:82px"></div>
        </div>
        <div class="skel-card__actions">
          <div class="skel skel--round" style="height:36px"></div>
          <div class="skel skel--round" style="height:36px"></div>
        </div>
      </div>
    </div>
  `;
}

export function productGridSkeletonHtml(count = 6) {
  return Array.from({ length: count }, productCardSkeletonHtml).join('');
}

export function pdpSkeletonHtml() {
  return `
    <section class="section section--cream" style="padding-top:1.75rem" aria-busy="true" aria-label="Loading product details">
      <div class="container">
        <div class="skel" style="height:14px;width:220px;margin-bottom:1.8rem"></div>
        <div class="pdp-grid">
          <div>
            <div class="skel" style="aspect-ratio:1/1;width:100%;border:1.5px solid var(--boond-border)"></div>
            <div style="display:flex;gap:0.75rem;margin-top:1.1rem">
              <div class="skel skel-pdp-thumb"></div>
              <div class="skel skel-pdp-thumb"></div>
              <div class="skel skel-pdp-thumb"></div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:0.9rem">
            <div class="skel skel--round" style="height:26px;width:140px"></div>
            <div class="skel" style="height:44px;width:82%"></div>
            <div class="skel" style="height:18px;width:54%"></div>
            <div class="skel" style="height:36px;width:160px;margin:0.4rem 0"></div>
            <div class="skel" style="height:16px;width:100%"></div>
            <div class="skel" style="height:16px;width:92%"></div>
            <div class="skel" style="height:16px;width:72%"></div>
            <div style="display:flex;gap:0.6rem;margin-top:0.5rem">
              <div class="skel" style="height:42px;width:160px"></div>
              <div class="skel" style="height:42px;width:150px"></div>
            </div>
            <div style="display:flex;gap:0.85rem;margin-top:0.6rem">
              <div class="skel skel--round" style="height:48px;width:168px"></div>
              <div class="skel skel--round" style="height:48px;width:140px"></div>
            </div>
            <div class="skel" style="height:96px;width:100%;margin-top:0.5rem"></div>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function adminDashboardSkeletonHtml() {
  return `
    <div aria-busy="true" aria-label="Loading admin view">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1.5rem">
        <div>
          <div class="skel skel--light" style="height:28px;width:210px;margin-bottom:0.4rem"></div>
          <div class="skel skel--light" style="height:14px;width:280px"></div>
        </div>
        <div class="skel skel--light skel--round" style="height:36px;width:120px"></div>
      </div>
      <div class="admin-skel-grid">
        ${Array.from({ length: 4 }, () => `
          <div class="admin-skel-kpi">
            <div class="skel skel--light" style="height:11px;width:62%"></div>
            <div class="skel skel--light" style="height:28px;width:48%"></div>
          </div>
        `).join('')}
      </div>
      <div class="admin-panel">
        ${tableSkeletonHtml(5)}
      </div>
    </div>
  `;
}

export function tableSkeletonHtml(rows = 5) {
  return `
    <div aria-busy="true" aria-label="Loading records">
      ${Array.from({ length: rows }, () => `
        <div class="admin-skel-row">
          <div class="skel skel--light" style="width:44px;height:44px;border-radius:10px"></div>
          <div>
            <div class="skel skel--light" style="height:15px;width:72%;margin-bottom:0.35rem"></div>
            <div class="skel skel--light" style="height:11px;width:48%"></div>
          </div>
          <div class="skel skel--light" style="height:14px;width:65%"></div>
          <div class="skel skel--light skel--round" style="height:22px;width:76px"></div>
          <div class="skel skel--light skel--round" style="height:30px;width:64px"></div>
        </div>
      `).join('')}
    </div>
  `;
}

export function cardSkeletonHtml(count = 2) {
  return Array.from({ length: count }, () => `
    <div class="card" style="margin-bottom:1rem" aria-busy="true">
      <div style="display:flex;justify-content:space-between;margin-bottom:0.8rem">
        <div class="skel" style="height:18px;width:42%"></div>
        <div class="skel skel--round" style="height:22px;width:88px"></div>
      </div>
      <div class="skel" style="height:14px;width:76%;margin-bottom:0.55rem"></div>
      <div class="skel" style="height:14px;width:54%;margin-bottom:0.95rem"></div>
      <div class="skel skel--round" style="height:32px;width:118px"></div>
    </div>
  `).join('');
}

/**
 * Delays skeleton paint so fast/cached loads never flash a placeholder,
 * and ensures once shown it lingers briefly to avoid 1-frame strobing.
 */
export async function withDelayedSkeleton(host, renderSkeleton, task, { delayMs = 90, minShowMs = 180 } = {}) {
  let skeletonShownAt = 0;
  let finished = false;
  const timer = window.setTimeout(() => {
    if (finished || !host || !host.isConnected) return;
    skeletonShownAt = performance.now();
    host.innerHTML = renderSkeleton();
  }, delayMs);

  try {
    const result = await task();
    finished = true;
    window.clearTimeout(timer);
    if (skeletonShownAt > 0) {
      const elapsed = performance.now() - skeletonShownAt;
      if (elapsed < minShowMs && !prefersReducedMotion()) {
        await new Promise((r) => window.setTimeout(r, minShowMs - elapsed));
      }
    }
    return { result, showedSkeleton: skeletonShownAt > 0 };
  } catch (err) {
    finished = true;
    window.clearTimeout(timer);
    throw err;
  }
}

export function triggerHandoffEnter(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('handoff-enter');
  void el.offsetWidth;
  el.classList.add('handoff-enter');
}

/**
 * Hydrates all `.img-shell > img` nodes inside `root`:
 * - Cached images reveal immediately without shimmer flash.
 * - Loading images reveal cleanly once loaded.
 * - Broken images show an editorial fallback instead of a broken-image icon.
 */
export function hydrateProgressiveImages(root = document) {
  if (!root) return;
  const shells = root.querySelectorAll('.img-shell');
  shells.forEach((shell) => {
    const img = shell.querySelector('img');
    if (!img) {
      shell.classList.add('is-loaded');
      return;
    }

    const markLoaded = () => {
      shell.classList.remove('is-error');
      shell.querySelector('.img-shell__fallback')?.remove();
      shell.classList.add('is-loaded');
    };

    const markError = () => {
      shell.classList.remove('is-loaded');
      shell.classList.add('is-error');
      if (!shell.querySelector('.img-shell__fallback')) {
        const fb = document.createElement('div');
        fb.className = 'img-shell__fallback';
        fb.setAttribute('aria-hidden', 'true');
        fb.innerHTML = `${IMG_FALLBACK_ICON}<span>BOOND</span>`;
        shell.appendChild(fb);
      }
    };

    if (img.dataset.imgHydrated === '1') {
      if (img.complete && img.naturalWidth > 0) markLoaded();
      return;
    }
    img.dataset.imgHydrated = '1';

    if (img.complete) {
      if (img.naturalWidth > 0) markLoaded();
      else markError();
      return;
    }

    img.addEventListener('load', markLoaded, { once: true });
    img.addEventListener('error', markError, { once: true });
  });
}

/* ==========================================================================
   3. TAB PILL GLIDE
   ========================================================================== */
const pillObservers = new WeakMap();

export function initPillTabs(container, { itemSelector = 'button, a', activeClass = 'is-active', keyboardNav = false, onSelect = null } = {}) {
  if (!container) return;
  container.classList.add('pill-tabs');

  let indicator = container.querySelector(':scope > .pill-tabs__indicator');
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'pill-tabs__indicator';
    indicator.setAttribute('aria-hidden', 'true');
    container.prepend(indicator);
  }

  container._pillConfig = { itemSelector, activeClass };

  // Bind keyboard arrow navigation once for tablist-style groups
  if (keyboardNav && container.dataset.pillKbd !== '1') {
    container.dataset.pillKbd = '1';
    container.addEventListener('keydown', (e) => {
      const items = [...container.querySelectorAll(itemSelector)].filter((el) => !el.disabled && el.offsetParent !== null);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (idx < 0) return;

      const isVertical = container.classList.contains('admin-nav');
      let nextIdx = -1;
      if ((isVertical && e.key === 'ArrowDown') || (!isVertical && e.key === 'ArrowRight')) nextIdx = (idx + 1) % items.length;
      else if ((isVertical && e.key === 'ArrowUp') || (!isVertical && e.key === 'ArrowLeft')) nextIdx = (idx - 1 + items.length) % items.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;

      if (nextIdx >= 0) {
        e.preventDefault();
        const target = items[nextIdx];
        target.focus();
        if (typeof onSelect === 'function') onSelect(target);
        else target.click();
      }
    });
  }

  // First measurement without transition
  container.dataset.pillReady = 'false';
  updatePillTabs(container, { scrollIntoView: false });

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (container.isConnected) container.dataset.pillReady = 'true';
    });
  });

  if (!pillObservers.has(container) && 'ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      if (container.isConnected) updatePillTabs(container, { scrollIntoView: false });
    });
    ro.observe(container);
    pillObservers.set(container, ro);
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (container.isConnected) updatePillTabs(container, { scrollIntoView: false });
    }).catch(() => {});
  }
}

export function updatePillTabs(container, { scrollIntoView = true } = {}) {
  if (!container || !container._pillConfig) return;
  const { itemSelector, activeClass } = container._pillConfig;
  const indicator = container.querySelector(':scope > .pill-tabs__indicator');
  if (!indicator) return;

  const active = [...container.querySelectorAll(itemSelector)].find((el) => el.classList.contains(activeClass));
  if (!active || active.offsetParent === null) {
    container.classList.remove('is-has-active');
    return;
  }

  const cRect = container.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  const useOffset = active.offsetParent === container;
  const scaleX = container.offsetWidth > 0 ? cRect.width / container.offsetWidth : 1;
  const scaleY = container.offsetHeight > 0 ? cRect.height / container.offsetHeight : 1;
  const x = useOffset ? active.offsetLeft : (aRect.left - cRect.left) / (scaleX || 1) + container.scrollLeft;
  const y = useOffset ? active.offsetTop : (aRect.top - cRect.top) / (scaleY || 1) + container.scrollTop;
  const w = useOffset ? active.offsetWidth : aRect.width / (scaleX || 1);
  const h = useOffset ? active.offsetHeight : aRect.height / (scaleY || 1);

  indicator.style.width = `${w.toFixed(1)}px`;
  indicator.style.height = `${h.toFixed(1)}px`;
  indicator.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  container.classList.add('is-has-active');

  if (scrollIntoView && container.scrollWidth > container.clientWidth + 4) {
    try {
      active.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    } catch {
      // ignore older browsers
    }
  }
}

/* ==========================================================================
   4. TOGGLE SQUASH
   ========================================================================== */
export function renderToggleSwitch({
  id = '',
  name = '',
  checked = false,
  disabled = false,
  label = '',
  description = '',
  compact = false,
  ariaLabel = '',
  dataAttrs = {},
} = {}) {
  const attrsStr = Object.entries(dataAttrs)
    .map(([k, v]) => `data-${escapeHtml(k)}="${escapeHtml(v)}"`)
    .join(' ');
  const idAttr = id ? `id="${escapeHtml(id)}"` : '';
  const forAttr = id ? `for="${escapeHtml(id)}"` : '';
  const nameAttr = name ? `name="${escapeHtml(name)}"` : '';
  const ariaAttr = ariaLabel ? `aria-label="${escapeHtml(ariaLabel)}"` : '';

  return `
    <label class="toggle-switch ${compact ? 'toggle-switch--compact' : ''}" ${forAttr}>
      <span class="toggle-switch__control">
        <input
          type="checkbox"
          role="switch"
          class="toggle-switch__input"
          ${idAttr}
          ${nameAttr}
          ${ariaAttr}
          ${checked ? 'checked' : ''}
          ${disabled ? 'disabled' : ''}
          ${attrsStr}
        />
        <span class="toggle-switch__track" aria-hidden="true">
          <span class="toggle-switch__thumb"></span>
        </span>
      </span>
      ${label || description
        ? `<span class="toggle-switch__copy">
            ${label ? `<span class="toggle-switch__label">${escapeHtml(label)}</span>` : ''}
            ${description ? `<span class="toggle-switch__desc">${escapeHtml(description)}</span>` : ''}
          </span>`
        : ''}
    </label>
  `;
}

export function bindToggleSwitches(root = document) {
  if (!root) return;
  root.querySelectorAll('.toggle-switch').forEach((wrap) => {
    if (wrap.dataset.toggleBound === '1') return;
    wrap.dataset.toggleBound = '1';
    const input = wrap.querySelector('.toggle-switch__input');
    if (!input) return;

    input.addEventListener('change', () => {
      if (prefersReducedMotion()) return;
      wrap.classList.remove('is-squashing-on', 'is-squashing-off');
      void wrap.offsetWidth;
      const cls = input.checked ? 'is-squashing-on' : 'is-squashing-off';
      wrap.classList.add(cls);
      window.clearTimeout(wrap._squashTimer);
      wrap._squashTimer = window.setTimeout(() => {
        wrap.classList.remove(cls);
      }, 360);
    });
  });
}

/* ==========================================================================
   5. ORIGIN-AWARE MENU
   ========================================================================== */
let activeOriginMenu = null;

function ensureMenuPortal() {
  let portal = document.getElementById('menu-portal');
  if (!portal) {
    portal = document.createElement('div');
    portal.id = 'menu-portal';
    portal.className = 'menu-portal';
    document.body.appendChild(portal);
  }
  return portal;
}

export function closeAllOriginMenus({ restoreFocus = false } = {}) {
  if (!activeOriginMenu) return;
  const { menuEl, triggerEl, cleanup } = activeOriginMenu;
  activeOriginMenu = null;
  cleanup();
  triggerEl?.setAttribute('aria-expanded', 'false');
  menuEl.classList.remove('is-open');
  window.setTimeout(() => {
    if (menuEl.isConnected && !menuEl.classList.contains('is-open')) {
      menuEl.remove();
    }
  }, 240);
  if (restoreFocus && triggerEl?.isConnected) triggerEl.focus();
}

export function openOriginMenu({
  trigger,
  items = [],
  headerHtml = '',
  align = 'end',
  ariaLabel = 'Menu',
  onClose = null,
}) {
  if (!trigger) return;
  // Toggle closed if same trigger clicked again
  if (activeOriginMenu && activeOriginMenu.triggerEl === trigger) {
    closeAllOriginMenus({ restoreFocus: false });
    return;
  }
  closeAllOriginMenus({ restoreFocus: false });

  const portal = ensureMenuPortal();
  const menuEl = document.createElement('div');
  menuEl.className = 'origin-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.setAttribute('aria-label', ariaLabel);

  let html = headerHtml ? `<div class="origin-menu__header">${headerHtml}</div>` : '';
  html += items.map((item, idx) => {
    if (item.type === 'separator') return `<div class="origin-menu__sep" role="separator"></div>`;
    const cls = [
      'origin-menu__item',
      item.danger ? 'origin-menu__item--danger' : '',
      item.selected ? 'is-selected' : '',
    ].filter(Boolean).join(' ');
    const right = item.selected ? '<span class="origin-menu__check" aria-hidden="true">✓</span>' : (item.badge ? `<span class="badge badge--Confirmed">${escapeHtml(item.badge)}</span>` : '');
    if (item.href) {
      const targetAttr = item.external ? 'target="_blank" rel="noopener noreferrer"' : '';
      const dataLink = item.spa ? 'data-link' : '';
      const dlAttr = item.download ? 'download' : '';
      return `<a href="${escapeHtml(item.href)}" class="${cls}" role="menuitem" data-menu-idx="${idx}" ${dataLink} ${targetAttr} ${dlAttr}><span>${escapeHtml(item.label)}</span>${right}</a>`;
    }
    return `<button type="button" class="${cls}" role="menuitem" data-menu-idx="${idx}" ${item.disabled ? 'disabled' : ''}><span>${escapeHtml(item.label)}</span>${right}</button>`;
  }).join('');

  menuEl.innerHTML = html;
  portal.appendChild(menuEl);

  // Measure and position inside viewport with dynamic transform-origin at trigger
  const tRect = trigger.getBoundingClientRect();
  const mRect = menuEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gutter = 12;
  const gap = 8;

  const menuW = Math.min(mRect.width || 210, vw - gutter * 2);
  const menuH = Math.min(mRect.height || 180, vh * 0.7);

  let left;
  if (align === 'start') left = tRect.left;
  else if (align === 'center') left = tRect.left + tRect.width / 2 - menuW / 2;
  else left = tRect.right - menuW;
  left = Math.max(gutter, Math.min(vw - menuW - gutter, left));

  const spaceBelow = vh - tRect.bottom - gutter;
  const spaceAbove = tRect.top - gutter;
  const openAbove = spaceBelow < menuH + gap && spaceAbove > spaceBelow;
  let top = openAbove ? tRect.top - menuH - gap : tRect.bottom + gap;
  top = Math.max(gutter, Math.min(vh - menuH - gutter, top));

  const triggerCenterX = tRect.left + tRect.width / 2;
  const originX = Math.max(12, Math.min(menuW - 12, triggerCenterX - left));
  const originY = openAbove ? menuH : 0;

  menuEl.style.left = `${Math.round(left)}px`;
  menuEl.style.top = `${Math.round(top)}px`;
  menuEl.style.minWidth = `${Math.round(Math.max(196, Math.min(260, tRect.width)))}px`;
  menuEl.style.transformOrigin = `${Math.round(originX)}px ${Math.round(originY)}px`;

  trigger.setAttribute('aria-expanded', 'true');

  const focusables = [...menuEl.querySelectorAll('[role="menuitem"]:not([disabled])')];
  let focusIdx = Math.max(0, focusables.findIndex((el) => el.classList.contains('is-selected')));

  const onDocPointer = (e) => {
    if (!menuEl.contains(e.target) && !trigger.contains(e.target)) {
      closeAllOriginMenus({ restoreFocus: false });
    }
  };
  const onDocKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAllOriginMenus({ restoreFocus: true });
      return;
    }
    if (e.key === 'Tab') {
      closeAllOriginMenus({ restoreFocus: false });
      return;
    }
    if (!focusables.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusIdx = (focusIdx + 1) % focusables.length;
      focusables[focusIdx].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusIdx = (focusIdx - 1 + focusables.length) % focusables.length;
      focusables[focusIdx].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusIdx = 0;
      focusables[focusIdx].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      focusIdx = focusables.length - 1;
      focusables[focusIdx].focus();
    }
  };
  const onReposition = () => closeAllOriginMenus({ restoreFocus: false });

  document.addEventListener('pointerdown', onDocPointer, true);
  document.addEventListener('keydown', onDocKey, true);
  window.addEventListener('resize', onReposition, { passive: true });
  window.addEventListener('scroll', onReposition, { passive: true });

  const cleanup = () => {
    document.removeEventListener('pointerdown', onDocPointer, true);
    document.removeEventListener('keydown', onDocKey, true);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition);
    onClose?.();
  };

  activeOriginMenu = { menuEl, triggerEl: trigger, cleanup };

  menuEl.querySelectorAll('[data-menu-idx]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const item = items[Number(el.dataset.menuIdx)];
      if (!item) return;
      if (typeof item.onSelect === 'function') {
        e.preventDefault();
        closeAllOriginMenus({ restoreFocus: false });
        item.onSelect(el);
      } else {
        closeAllOriginMenus({ restoreFocus: false });
      }
    });
  });

  window.requestAnimationFrame(() => {
    menuEl.classList.add('is-open');
    if (focusables[focusIdx]) {
      window.setTimeout(() => {
        if (menuEl.classList.contains('is-open') && focusables[focusIdx].isConnected) {
          focusables[focusIdx].focus({ preventScroll: true });
        }
      }, 30);
    }
  });
}

/**
 * Helper to create a clean origin-aware dropdown button replacing a plain <select>
 * when used as a filter/sort toolbar control.
 */
export function renderOriginDropdownButton({ id, label, ariaLabel = 'Open menu' }) {
  return `
    <button
      type="button"
      class="origin-menu-btn"
      id="${escapeHtml(id)}"
      aria-haspopup="menu"
      aria-expanded="false"
      aria-label="${escapeHtml(ariaLabel)}"
    >
      <span class="origin-menu-btn__label">${escapeHtml(label)}</span>
      ${CARET_ICON}
    </button>
  `;
}

export function bindOriginDropdownButton(btn, { options, getValue, onChange, align = 'end', ariaLabel = 'Options' }) {
  if (!btn) return;
  const labelEl = btn.querySelector('.origin-menu-btn__label');
  const syncLabel = () => {
    const cur = getValue();
    const match = options.find((o) => o.value === cur) || options[0];
    if (labelEl && match) labelEl.textContent = match.triggerLabel || match.label;
  };
  syncLabel();

  btn.addEventListener('click', () => {
    const cur = getValue();
    openOriginMenu({
      trigger: btn,
      align,
      ariaLabel,
      items: options.map((opt) => ({
        label: opt.label,
        selected: opt.value === cur,
        onSelect: () => {
          onChange(opt.value);
          syncLabel();
        },
      })),
    });
  });

  return { syncLabel };
}

/* ==========================================================================
   6. BUTTON TO PROGRESS (Strict Real Async State — Zero Fake Delays)
   ========================================================================== */
export function setButtonProgressState(btn, stateName, text) {
  if (!btn) return;
  if (!btn.dataset.origHtml) {
    btn.dataset.origHtml = btn.innerHTML;
  }

  if (stateName === 'idle') {
    btn.removeAttribute('data-progress-state');
    btn.removeAttribute('aria-busy');
    btn.disabled = false;
    btn.style.minWidth = '';
    if (btn.dataset.origHtml) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
    return;
  }

  if (!btn.style.minWidth && btn.offsetWidth > 0) {
    btn.style.minWidth = `${Math.ceil(btn.offsetWidth)}px`;
  }

  btn.classList.add('btn-progress');
  btn.dataset.progressState = stateName;

  if (stateName === 'loading') {
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = `<span class="btn-progress__inner"><span class="btn-progress__spinner" aria-hidden="true"></span><span>${escapeHtml(text || 'Saving...')}</span></span>`;
  } else if (stateName === 'success') {
    btn.disabled = true;
    btn.removeAttribute('aria-busy');
    btn.innerHTML = `<span class="btn-progress__inner">${CHECK_ICON}<span>${escapeHtml(text || 'Done')}</span></span>`;
  } else if (stateName === 'error') {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.innerHTML = `<span class="btn-progress__inner">${ALERT_ICON}<span>${escapeHtml(text || 'Try Again')}</span></span>`;
  }
}

export async function runButtonProgress(
  btn,
  asyncFn,
  {
    loadingText = 'Working...',
    successText = 'Saved',
    errorText = 'Failed',
    holdSuccessMs = 950,
    holdErrorMs = 1150,
    restoreOnSuccess = true,
  } = {}
) {
  if (!btn) return asyncFn();
  if (btn.dataset.progressState === 'loading') return undefined;

  window.clearTimeout(btn._progressResetTimer);
  setButtonProgressState(btn, 'loading', loadingText);

  try {
    const result = await asyncFn();
    if (btn.isConnected) {
      setButtonProgressState(btn, 'success', successText);
      if (restoreOnSuccess) {
        btn._progressResetTimer = window.setTimeout(() => {
          if (btn.isConnected) setButtonProgressState(btn, 'idle');
        }, holdSuccessMs);
      }
    }
    return result;
  } catch (err) {
    if (btn.isConnected) {
      setButtonProgressState(btn, 'error', errorText);
      btn._progressResetTimer = window.setTimeout(() => {
        if (btn.isConnected) setButtonProgressState(btn, 'idle');
      }, holdErrorMs);
    }
    throw err;
  }
}

/**
 * Shows immediate real-commit confirmation on local-only operations
 * (such as guest cart writes) without faking a loading spinner.
 */
export function flashButtonSuccess(btn, text = 'Added', holdMs = 900) {
  if (!btn) return;
  window.clearTimeout(btn._progressResetTimer);
  setButtonProgressState(btn, 'success', text);
  btn._progressResetTimer = window.setTimeout(() => {
    if (btn.isConnected) setButtonProgressState(btn, 'idle');
  }, holdMs);
}

/* ==========================================================================
   7. HOLD TO CONFIRM (Timer-Backed, Touch + Mouse + Keyboard Safe)
   ========================================================================== */
export function renderHoldConfirmButton({
  id = '',
  label = 'Hold to Confirm',
  holdingLabel = 'Keep Holding...',
  durationMs = 1500,
  className = '',
} = {}) {
  const idAttr = id ? `id="${escapeHtml(id)}"` : '';
  return `
    <button
      type="button"
      class="hold-btn ${escapeHtml(className)}"
      ${idAttr}
      style="--hold-dur:${Number(durationMs)}ms"
      data-hold-label="${escapeHtml(label)}"
      data-holding-label="${escapeHtml(holdingLabel)}"
      aria-label="${escapeHtml(label)} (press and hold to confirm)"
    >
      <span class="hold-btn__base">${escapeHtml(label)}</span>
      <span class="hold-btn__fill" aria-hidden="true">
        <span class="hold-btn__fill-label">${escapeHtml(holdingLabel)}</span>
      </span>
    </button>
  `;
}

export function bindHoldConfirm(btn, onConfirm, { durationMs = 1500, loadingText = 'Processing...', successText = 'Confirmed', errorText = 'Failed' } = {}) {
  if (!btn || btn.dataset.holdBound === '1') return;
  btn.dataset.holdBound = '1';

  let timerId = null;
  let activePointerId = null;
  let activeKey = null;
  let locked = false;

  const baseLabel = btn.querySelector('.hold-btn__base');
  const fillLabel = btn.querySelector('.hold-btn__fill-label');
  const fillEl = btn.querySelector('.hold-btn__fill');
  const origLabel = btn.dataset.holdLabel || baseLabel?.textContent || 'Hold to Confirm';

  const resetVisualToZero = () => {
    btn.removeAttribute('data-holding');
    if (fillEl) {
      fillEl.style.transition = 'none';
      fillEl.style.clipPath = 'inset(0 100% 0 0)';
      void fillEl.offsetWidth;
      fillEl.style.transition = '';
      fillEl.style.clipPath = '';
    }
  };

  const cancelHold = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    activePointerId = null;
    activeKey = null;
    if (!locked) {
      btn.removeAttribute('data-holding');
    }
  };

  const completeHold = async () => {
    timerId = null;
    activePointerId = null;
    activeKey = null;
    if (locked) return;
    locked = true;
    btn.removeAttribute('data-holding');
    btn.disabled = true;
    btn.dataset.progressState = 'loading';
    btn.setAttribute('aria-busy', 'true');
    if (fillLabel) fillLabel.innerHTML = `<span class="btn-progress__spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
    if (baseLabel) baseLabel.innerHTML = `<span class="btn-progress__spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;

    try {
      await onConfirm();
      if (btn.isConnected) {
        btn.dataset.progressState = 'success';
        btn.removeAttribute('aria-busy');
        if (fillLabel) fillLabel.innerHTML = `${CHECK_ICON}<span>${escapeHtml(successText)}</span>`;
        if (baseLabel) baseLabel.innerHTML = `${CHECK_ICON}<span>${escapeHtml(successText)}</span>`;
      }
    } catch {
      locked = false;
      if (btn.isConnected) {
        btn.dataset.progressState = 'error';
        btn.removeAttribute('aria-busy');
        btn.disabled = false;
        if (baseLabel) baseLabel.textContent = errorText;
        if (fillLabel) fillLabel.textContent = errorText;
        window.setTimeout(() => {
          if (!btn.isConnected || locked) return;
          btn.removeAttribute('data-progress-state');
          if (baseLabel) baseLabel.textContent = origLabel;
          if (fillLabel) fillLabel.textContent = btn.dataset.holdingLabel || 'Keep Holding...';
          resetVisualToZero();
        }, 1200);
      }
    }
  };

  const startHold = () => {
    if (locked || btn.disabled || timerId !== null) return;
    // Always start fill cleanly from 0% so rapid second holds never shorten!
    resetVisualToZero();
    btn.setAttribute('data-holding', 'true');
    timerId = window.setTimeout(completeHold, durationMs);
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointerId !== null || locked || btn.disabled) return;
    activePointerId = e.pointerId;
    try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    startHold();
  });

  btn.addEventListener('pointermove', (e) => {
    if (activePointerId !== e.pointerId || timerId === null) return;
    const rect = btn.getBoundingClientRect();
    const pad = 10;
    const inside =
      e.clientX >= rect.left - pad &&
      e.clientX <= rect.right + pad &&
      e.clientY >= rect.top - pad &&
      e.clientY <= rect.bottom + pad;
    if (!inside) cancelHold();
  });

  btn.addEventListener('pointerup', (e) => {
    if (activePointerId === e.pointerId) cancelHold();
  });
  btn.addEventListener('pointercancel', (e) => {
    if (activePointerId === e.pointerId) cancelHold();
  });
  btn.addEventListener('lostpointercapture', () => {
    if (timerId !== null) cancelHold();
  });

  btn.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat || activeKey !== null || locked || btn.disabled) return;
    activeKey = e.key;
    startHold();
  });
  btn.addEventListener('keyup', (e) => {
    if (e.key === activeKey) cancelHold();
  });
  btn.addEventListener('blur', cancelHold);

  // Prevent regular clicks from bypassing hold
  btn.addEventListener('click', (e) => {
    e.preventDefault();
  });
}

export function openHoldConfirmModal({
  title = 'Confirm Action',
  description = 'This action cannot be undone.',
  detailHtml = '',
  confirmLabel = 'Hold to Delete',
  holdingLabel = 'Keep Holding...',
  loadingText = 'Deleting...',
  successText = 'Done',
  durationMs = 1500,
  onConfirm,
}) {
  let busy = false;
  openModal(
    title,
    `
      <p style="margin:0 0 0.75rem;color:var(--boond-ink);font-size:0.95rem">${escapeHtml(description)}</p>
      ${detailHtml ? `<div style="padding:0.75rem 0.9rem;border-radius:10px;background:var(--status-danger-bg);border:1px solid rgba(180,35,24,0.22);font-size:0.86rem;color:var(--status-danger);margin-bottom:0.65rem">${detailHtml}</div>` : ''}
      <div class="hold-confirm-actions">
        <button type="button" class="btn btn--ghost" id="hc-cancel-btn">Cancel</button>
        ${renderHoldConfirmButton({
          id: 'hc-confirm-btn',
          label: confirmLabel,
          holdingLabel,
          durationMs,
        })}
      </div>
      <p class="hold-confirm-hint">Press &amp; hold for ${(durationMs / 1000).toFixed(1)}s (mouse, touch, or Space/Enter). Release early to cancel.</p>
    `,
    {
      onBeforeClose: () => !busy,
      onMount: (root) => {
        root.querySelector('#hc-cancel-btn')?.addEventListener('click', () => {
          if (!busy) closeModal();
        });
        const holdBtn = root.querySelector('#hc-confirm-btn');
        bindHoldConfirm(
          holdBtn,
          async () => {
            busy = true;
            const cancelBtn = root.querySelector('#hc-cancel-btn');
            if (cancelBtn) cancelBtn.disabled = true;
            try {
              await onConfirm();
              busy = false;
              window.setTimeout(() => closeModal(), 420);
            } catch (err) {
              busy = false;
              if (cancelBtn) cancelBtn.disabled = false;
              throw err;
            }
          },
          { durationMs, loadingText, successText, errorText: 'Failed — Retry' }
        );
      },
    }
  );
}
