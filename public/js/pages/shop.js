import { state } from '../store.js';
import { api } from '../api.js';
import { escapeHtml } from '../utils.js';
import { renderProductCard } from '../components.js';
import { refreshReveals } from '../parallax.js';

export function renderShopPage(container, query = {}) {
  const initialCategory = query.category || '';
  const initialSearch = query.search || '';
  const initialSort = query.sort || 'featured';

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
          <div class="chip-group" id="shop-cats">
            <button type="button" class="chip ${!initialCategory ? 'is-active' : ''}" data-cat="">All (${state.products.length})</button>
            ${state.categories.map((c) => `
              <button type="button" class="chip ${initialCategory === c.slug ? 'is-active' : ''}" data-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>
            `).join('')}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center">
            <input type="search" id="shop-search" placeholder="Search editions..." value="${escapeHtml(initialSearch)}"
              style="padding:0.55rem 0.9rem;border-radius:999px;border:1.5px solid var(--boond-border-strong);background:#fff;min-width:190px" />
            <select id="shop-sort" style="padding:0.55rem 0.9rem;border-radius:999px;border:1.5px solid var(--boond-border-strong);background:#fff">
              <option value="featured" ${initialSort === 'featured' ? 'selected' : ''}>Sort: Featured</option>
              <option value="price_asc" ${initialSort === 'price_asc' ? 'selected' : ''}>Price: Low to High</option>
              <option value="price_desc" ${initialSort === 'price_desc' ? 'selected' : ''}>Price: High to Low</option>
              <option value="name" ${initialSort === 'name' ? 'selected' : ''}>Name: A–Z</option>
            </select>
          </div>
        </div>

        <div id="shop-grid" class="product-grid product-grid--home"></div>
      </div>
    </section>
  `;

  let currentCat = initialCategory;
  let currentSearch = initialSearch;
  let currentSort = initialSort;
  const grid = container.querySelector('#shop-grid');

  async function loadProducts() {
    const params = new URLSearchParams();
    if (currentCat) params.set('category', currentCat);
    if (currentSearch) params.set('search', currentSearch);
    if (currentSort) params.set('sort', currentSort);
    grid.innerHTML = '<p class="muted">Loading editions...</p>';
    try {
      const data = await api.get(`/api/products?${params.toString()}`);
      if (!data.products.length) {
        grid.innerHTML = `
          <div class="empty-state-box" style="grid-column:1/-1">
            <h3>No editions matched your search</h3>
            <p class="muted">Try clearing your filters to view all BOOND paper soap shapes.</p>
            <button type="button" class="btn btn--primary btn--sm" id="shop-reset-btn">Reset Filters</button>
          </div>
        `;
        grid.querySelector('#shop-reset-btn')?.addEventListener('click', () => {
          currentCat = ''; currentSearch = ''; currentSort = 'featured';
          container.querySelector('#shop-search').value = '';
          container.querySelector('#shop-sort').value = 'featured';
          container.querySelectorAll('#shop-cats .chip').forEach((b) => b.classList.toggle('is-active', !b.dataset.cat));
          loadProducts();
        });
        return;
      }
      grid.innerHTML = data.products.map(renderProductCard).join('');
      refreshReveals();
    } catch (err) {
      grid.innerHTML = `<div class="empty-state-box" style="grid-column:1/-1"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  container.querySelectorAll('#shop-cats .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCat = btn.dataset.cat || '';
      container.querySelectorAll('#shop-cats .chip').forEach((b) => b.classList.toggle('is-active', b === btn));
      loadProducts();
    });
  });

  let searchTimer = null;
  container.querySelector('#shop-search')?.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentSearch = e.target.value.trim();
      loadProducts();
    }, 200);
  });

  container.querySelector('#shop-sort')?.addEventListener('change', (e) => {
    currentSort = e.target.value;
    loadProducts();
  });

  loadProducts();
}
