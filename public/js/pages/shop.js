import { state } from '../store.js';
import { api } from '../api.js';
import { escapeHtml } from '../utils.js';
import { renderProductCard } from '../components.js';
import { refreshReveals } from '../parallax.js';
import {
  initPillTabs,
  updatePillTabs,
  productGridSkeletonHtml,
  withDelayedSkeleton,
  triggerHandoffEnter,
  hydrateProgressiveImages,
  renderOriginDropdownButton,
  bindOriginDropdownButton,
} from '../interactions.js';

const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured', triggerLabel: 'Sort: Featured' },
  { value: 'price_asc', label: 'Price: Low to High', triggerLabel: 'Sort: Low → High' },
  { value: 'price_desc', label: 'Price: High to Low', triggerLabel: 'Sort: High → Low' },
  { value: 'name', label: 'Name: A–Z', triggerLabel: 'Sort: A–Z' },
];

export function renderShopPage(container, query = {}) {
  const initialCategory = query.category || '';
  const initialSearch = query.search || '';
  const initialSort = SORT_OPTIONS.some((o) => o.value === query.sort) ? query.sort : 'featured';

  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow"><span class="eyebrow__dot"></span> All Editions</span>
        <h1>Shop BOOND Paper Soap</h1>
        <p class="muted" style="max-width:600px;margin:0">Pick your favourite pocket shape — every pack includes 50 ultra-thin sheets inside a protective case.</p>
      </div>
    </section>

    <section class="section section--cream">
      <div class="container">
        <div class="filter-bar">
          <div class="chip-group" id="shop-cats" role="tablist" aria-label="Filter by category">
            <button type="button" role="tab" aria-selected="${!initialCategory ? 'true' : 'false'}" class="chip ${!initialCategory ? 'is-active' : ''}" data-cat="">All (${state.products.length})</button>
            ${state.categories.map((c) => `
              <button type="button" role="tab" aria-selected="${initialCategory === c.slug ? 'true' : 'false'}" class="chip ${initialCategory === c.slug ? 'is-active' : ''}" data-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>
            `).join('')}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center">
            <div class="shop-search-wrap ${initialSearch ? 'has-value' : ''}" id="shop-search-wrap">
              <input type="search" id="shop-search" placeholder="Search editions..." enterkeyhint="search" value="${escapeHtml(initialSearch)}" aria-label="Search shop editions" />
              <button type="button" class="shop-search-clear" id="shop-search-clear" aria-label="Clear shop search">×</button>
            </div>
            ${renderOriginDropdownButton({ id: 'shop-sort-btn', label: 'Sort: Featured', ariaLabel: 'Sort products' })}
          </div>
        </div>

        <div id="shop-grid" class="product-grid product-grid--home"></div>
      </div>
    </section>
  `;

  let currentCat = initialCategory;
  let currentSearch = initialSearch;
  let currentSort = initialSort;
  let reqSeq = 0;

  const grid = container.querySelector('#shop-grid');
  const catsEl = container.querySelector('#shop-cats');
  const searchWrap = container.querySelector('#shop-search-wrap');
  const searchInput = container.querySelector('#shop-search');
  const sortBtn = container.querySelector('#shop-sort-btn');

  // 3. Sliding Pill Glide on Category Chips
  initPillTabs(catsEl, { itemSelector: '.chip', activeClass: 'is-active', keyboardNav: true });

  // 5. Origin-Aware Sort Menu
  const sortControl = bindOriginDropdownButton(sortBtn, {
    options: SORT_OPTIONS,
    getValue: () => currentSort,
    align: 'end',
    ariaLabel: 'Sort products',
    onChange: (val) => {
      currentSort = val;
      loadProducts();
    },
  });

  const syncCatSelection = (slug) => {
    container.querySelectorAll('#shop-cats .chip').forEach((b) => {
      const active = (b.dataset.cat || '') === slug;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    updatePillTabs(catsEl);
  };

  function paintProducts(products, { animateHandoff = false } = {}) {
    if (!products.length) {
      grid.innerHTML = `
        <div class="empty-state-box" style="grid-column:1/-1">
          <h3>No editions matched your search</h3>
          <p class="muted">Try clearing your filters to view all BOOND paper soap shapes.</p>
          <button type="button" class="btn btn--primary btn--sm" id="shop-reset-btn">Reset Filters</button>
        </div>
      `;
      if (animateHandoff) triggerHandoffEnter(grid);
      grid.querySelector('#shop-reset-btn')?.addEventListener('click', () => {
        currentCat = '';
        currentSearch = '';
        currentSort = 'featured';
        if (searchInput) searchInput.value = '';
        searchWrap?.classList.remove('has-value');
        sortControl?.syncLabel?.();
        syncCatSelection('');
        loadProducts();
      });
      return;
    }
    grid.innerHTML = products.map(renderProductCard).join('');
    hydrateProgressiveImages(grid);
    if (animateHandoff) triggerHandoffEnter(grid);
    refreshReveals();
  }

  async function loadProducts({ initial = false } = {}) {
    const seq = ++reqSeq;
    // Skip skeleton & network wait when default catalog is already cached in memory
    if (initial && state.loaded && !currentCat && !currentSearch && currentSort === 'featured' && state.products.length) {
      paintProducts(state.products, { animateHandoff: false });
      return;
    }

    const params = new URLSearchParams();
    if (currentCat) params.set('category', currentCat);
    if (currentSearch) params.set('search', currentSearch);
    if (currentSort) params.set('sort', currentSort);

    try {
      const { result, showedSkeleton } = await withDelayedSkeleton(
        grid,
        () => productGridSkeletonHtml(Math.min(6, Math.max(3, state.products.length || 3))),
        () => api.get(`/api/products?${params.toString()}`),
        { delayMs: 90, minShowMs: 180 }
      );
      if (seq !== reqSeq) return;
      paintProducts(result.products || [], { animateHandoff: showedSkeleton || !initial });
    } catch (err) {
      if (seq !== reqSeq) return;
      grid.innerHTML = `<div class="empty-state-box" style="grid-column:1/-1"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  container.querySelectorAll('#shop-cats .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCat = btn.dataset.cat || '';
      syncCatSelection(currentCat);
      loadProducts();
    });
  });

  let searchTimer = null;
  searchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    searchWrap?.classList.toggle('has-value', val.length > 0);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentSearch = val.trim();
      loadProducts();
    }, 190);
  });

  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault();
      searchInput.value = '';
      searchWrap?.classList.remove('has-value');
      currentSearch = '';
      loadProducts();
    }
  });

  container.querySelector('#shop-search-clear')?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    searchWrap?.classList.remove('has-value');
    currentSearch = '';
    searchInput.focus();
    loadProducts();
  });

  loadProducts({ initial: true });
}
