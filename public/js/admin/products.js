import { api } from '../api.js';
import { refreshStorefront } from '../store.js';
import { escapeHtml, formatINR, formatDate, toast, openModal, closeModal, tryCloseModal } from '../utils.js';
import {
  initPillTabs,
  updatePillTabs,
  renderToggleSwitch,
  bindToggleSwitches,
  openOriginMenu,
  runButtonProgress,
  openHoldConfirmModal,
  hydrateProgressiveImages,
} from '../interactions.js';

function slugifyLocal(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function generateSkuLocal(name) {
  const prefix = String(name || 'BND').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'BND';
  const rand = Math.random().toString(16).slice(2, 6).toUpperCase();
  return `BND-${prefix}-${rand}`;
}

const REASON_LABELS = {
  initial_stock: 'Opening Stock',
  restock: 'Restock',
  adjustment: 'Manual Adjustment',
  manual_deduction: 'Manual Deduction',
  stock_set: 'Stock Count Set',
  marked_out_of_stock: 'Marked Out of Stock',
  order_sale: 'Order Sold',
  order_cancel_restore: 'Order Cancelled (Restored)',
};

let currentFilter = 'all';
let currentSearch = '';

export async function renderProductsTab(host) {
  const [pRes, cRes] = await Promise.all([api.get('/api/admin/products'), api.get('/api/admin/categories')]);
  const allProducts = pRes.products || [];
  const categories = cRes.categories || [];

  const counts = {
    all: allProducts.filter((p) => !p.is_archived).length,
    active: allProducts.filter((p) => p.is_active && !p.is_archived).length,
    hidden: allProducts.filter((p) => !p.is_active && !p.is_archived).length,
    low: allProducts.filter((p) => !p.is_archived && p.stock > 0 && p.stock <= p.low_stock_threshold).length,
    out: allProducts.filter((p) => !p.is_archived && p.stock <= 0).length,
    archived: allProducts.filter((p) => p.is_archived).length,
  };

  function getFiltered() {
    const q = currentSearch.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (currentFilter === 'all' && p.is_archived) return false;
      if (currentFilter === 'active' && (!p.is_active || p.is_archived)) return false;
      if (currentFilter === 'hidden' && (p.is_active || p.is_archived)) return false;
      if (currentFilter === 'low' && (p.is_archived || p.stock <= 0 || p.stock > p.low_stock_threshold)) return false;
      if (currentFilter === 'out' && (p.is_archived || p.stock > 0)) return false;
      if (currentFilter === 'archived' && !p.is_archived) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.shape_style || '').toLowerCase().includes(q) ||
        (p.category_name || '').toLowerCase().includes(q)
      );
    });
  }

  function paintTable() {
    const rows = getFiltered();
    const wrap = host.querySelector('#pm-table-wrap');
    if (!rows.length) {
      wrap.innerHTML = `<p class="muted" style="margin:0;padding:1rem 0">No products match this filter.</p>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>SKU / Slug</th>
              <th>Category</th>
              <th>Price</th>
              <th>Stock</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((p) => {
              const hasSale = p.compare_at_price_inr > p.price_inr;
              const stockCls = p.stock <= 0 ? 'badge--Cancelled' : (p.stock <= p.low_stock_threshold ? 'badge--Pending' : 'badge--Delivered');
              const stockText = p.stock <= 0 ? 'Out of stock' : `${p.stock} (min ${p.low_stock_threshold})`;
              const statusBadge = p.is_archived
                ? '<span class="badge badge--Archived">Archived</span>'
                : (p.is_active ? '<span class="badge badge--Delivered">Active</span>' : '<span class="badge badge--Cancelled">Hidden</span>');
              return `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:0.75rem">
                      <div class="img-shell" style="width:46px;height:46px;border-radius:10px;flex-shrink:0">
                        <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="data-table__thumb" />
                      </div>
                      <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        ${p.tagline ? `<div style="font-size:0.76rem;color:var(--accent-dark);font-weight:600">${escapeHtml(p.tagline)}</div>` : ''}
                        <div class="muted" style="font-size:0.75rem">${escapeHtml(p.shape_style || '—')} • ${p.sheet_count} sheets${p.order_count > 0 ? ` • ${p.order_count} order item(s)` : ''}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <code>${escapeHtml(p.sku)}</code>
                    <div class="muted" style="font-size:0.74rem">/${escapeHtml(p.slug)}</div>
                  </td>
                  <td>${escapeHtml(p.category_name || '—')}</td>
                  <td>
                    <strong>${formatINR(p.price_inr)}</strong>
                    ${hasSale ? `<div class="muted" style="font-size:0.75rem"><span style="text-decoration:line-through">${formatINR(p.compare_at_price_inr)}</span> <strong style="color:var(--status-success)">${p.discount_percent ? `-${p.discount_percent}%` : ''}</strong></div>` : ''}
                  </td>
                  <td><span class="badge ${stockCls}">${escapeHtml(stockText)}</span></td>
                  <td>
                    ${p.is_featured && !p.is_archived ? '<span class="badge badge--Confirmed">Featured</span> ' : ''}
                    ${statusBadge}
                  </td>
                  <td>
                    <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center">
                      <button type="button" class="btn btn--ghost btn--sm" data-edit-prod="${p.id}">Edit</button>
                      <button type="button" class="btn btn--ghost btn--sm" data-stock-prod="${p.id}">Stock</button>
                      <button type="button" class="btn btn--ghost btn--sm" data-more-prod="${p.id}" aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${escapeHtml(p.name)}">More ▾</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    hydrateProgressiveImages(wrap);

    const openProductDeleteHold = (prod) => {
      const hasOrders = Number(prod.order_count || 0) > 0;
      openHoldConfirmModal({
        title: hasOrders ? `Archive "${prod.name}"` : `Delete "${prod.name}"`,
        description: hasOrders
          ? `This edition is linked to ${prod.order_count} existing order item(s). To protect order history, holding below safely archives and hides it from the public store.`
          : `This permanently deletes "${prod.name}" from your catalog and database. This action cannot be undone.`,
        detailHtml: `<strong>${escapeHtml(prod.name)}</strong> · SKU <code>${escapeHtml(prod.sku)}</code> · Stock: ${prod.stock}`,
        confirmLabel: hasOrders ? 'Hold to Archive' : 'Hold to Delete',
        holdingLabel: hasOrders ? 'Archiving...' : 'Deleting...',
        loadingText: hasOrders ? 'Archiving...' : 'Deleting...',
        successText: hasOrders ? 'Archived' : 'Deleted',
        durationMs: 1500,
        onConfirm: async () => {
          try {
            const url = `/api/admin/products/${prod.id}${hasOrders ? '?mode=archive' : ''}`;
            const res = await api.del(url);
            await refreshStorefront();
            toast(res.message || (res.archived ? 'Product archived safely.' : 'Product deleted.'), 'success');
            renderProductsTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    };

    wrap.querySelectorAll('[data-edit-prod]').forEach((b) =>
      b.addEventListener('click', () => handleOpenEdit(Number(b.dataset.editProd), categories, () => renderProductsTab(host)))
    );
    wrap.querySelectorAll('[data-stock-prod]').forEach((b) =>
      b.addEventListener('click', () => openStockModal(Number(b.dataset.stockProd), () => renderProductsTab(host)))
    );
    wrap.querySelectorAll('[data-more-prod]').forEach((b) =>
      b.addEventListener('click', () => {
        const prod = allProducts.find((x) => x.id === Number(b.dataset.moreProd));
        if (!prod) return;
        const hasOrders = Number(prod.order_count || 0) > 0;
        const items = [
          { label: 'Edit Details', onSelect: () => handleOpenEdit(prod.id, categories, () => renderProductsTab(host)) },
          { label: 'Manage Stock', onSelect: () => openStockModal(prod.id, () => renderProductsTab(host)) },
        ];
        if (prod.is_active && !prod.is_archived) {
          items.push({ label: 'View Live Page ↗', href: `/products/${encodeURIComponent(prod.slug)}`, external: true });
        }
        items.push({ type: 'separator' });
        if (prod.is_archived) {
          items.push({
            label: 'Restore to Active Catalog',
            onSelect: async () => {
              try {
                await api.post(`/api/admin/products/${prod.id}/restore`, {});
                await refreshStorefront();
                toast('Product restored to active catalog!', 'success');
                renderProductsTab(host);
              } catch (err) {
                toast(err.message, 'error');
              }
            },
          });
        } else {
          items.push({
            label: hasOrders ? 'Archive Product...' : 'Delete Permanently...',
            danger: true,
            onSelect: () => openProductDeleteHold(prod),
          });
        }
        openOriginMenu({
          trigger: b,
          align: 'end',
          ariaLabel: `Actions for ${prod.name}`,
          headerHtml: `<strong>${escapeHtml(prod.name)}</strong><span>${escapeHtml(prod.sku)}</span>`,
          items,
        });
      })
    );
  }

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Products (${counts.all})</h1>
        <p class="muted" style="margin:0;font-size:0.88rem">Full catalog editor, multi-image gallery, inventory history &amp; safe archiving.</p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <a href="/api/admin/export/products" class="btn btn--ghost btn--sm" download>↓ CSV</a>
        <button type="button" class="btn btn--ghost btn--sm" id="btn-manage-cats">Categories (${categories.length})</button>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-product">+ Add Product</button>
      </div>
    </div>

    <div class="admin-panel">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem">
        <div class="pm-status-chips" id="pm-status-chips" role="tablist" aria-label="Product status filter" style="margin:0">
          ${[
            ['all', `All (${counts.all})`],
            ['active', `Active (${counts.active})`],
            ['hidden', `Hidden (${counts.hidden})`],
            ['low', `Low Stock (${counts.low})`],
            ['out', `Out of Stock (${counts.out})`],
            ['archived', `Archived (${counts.archived})`],
          ].map(([key, label]) => `
            <button type="button" role="tab" aria-selected="${currentFilter === key}" class="pm-tab ${currentFilter === key ? 'is-active' : ''}" data-pm-filter="${key}">${label}</button>
          `).join('')}
        </div>
        <input type="search" id="pm-search" placeholder="Search name, SKU, shape..." value="${escapeHtml(currentSearch)}" style="padding:0.48rem 0.9rem;border:1.5px solid var(--boond-border-strong);border-radius:999px;min-width:210px" />
      </div>
      <div id="pm-table-wrap"></div>
    </div>
  `;

  const statusChipsEl = host.querySelector('#pm-status-chips');
  initPillTabs(statusChipsEl, { itemSelector: '.pm-tab', activeClass: 'is-active', keyboardNav: true });

  host.querySelector('#btn-add-product').addEventListener('click', () => openProductModal(null, categories, () => renderProductsTab(host)));
  host.querySelector('#btn-manage-cats').addEventListener('click', () => openCategoriesModal(categories, () => renderProductsTab(host)));
  host.querySelectorAll('[data-pm-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      currentFilter = btn.dataset.pmFilter;
      host.querySelectorAll('[data-pm-filter]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      updatePillTabs(statusChipsEl);
      paintTable();
    })
  );
  host.querySelector('#pm-search').addEventListener('input', (e) => {
    currentSearch = e.target.value;
    paintTable();
  });

  paintTable();
}

async function handleOpenEdit(productId, categories, onSaved) {
  try {
    toast('Loading fresh product details...', 'info');
    const res = await api.get(`/api/admin/products/${productId}`);
    if (!res.product) throw new Error('Product could not be loaded.');
    openProductModal(res.product, categories, onSaved);
  } catch (err) {
    toast(err.message || 'Failed to load product from database.', 'error');
  }
}

function openProductModal(product, categories, onSaved) {
  const isEdit = Boolean(product);
  let activePane = 'basic';
  let dirty = false;
  let saving = false;
  let modalRootRef = null;
  let allowDiscardOnce = false;

  // Working state for gallery, primary image, cutout, specs, variants
  const initGallery = Array.isArray(product?.gallery) && product.gallery.length
    ? [...product.gallery]
    : (product?.image_url ? [product.image_url] : []);
  let gallery = [...new Set(initGallery.filter(Boolean))];
  let primaryUrl = product?.image_url || gallery[0] || '';
  if (primaryUrl && !gallery.includes(primaryUrl)) gallery.unshift(primaryUrl);
  let cutoutUrl = product?.cutout_url || '';

  let specs = Array.isArray(product?.specifications) && product.specifications.length
    ? product.specifications.map((s) => ({ label: s.label || '', value: s.value || '' }))
    : [{ label: '', value: '' }];
  let variants = Array.isArray(product?.variants) && product.variants.length
    ? product.variants.map((v) => ({ label: v.label || '', price_inr: v.price_inr ?? product?.price_inr ?? 79 }))
    : [{ label: `Single Pack (${product?.sheet_count ?? 50} Sheets)`, price_inr: product?.price_inr ?? 79 }];

  const statusValue = product?.is_archived ? 'archived' : (product?.is_active === false ? 'hidden' : 'active');
  const markDirty = (root) => {
    dirty = true;
    const df = root.querySelector('#pm-dirty-flag');
    if (df) df.hidden = false;
  };

  openModal(
    isEdit ? `Edit Product — ${product.name}` : 'Add New Product',
    `
      <form id="prod-modal-form" novalidate>
        <div class="pm-tabs" role="tablist" aria-label="Product editor sections">
          <button type="button" role="tab" aria-selected="true" class="pm-tab is-active" data-pm-tab="basic">Basic Info</button>
          <button type="button" role="tab" aria-selected="false" class="pm-tab" data-pm-tab="pricing">Pricing &amp; Status</button>
          <button type="button" role="tab" aria-selected="false" class="pm-tab" data-pm-tab="images">Images (${gallery.length})</button>
          <button type="button" role="tab" aria-selected="false" class="pm-tab" data-pm-tab="inventory">Inventory</button>
          <button type="button" role="tab" aria-selected="false" class="pm-tab" data-pm-tab="details">Specs &amp; Packaging</button>
          <button type="button" role="tab" aria-selected="false" class="pm-tab" data-pm-tab="seo">SEO</button>
        </div>

        <div id="pm-form-alert" style="display:none;margin-bottom:0.9rem;padding:0.7rem 0.9rem;border-radius:8px;background:var(--status-danger-bg);color:var(--status-danger);font-size:0.86rem;font-weight:600"></div>

        <!-- PANE 1: BASIC INFO -->
        <div class="pm-pane is-active" data-pm-pane="basic">
          <div class="form-grid">
            <div class="field" data-field="name">
              <label for="pm-name">Product Name *</label>
              <input id="pm-name" name="name" required value="${escapeHtml(product?.name || '')}" placeholder="e.g. Cloud BOOND" />
              <span class="pm-error" data-err="name"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="pm-slug">Product Slug (URL)</label>
              <input id="pm-slug" name="slug" value="${escapeHtml(product?.slug || '')}" placeholder="auto-generated-from-name" />
              <span class="pm-error" data-err="slug"></span>
            </div>
            <div class="field" data-field="sku">
              <label for="pm-sku">SKU</label>
              <input id="pm-sku" name="sku" value="${escapeHtml(product?.sku || '')}" placeholder="Auto-generated if blank" style="text-transform:uppercase" />
              <span class="pm-error" data-err="sku"></span>
            </div>
            <div class="field" data-field="category_id">
              <label for="pm-cat">Category</label>
              <select id="pm-cat" name="category_id">
                <option value="">Uncategorized</option>
                ${categories.map((c) => `<option value="${c.id}" ${product?.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
              <span class="pm-error" data-err="category_id"></span>
            </div>
            <div class="field" data-field="shape_style">
              <label for="pm-shape">Product Shape</label>
              <input id="pm-shape" name="shape_style" value="${escapeHtml(product?.shape_style || '')}" placeholder="e.g. Gaming Controller" />
            </div>
            <div class="field" data-field="tagline">
              <label for="pm-tagline">Product Tagline</label>
              <input id="pm-tagline" name="tagline" value="${escapeHtml(product?.tagline || '')}" placeholder="e.g. Game On, Germs Gone!" />
            </div>
            <div class="field field--full" data-field="short_description">
              <label for="pm-short">Short Description *</label>
              <input id="pm-short" name="short_description" required value="${escapeHtml(product?.short_description || '')}" placeholder="1–2 crisp sentences for shop cards & listings" />
              <span class="pm-error" data-err="short_description"></span>
            </div>
            <div class="field field--full" data-field="description">
              <label for="pm-desc">Full Description</label>
              <textarea id="pm-desc" name="description" style="min-height:115px" placeholder="Full story and benefits shown on the product page...">${escapeHtml(product?.description || '')}</textarea>
              <span class="pm-error" data-err="description"></span>
            </div>
          </div>
        </div>

        <!-- PANE 2: PRICING & STATUS -->
        <div class="pm-pane" data-pm-pane="pricing">
          <div class="form-grid">
            <div class="field" data-field="price_inr">
              <label for="pm-price">Selling Price (₹ INR) *</label>
              <input id="pm-price" name="price_inr" type="number" step="0.01" min="0" required value="${product?.price_inr ?? 79}" />
              <span class="pm-error" data-err="price_inr"></span>
            </div>
            <div class="field" data-field="compare_at_price_inr">
              <label for="pm-mrp">Original Price / MRP (₹ INR)</label>
              <input id="pm-mrp" name="compare_at_price_inr" type="number" step="0.01" min="0" value="${product?.compare_at_price_inr ?? 0}" />
              <span class="pm-error" data-err="compare_at_price_inr"></span>
            </div>
            <div class="field" data-field="discount_percent">
              <label for="pm-disc">Discount Percentage (%)</label>
              <input id="pm-disc" name="discount_percent" type="number" step="0.1" min="0" max="99" value="${product?.discount_percent ?? 0}" />
              <span class="pm-error" data-err="discount_percent"></span>
            </div>
            <div class="field" data-field="sheet_count">
              <label for="pm-sheets">Qty per Package (Sheets) *</label>
              <input id="pm-sheets" name="sheet_count" type="number" min="1" required value="${product?.sheet_count ?? 50}" />
              <span class="pm-error" data-err="sheet_count"></span>
            </div>
            <div class="field" data-field="status">
              <label for="pm-status">Product Status</label>
              <select id="pm-status" name="status">
                <option value="active" ${statusValue === 'active' ? 'selected' : ''}>Active (Visible in Store)</option>
                <option value="hidden" ${statusValue === 'hidden' ? 'selected' : ''}>Hidden / Disabled</option>
                <option value="archived" ${statusValue === 'archived' ? 'selected' : ''}>Archived (Preserve Order History)</option>
              </select>
            </div>
            <div class="field" data-field="accent_color">
              <label for="pm-accent">Accent Colour</label>
              <div style="display:flex;gap:0.5rem;align-items:center">
                <input type="color" id="pm-accent-picker" value="${escapeHtml(product?.accent_color || '#168BD2')}" style="width:48px;height:40px;padding:2px;border:1.5px solid var(--boond-border-strong)" />
                <input id="pm-accent" name="accent_color" value="${escapeHtml(product?.accent_color || '#168BD2')}" />
              </div>
            </div>
            <div class="field field--full" style="padding-top:0.35rem">
              ${renderToggleSwitch({
                id: 'pm-feat',
                name: 'is_featured',
                checked: Boolean(product?.is_featured),
                label: 'Featured Product',
                description: 'Highlight on homepage & featured sort order.',
              })}
            </div>
          </div>
          <p class="muted" style="font-size:0.8rem;margin:0">Tip: Editing Original Price updates Discount % automatically. Editing Discount % updates Original Price automatically.</p>
        </div>

        <!-- PANE 3: MULTI-IMAGE GALLERY & CUTOUT -->
        <div class="pm-pane" data-pm-pane="images">
          <div style="display:flex;flex-wrap:wrap;gap:0.6rem;align-items:center;margin-bottom:0.6rem">
            <label class="btn btn--primary btn--sm" style="cursor:pointer">
              + Upload Images (Multi)
              <input type="file" id="pm-multi-upload" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
            </label>
            <button type="button" class="btn btn--ghost btn--sm" id="pm-open-media-picker">Media Library</button>
            <div style="display:flex;gap:0.4rem;flex:1;min-width:210px">
              <input type="text" id="pm-add-img-url" placeholder="Or paste image URL / /assets/..." style="flex:1;padding:0.45rem 0.7rem;border:1px solid var(--line-light-strong)" />
              <button type="button" class="btn btn--ghost btn--sm" id="pm-add-url-btn">Add URL</button>
            </div>
          </div>
          <div class="upload-progress" id="pm-upload-progress" style="display:none;margin-bottom:0.6rem">
            <div class="upload-progress__row">
              <span id="pm-up-label">Uploading...</span>
              <strong id="pm-up-pct">0%</strong>
            </div>
            <div class="upload-progress__track"><div class="upload-progress__fill" id="pm-up-fill"></div></div>
          </div>
          <div id="pm-media-picker" style="display:none;padding:0.75rem;margin-bottom:0.7rem;border:1px solid var(--line-light-strong);border-radius:12px;background:var(--bg-warm-2)"></div>
          <p class="muted" style="font-size:0.76rem;margin:0 0 0.45rem">Drag cards or use ← / → arrows to reorder gallery images. Position #1 is the primary card image.</p>
          <span class="pm-error" id="pm-img-err"></span>
          <div id="pm-gallery-grid" class="pm-gallery-grid"></div>

          <div style="border-top:1px solid var(--line-light);padding-top:0.9rem;margin-top:0.6rem">
            <label style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--ink-dark);display:block;margin-bottom:0.45rem">
              Editorial Cutout PNG (Optional — transparent product cutout for Hero &amp; Collections)
            </label>
            <div class="upload-zone">
              <img id="pm-cutout-prev" src="${escapeHtml(cutoutUrl || primaryUrl || '/assets/brand/product-collection.webp')}" alt="Cutout preview" style="object-fit:contain;background:#F4F29B" />
              <div style="flex:1;min-width:190px;display:flex;flex-direction:column;gap:0.4rem">
                <input id="pm-cutout-url" name="cutout_url" value="${escapeHtml(cutoutUrl)}" placeholder="/assets/products/...-cut.png (leave blank to use primary image)" />
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap">
                  <label class="btn btn--ghost btn--sm" style="cursor:pointer">
                    Upload Cutout
                    <input type="file" id="pm-cutout-file" accept="image/png,image/webp,image/jpeg,image/gif" hidden />
                  </label>
                  <button type="button" class="btn btn--danger btn--sm" id="pm-cutout-clear">Clear Cutout</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- PANE 4: INVENTORY -->
        <div class="pm-pane" data-pm-pane="inventory">
          <div class="form-grid">
            <div class="field" data-field="stock">
              <label for="pm-stock">Stock Quantity *</label>
              <input id="pm-stock" name="stock" type="number" min="0" step="1" required value="${product?.stock ?? 50}" />
              <span class="pm-error" data-err="stock"></span>
            </div>
            <div class="field" data-field="low_stock_threshold">
              <label for="pm-low-stock">Low-Stock Threshold</label>
              <input id="pm-low-stock" name="low_stock_threshold" type="number" min="0" step="1" value="${product?.low_stock_threshold ?? 15}" />
              <span class="pm-error" data-err="low_stock_threshold"></span>
            </div>
            ${isEdit ? `
              <div class="field field--full">
                <label for="pm-stock-note">Stock Change Reason (logged if stock changes)</label>
                <input id="pm-stock-note" name="stock_note" placeholder="e.g. Received fresh batch of 100 packs" />
              </div>
            ` : ''}
          </div>
          <div style="display:flex;gap:0.55rem;flex-wrap:wrap;margin-top:0.25rem">
            <button type="button" class="btn btn--ghost btn--sm" id="pm-quick-oos">Set Out of Stock (0)</button>
            <button type="button" class="btn btn--ghost btn--sm" id="pm-quick-plus50">Quick Restock (+50)</button>
          </div>
          ${isEdit ? `<p class="muted" style="font-size:0.82rem;margin-top:0.9rem">Need full audit history? Use the <strong>Stock</strong> button in the Products table.</p>` : ''}
        </div>

        <!-- PANE 5: SPECS, VARIANTS & PACKAGING -->
        <div class="pm-pane" data-pm-pane="details">
          <div class="form-grid">
            <div class="field">
              <label for="pm-weight">Approx. Weight (grams)</label>
              <input id="pm-weight" name="weight_grams" type="number" step="0.1" min="0" value="${product?.weight_grams ?? 22}" />
            </div>
            <div class="field">
              <label for="pm-dims">Dimensions</label>
              <input id="pm-dims" name="dimensions" value="${escapeHtml(product?.dimensions || '')}" placeholder="e.g. 7.4 × 5.2 × 0.8 cm" />
            </div>
            <div class="field field--full">
              <label for="pm-pkg">Packaging Information</label>
              <textarea id="pm-pkg" name="packaging_info" style="min-height:70px">${escapeHtml(product?.packaging_info || '')}</textarea>
            </div>
            <div class="field field--full">
              <label for="pm-usage">Usage &amp; Care Notes</label>
              <textarea id="pm-usage" name="usage_notes" style="min-height:70px">${escapeHtml(product?.usage_notes || '')}</textarea>
            </div>
          </div>

          <div style="margin:0.8rem 0 1.2rem">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem">
              <strong style="font-size:0.78rem;text-transform:uppercase;color:var(--ink-dark)">Product Specifications</strong>
              <button type="button" class="btn btn--ghost btn--sm" id="pm-add-spec">+ Add Spec</button>
            </div>
            <div id="pm-specs-list"></div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem">
              <strong style="font-size:0.78rem;text-transform:uppercase;color:var(--ink-dark)">Pack Variants (Label &amp; ₹ Price)</strong>
              <button type="button" class="btn btn--ghost btn--sm" id="pm-add-var">+ Add Variant</button>
            </div>
            <div id="pm-vars-list"></div>
          </div>
        </div>

        <!-- PANE 6: SEO -->
        <div class="pm-pane" data-pm-pane="seo">
          <div class="field" data-field="seo_title">
            <label for="pm-seo-title">SEO Title <span class="muted" id="pm-seo-title-cnt">(0 / 60 recommended)</span></label>
            <input id="pm-seo-title" name="seo_title" maxlength="160" value="${escapeHtml(product?.seo_title || '')}" placeholder="Leave blank for auto-generated title" />
            <span class="pm-error" data-err="seo_title"></span>
          </div>
          <div class="field" data-field="seo_description">
            <label for="pm-seo-desc">SEO Meta Description <span class="muted" id="pm-seo-desc-cnt">(0 / 160 recommended)</span></label>
            <textarea id="pm-seo-desc" name="seo_description" maxlength="320" style="min-height:95px" placeholder="Search snippet shown on Google &amp; social shares...">${escapeHtml(product?.seo_description || '')}</textarea>
            <span class="pm-error" data-err="seo_description"></span>
          </div>
        </div>

        <div class="pm-footer">
          <span id="pm-dirty-flag" class="pm-dirty-flag" hidden>● Unsaved changes</span>
          <div id="pm-discard-bar" style="display:none;width:100%;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.65rem;padding:0.65rem 0.85rem;border-radius:10px;background:var(--status-warn-bg);border:1px solid rgba(196,101,20,0.3);font-size:0.83rem">
            <strong>Discard unsaved changes and close?</strong>
            <div style="display:flex;gap:0.5rem">
              <button type="button" class="btn btn--ghost btn--sm" id="pm-keep-editing">Keep Editing</button>
              <button type="button" class="btn btn--danger btn--sm" id="pm-confirm-discard">Discard Changes</button>
            </div>
          </div>
          <div style="display:flex;gap:0.65rem;margin-left:auto">
            <button type="button" class="btn btn--ghost" id="pm-cancel-btn">Cancel</button>
            <button type="submit" class="btn btn--primary" id="pm-save-btn">
              <span id="pm-save-text">${isEdit ? 'Save Changes' : 'Create Product'}</span>
            </button>
          </div>
        </div>
      </form>
    `,
    {
      wide: true,
      onBeforeClose: () => {
        if (saving) return false;
        if (dirty && !allowDiscardOnce) {
          const bar = modalRootRef?.querySelector('#pm-discard-bar');
          if (bar) {
            bar.style.display = 'flex';
            bar.scrollIntoView({ block: 'nearest' });
          }
          return false;
        }
        allowDiscardOnce = false;
        return true;
      },
      onMount: (root) => {
        modalRootRef = root;
        const form = root.querySelector('#prod-modal-form');
        const alertBox = root.querySelector('#pm-form-alert');
        const saveBtn = root.querySelector('#pm-save-btn');
        const pmTabsEl = root.querySelector('.pm-tabs');

        root.querySelector('#pm-keep-editing')?.addEventListener('click', () => {
          const bar = root.querySelector('#pm-discard-bar');
          if (bar) bar.style.display = 'none';
        });
        root.querySelector('#pm-confirm-discard')?.addEventListener('click', () => {
          allowDiscardOnce = true;
          dirty = false;
          closeModal();
        });

        bindToggleSwitches(root);
        initPillTabs(pmTabsEl, { itemSelector: '.pm-tab', activeClass: 'is-active', keyboardNav: true });

        const switchPane = (name) => {
          activePane = name;
          root.querySelectorAll('[data-pm-tab]').forEach((t) => {
            const active = t.dataset.pmTab === name;
            t.classList.toggle('is-active', active);
            t.setAttribute('aria-selected', active ? 'true' : 'false');
          });
          root.querySelectorAll('[data-pm-pane]').forEach((p) => p.classList.toggle('is-active', p.dataset.pmPane === name));
          updatePillTabs(pmTabsEl);
        };
        root.querySelectorAll('[data-pm-tab]').forEach((btn) =>
          btn.addEventListener('click', () => switchPane(btn.dataset.pmTab))
        );

        // Auto-generate slug & SKU when creating a new product (stops if admin edits manually)
        let slugTouched = isEdit;
        let skuTouched = isEdit;
        const nameInput = root.querySelector('#pm-name');
        const slugInput = root.querySelector('#pm-slug');
        const skuInput = root.querySelector('#pm-sku');
        slugInput.addEventListener('input', () => { slugTouched = true; });
        skuInput.addEventListener('input', () => { skuTouched = true; });
        nameInput.addEventListener('input', () => {
          if (!slugTouched) slugInput.value = slugifyLocal(nameInput.value);
          if (!skuTouched && nameInput.value.trim().length >= 3) skuInput.value = generateSkuLocal(nameInput.value);
        });

        // Accent color picker sync
        const picker = root.querySelector('#pm-accent-picker');
        const accentTxt = root.querySelector('#pm-accent');
        picker.addEventListener('input', () => { accentTxt.value = picker.value; markDirty(root); });
        accentTxt.addEventListener('input', () => {
          if (/^#[0-9a-f]{6}$/i.test(accentTxt.value.trim())) picker.value = accentTxt.value.trim();
        });

        // Bidirectional Price <-> Original Price (MRP) <-> Discount %
        const priceEl = root.querySelector('#pm-price');
        const mrpEl = root.querySelector('#pm-mrp');
        const discEl = root.querySelector('#pm-disc');
        const syncDiscFromMrp = () => {
          const p = Number(priceEl.value || 0);
          const m = Number(mrpEl.value || 0);
          discEl.value = m > p && m > 0 ? String(Math.round(((m - p) / m) * 1000) / 10) : '0';
        };
        mrpEl.addEventListener('input', syncDiscFromMrp);
        priceEl.addEventListener('input', () => {
          const m = Number(mrpEl.value || 0);
          if (m > 0) syncDiscFromMrp();
        });
        discEl.addEventListener('input', () => {
          const p = Number(priceEl.value || 0);
          const d = Number(discEl.value || 0);
          if (p > 0 && d > 0 && d < 99) {
            mrpEl.value = String(Math.round((p / (1 - d / 100)) * 100) / 100);
          } else if (d === 0) {
            mrpEl.value = '0';
          }
        });

        // Quick inventory buttons
        root.querySelector('#pm-quick-oos').addEventListener('click', () => {
          root.querySelector('#pm-stock').value = '0';
          markDirty(root);
        });
        root.querySelector('#pm-quick-plus50').addEventListener('click', () => {
          const stEl = root.querySelector('#pm-stock');
          stEl.value = String(Math.max(0, Number(stEl.value || 0)) + 50);
          markDirty(root);
        });

        // SEO counters
        const updateSeoCounts = () => {
          const tLen = (root.querySelector('#pm-seo-title').value || '').length;
          const dLen = (root.querySelector('#pm-seo-desc').value || '').length;
          root.querySelector('#pm-seo-title-cnt').textContent = `(${tLen} / 60 recommended)`;
          root.querySelector('#pm-seo-desc-cnt').textContent = `(${dLen} / 160 recommended)`;
        };
        root.querySelector('#pm-seo-title').addEventListener('input', updateSeoCounts);
        root.querySelector('#pm-seo-desc').addEventListener('input', updateSeoCounts);
        updateSeoCounts();

        // Gallery manager renderer (drag-and-drop + arrow buttons + XHR progress)
        const upProg = root.querySelector('#pm-upload-progress');
        const upLabel = root.querySelector('#pm-up-label');
        const upPct = root.querySelector('#pm-up-pct');
        const upFill = root.querySelector('#pm-up-fill');
        const showUpProgress = (label, pct) => {
          if (!upProg) return;
          upProg.style.display = 'flex';
          if (upLabel) upLabel.textContent = label;
          if (upPct) upPct.textContent = `${pct}%`;
          if (upFill) upFill.style.transform = `scaleX(${Math.max(0, Math.min(100, pct)) / 100})`;
        };
        const hideUpProgress = () => {
          window.setTimeout(() => { if (upProg) upProg.style.display = 'none'; }, 500);
        };

        const moveGalleryItem = (fromIdx, toIdx) => {
          if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= gallery.length || toIdx >= gallery.length) return;
          const [moved] = gallery.splice(fromIdx, 1);
          gallery.splice(toIdx, 0, moved);
          primaryUrl = gallery[0] || '';
          markDirty(root);
          renderGallery();
        };

        const updateImagesTabLabel = () => {
          const tab = root.querySelector('[data-pm-tab="images"]');
          if (tab) {
            tab.textContent = `Images (${gallery.length})`;
            updatePillTabs(pmTabsEl, { scrollIntoView: false });
          }
        };

        let dragFromIdx = -1;
        const renderGallery = () => {
          updateImagesTabLabel();
          const grid = root.querySelector('#pm-gallery-grid');
          if (!gallery.length) {
            grid.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:0">No images added yet. Upload one or more images above.</p>';
            return;
          }
          primaryUrl = gallery[0] || '';
          grid.innerHTML = gallery.map((url, idx) => {
            const isPrimary = idx === 0;
            return `
              <div class="pm-img-card ${isPrimary ? 'is-primary' : ''}" draggable="true" data-img-idx="${idx}">
                <div class="pm-img-card__thumb">
                  <img src="${escapeHtml(url)}" alt="Product preview ${idx + 1}" />
                  ${isPrimary ? '<span class="pm-img-card__tag">Primary</span>' : ''}
                  <span class="pm-img-card__order">#${idx + 1}</span>
                </div>
                <div class="pm-img-card__actions">
                  <button type="button" data-img-left="${idx}" aria-label="Move image left" ${idx === 0 ? 'disabled' : ''}>←</button>
                  <button type="button" data-img-right="${idx}" aria-label="Move image right" ${idx === gallery.length - 1 ? 'disabled' : ''}>→</button>
                  <button type="button" data-img-primary="${idx}" ${isPrimary ? 'disabled' : ''}>${isPrimary ? '★ Main' : 'Set Main'}</button>
                  <label>
                    Replace
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-img-replace="${idx}" hidden />
                  </label>
                  <button type="button" class="is-danger" style="grid-column:1/-1" data-img-remove="${idx}">Remove</button>
                </div>
              </div>
            `;
          }).join('');

          grid.querySelectorAll('.pm-img-card').forEach((card) => {
            const idx = Number(card.dataset.imgIdx);
            card.addEventListener('dragstart', (e) => {
              dragFromIdx = idx;
              card.classList.add('is-dragging');
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
              }
            });
            card.addEventListener('dragend', () => {
              dragFromIdx = -1;
              grid.querySelectorAll('.pm-img-card').forEach((c) => c.classList.remove('is-dragging', 'is-drag-over'));
            });
            card.addEventListener('dragover', (e) => {
              e.preventDefault();
              if (dragFromIdx !== -1 && dragFromIdx !== idx) card.classList.add('is-drag-over');
            });
            card.addEventListener('dragleave', () => card.classList.remove('is-drag-over'));
            card.addEventListener('drop', (e) => {
              e.preventDefault();
              card.classList.remove('is-drag-over');
              const from = dragFromIdx !== -1 ? dragFromIdx : Number(e.dataTransfer?.getData('text/plain'));
              if (Number.isInteger(from) && from !== idx) moveGalleryItem(from, idx);
            });
          });

          grid.querySelectorAll('[data-img-left]').forEach((b) =>
            b.addEventListener('click', () => moveGalleryItem(Number(b.dataset.imgLeft), Number(b.dataset.imgLeft) - 1))
          );
          grid.querySelectorAll('[data-img-right]').forEach((b) =>
            b.addEventListener('click', () => moveGalleryItem(Number(b.dataset.imgRight), Number(b.dataset.imgRight) + 1))
          );
          grid.querySelectorAll('[data-img-primary]').forEach((b) =>
            b.addEventListener('click', () => moveGalleryItem(Number(b.dataset.imgPrimary), 0))
          );
          grid.querySelectorAll('[data-img-remove]').forEach((b) =>
            b.addEventListener('click', () => {
              gallery.splice(Number(b.dataset.imgRemove), 1);
              primaryUrl = gallery[0] || '';
              markDirty(root);
              renderGallery();
            })
          );
          grid.querySelectorAll('[data-img-replace]').forEach((inp) =>
            inp.addEventListener('change', async () => {
              const file = inp.files?.[0];
              if (!file) return;
              const idx = Number(inp.dataset.imgReplace);
              const errEl = root.querySelector('#pm-img-err');
              errEl.textContent = '';
              try {
                const old = gallery[idx];
                const up = await api.replaceImage(file, old, {
                  folder: 'products',
                  onProgress: (pct) => showUpProgress(`Replacing image #${idx + 1}: ${file.name}`, pct),
                });
                gallery[idx] = up.url;
                primaryUrl = gallery[0] || '';
                markDirty(root);
                renderGallery();
                toast('Image replaced! Click Save Changes to persist.', 'success');
              } catch (err) {
                errEl.textContent = err.message;
                toast(err.message, 'error');
              } finally {
                hideUpProgress();
              }
            })
          );
        };
        renderGallery();

        root.querySelector('#pm-multi-upload').addEventListener('change', async (e) => {
          const files = [...(e.target.files || [])];
          if (!files.length) return;
          const errEl = root.querySelector('#pm-img-err');
          errEl.textContent = '';
          try {
            for (let i = 0; i < files.length; i++) {
              const f = files[i];
              const up = await api.uploadImage(f, {
                folder: 'products',
                onProgress: (pct) => showUpProgress(`Uploading ${i + 1}/${files.length}: ${f.name}`, pct),
              });
              gallery.push(up.url);
              if (!primaryUrl) primaryUrl = up.url;
            }
            markDirty(root);
            renderGallery();
            toast(`Uploaded ${files.length} image(s)! Click Save Changes to persist.`, 'success');
          } catch (err) {
            errEl.textContent = err.message;
            toast(err.message, 'error');
          } finally {
            hideUpProgress();
          }
          e.target.value = '';
        });

        root.querySelector('#pm-open-media-picker')?.addEventListener('click', async () => {
          const picker = root.querySelector('#pm-media-picker');
          if (!picker) return;
          if (picker.style.display === 'block') {
            picker.style.display = 'none';
            return;
          }
          picker.style.display = 'block';
          picker.innerHTML = '<p class="muted" style="margin:0;font-size:0.8rem">Loading Media Library...</p>';
          try {
            const res = await api.get('/api/admin/media');
            const assets = res.assets || [];
            if (!assets.length) {
              picker.innerHTML = '<p class="muted" style="margin:0;font-size:0.8rem">No uploaded media assets yet.</p>';
              return;
            }
            picker.innerHTML = `
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem">
                <strong style="font-size:0.78rem">Select uploaded image to add</strong>
                <button type="button" class="btn btn--ghost btn--sm" id="pm-close-picker">Close</button>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:0.45rem;max-height:190px;overflow-y:auto">
                ${assets.map((a) => `
                  <button type="button" data-pick-media="${escapeHtml(a.url)}" style="padding:0;border:1px solid var(--line-light-strong);border-radius:8px;overflow:hidden;aspect-ratio:1/1;background:#fff;cursor:pointer" title="${escapeHtml(a.original_name || a.url)}">
                    <img src="${escapeHtml(a.url)}" alt="${escapeHtml(a.original_name || 'Media')}" style="width:100%;height:100%;object-fit:cover" />
                  </button>
                `).join('')}
              </div>
            `;
            picker.querySelector('#pm-close-picker')?.addEventListener('click', () => { picker.style.display = 'none'; });
            picker.querySelectorAll('[data-pick-media]').forEach((btn) =>
              btn.addEventListener('click', () => {
                const url = btn.dataset.pickMedia;
                if (!gallery.includes(url)) {
                  gallery.push(url);
                  if (!primaryUrl) primaryUrl = url;
                  markDirty(root);
                  renderGallery();
                  toast('Image added from Media Library.', 'success');
                } else {
                  toast('Image is already in this product gallery.', 'info');
                }
              })
            );
          } catch (err) {
            picker.innerHTML = `<p style="color:var(--status-danger);margin:0;font-size:0.8rem">${escapeHtml(err.message)}</p>`;
          }
        });

        root.querySelector('#pm-add-url-btn').addEventListener('click', () => {
          const inp = root.querySelector('#pm-add-img-url');
          const url = inp.value.trim();
          const errEl = root.querySelector('#pm-img-err');
          if (!url || (!url.startsWith('/') && !/^https?:\/\//i.test(url))) {
            errEl.textContent = 'Enter a valid image path (/assets/...) or http(s) URL.';
            return;
          }
          errEl.textContent = '';
          if (!gallery.includes(url)) gallery.push(url);
          if (!primaryUrl) primaryUrl = url;
          inp.value = '';
          markDirty(root);
          renderGallery();
        });

        // Cutout upload / clear
        const cutoutInput = root.querySelector('#pm-cutout-url');
        const cutoutPrev = root.querySelector('#pm-cutout-prev');
        cutoutInput.addEventListener('input', () => {
          cutoutUrl = cutoutInput.value.trim();
          cutoutPrev.src = cutoutUrl || primaryUrl || '/assets/brand/product-collection.webp';
        });
        root.querySelector('#pm-cutout-file').addEventListener('change', async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const up = await api.uploadImage(file, {
              folder: 'products',
              onProgress: (pct) => showUpProgress(`Uploading cutout: ${file.name}`, pct),
            });
            cutoutUrl = up.url;
            cutoutInput.value = up.url;
            cutoutPrev.src = up.url;
            markDirty(root);
            toast('Cutout uploaded! Click Save Changes to persist.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            hideUpProgress();
          }
        });
        root.querySelector('#pm-cutout-clear').addEventListener('click', () => {
          cutoutUrl = '';
          cutoutInput.value = '';
          cutoutPrev.src = primaryUrl || '/assets/brand/product-collection.webp';
          markDirty(root);
        });

        // Dynamic specs list
        const renderSpecs = () => {
          const hostEl = root.querySelector('#pm-specs-list');
          hostEl.innerHTML = specs.map((sp, i) => `
            <div class="pm-dyn-row">
              <input placeholder="Label (e.g. Fragrance)" value="${escapeHtml(sp.label)}" data-spec-label="${i}" style="padding:0.5rem 0.7rem;border:1px solid var(--boond-border-strong)" />
              <input placeholder="Value (e.g. Cool Aqua)" value="${escapeHtml(sp.value)}" data-spec-val="${i}" style="padding:0.5rem 0.7rem;border:1px solid var(--boond-border-strong)" />
              <button type="button" class="icon-btn" data-spec-del="${i}" aria-label="Remove spec" style="color:var(--status-danger)">×</button>
            </div>
          `).join('');
          hostEl.querySelectorAll('[data-spec-label]').forEach((inp) => inp.addEventListener('input', () => { specs[Number(inp.dataset.specLabel)].label = inp.value; markDirty(root); }));
          hostEl.querySelectorAll('[data-spec-val]').forEach((inp) => inp.addEventListener('input', () => { specs[Number(inp.dataset.specVal)].value = inp.value; markDirty(root); }));
          hostEl.querySelectorAll('[data-spec-del]').forEach((b) => b.addEventListener('click', () => { specs.splice(Number(b.dataset.specDel), 1); markDirty(root); renderSpecs(); }));
        };
        renderSpecs();
        root.querySelector('#pm-add-spec').addEventListener('click', () => { specs.push({ label: '', value: '' }); markDirty(root); renderSpecs(); });

        // Dynamic variants list
        const renderVariants = () => {
          const hostEl = root.querySelector('#pm-vars-list');
          hostEl.innerHTML = variants.map((v, i) => `
            <div class="pm-dyn-row">
              <input placeholder="Variant label (e.g. Duo Pack)" value="${escapeHtml(v.label)}" data-var-label="${i}" style="padding:0.5rem 0.7rem;border:1px solid var(--boond-border-strong)" />
              <input type="number" step="0.01" min="0" placeholder="Price ₹" value="${escapeHtml(v.price_inr)}" data-var-price="${i}" style="padding:0.5rem 0.7rem;border:1px solid var(--boond-border-strong)" />
              <button type="button" class="icon-btn" data-var-del="${i}" aria-label="Remove variant" style="color:var(--status-danger)">×</button>
            </div>
          `).join('');
          hostEl.querySelectorAll('[data-var-label]').forEach((inp) => inp.addEventListener('input', () => { variants[Number(inp.dataset.varLabel)].label = inp.value; markDirty(root); }));
          hostEl.querySelectorAll('[data-var-price]').forEach((inp) => inp.addEventListener('input', () => { variants[Number(inp.dataset.varPrice)].price_inr = inp.value; markDirty(root); }));
          hostEl.querySelectorAll('[data-var-del]').forEach((b) => b.addEventListener('click', () => { variants.splice(Number(b.dataset.varDel), 1); markDirty(root); renderVariants(); }));
        };
        renderVariants();
        root.querySelector('#pm-add-var').addEventListener('click', () => { variants.push({ label: '', price_inr: Number(priceEl.value || 79) }); markDirty(root); renderVariants(); });

        // Track dirty state across regular inputs
        form.addEventListener('input', () => markDirty(root));
        form.addEventListener('change', () => markDirty(root));

        // Cancel button with unsaved-changes guard
        root.querySelector('#pm-cancel-btn').addEventListener('click', () => tryCloseModal());

        const clearErrors = () => {
          alertBox.style.display = 'none';
          alertBox.textContent = '';
          root.querySelectorAll('.field.has-error').forEach((f) => f.classList.remove('has-error'));
          root.querySelectorAll('[data-err]').forEach((s) => { s.textContent = ''; });
        };

        const showFieldErrors = (fields) => {
          const tabMap = {
            name: 'basic', slug: 'basic', sku: 'basic', category_id: 'basic', short_description: 'basic', description: 'basic',
            price_inr: 'pricing', compare_at_price_inr: 'pricing', discount_percent: 'pricing', sheet_count: 'pricing',
            stock: 'inventory', low_stock_threshold: 'inventory',
            seo_title: 'seo', seo_description: 'seo',
          };
          let firstTab = null;
          for (const [key, msg] of Object.entries(fields)) {
            const wrap = root.querySelector(`[data-field="${key}"]`);
            const err = root.querySelector(`[data-err="${key}"]`);
            if (wrap) wrap.classList.add('has-error');
            if (err) err.textContent = msg;
            if (!firstTab && tabMap[key]) firstTab = tabMap[key];
          }
          if (firstTab && firstTab !== activePane) switchPane(firstTab);
        };

        // Submit handler with full validation, loading spinner & persistence
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (saving) return;
          clearErrors();

          const f = e.target;
          const clientErrors = {};
          if (!f.name.value.trim() || f.name.value.trim().length < 2) clientErrors.name = 'Product name must be at least 2 characters.';
          if (!f.short_description.value.trim()) clientErrors.short_description = 'Short description is required.';
          const pNum = Number(f.price_inr.value);
          if (!Number.isFinite(pNum) || pNum < 0) clientErrors.price_inr = 'Enter a valid non-negative price.';
          const stNum = Number(f.stock.value);
          if (!Number.isInteger(stNum) || stNum < 0) clientErrors.stock = 'Stock must be a whole number (0 or higher).';
          const shNum = Number(f.sheet_count.value);
          if (!Number.isInteger(shNum) || shNum < 1) clientErrors.sheet_count = 'Quantity per package must be at least 1.';

          if (Object.keys(clientErrors).length > 0) {
            showFieldErrors(clientErrors);
            alertBox.textContent = Object.values(clientErrors)[0];
            alertBox.style.display = 'block';
            return;
          }

          const finalGallery = [...gallery];
          const chosenPrimary = primaryUrl || finalGallery[0] || '/assets/brand/product-collection.webp';
          const orderedGallery = [chosenPrimary, ...finalGallery.filter((u) => u !== chosenPrimary)];
          const statusVal = f.status.value;

          const payload = {
            name: f.name.value.trim(),
            slug: f.slug.value.trim(),
            sku: f.sku.value.trim().toUpperCase(),
            category_id: f.category_id.value ? Number(f.category_id.value) : null,
            shape_style: f.shape_style.value.trim(),
            tagline: f.tagline.value.trim(),
            short_description: f.short_description.value.trim(),
            description: f.description.value.trim(),
            price_inr: pNum,
            compare_at_price_inr: f.compare_at_price_inr.value === '' ? 0 : Number(f.compare_at_price_inr.value),
            discount_percent: f.discount_percent.value === '' ? 0 : Number(f.discount_percent.value),
            sheet_count: shNum,
            stock: stNum,
            low_stock_threshold: f.low_stock_threshold.value === '' ? 15 : Number(f.low_stock_threshold.value),
            stock_note: f.stock_note?.value?.trim() || '',
            weight_grams: f.weight_grams.value === '' ? 22 : Number(f.weight_grams.value),
            dimensions: f.dimensions.value.trim(),
            packaging_info: f.packaging_info.value.trim(),
            usage_notes: f.usage_notes.value.trim(),
            accent_color: f.accent_color.value.trim() || '#168BD2',
            image_url: chosenPrimary,
            cutout_url: f.cutout_url.value.trim(),
            gallery: orderedGallery,
            specifications: specs.filter((s) => s.label.trim() && s.value.trim()).map((s) => ({ label: s.label.trim(), value: s.value.trim() })),
            variants: variants.filter((v) => v.label.trim()).map((v) => ({ label: v.label.trim(), price_inr: Number(v.price_inr || pNum) })),
            seo_title: f.seo_title.value.trim(),
            seo_description: f.seo_description.value.trim(),
            is_featured: f.is_featured.checked,
            is_active: statusVal === 'active',
            is_archived: statusVal === 'archived',
          };

          saving = true;
          try {
            await runButtonProgress(
              saveBtn,
              async () => {
                if (isEdit) await api.put(`/api/admin/products/${product.id}`, payload);
                else await api.post('/api/admin/products', payload);
                await refreshStorefront();
              },
              {
                loadingText: 'Saving...',
                successText: isEdit ? 'Saved' : 'Created',
                errorText: 'Save Failed',
                restoreOnSuccess: false,
              }
            );
            dirty = false;
            closeModal();
            toast(isEdit ? 'Product updated and saved to database!' : 'New product created!', 'success');
            onSaved();
          } catch (err) {
            const fieldErrs = err.data?.details?.fields;
            if (fieldErrs) showFieldErrors(fieldErrs);
            alertBox.textContent = err.message || 'Could not save product changes.';
            alertBox.style.display = 'block';
            toast(err.message || 'Save failed.', 'error');
          } finally {
            saving = false;
          }
        });
      },
    }
  );
}

/* ==================== INVENTORY & STOCK MOVEMENT HISTORY MODAL ==================== */
async function openStockModal(productId, onUpdated) {
  let data;
  try {
    data = await api.get(`/api/admin/products/${productId}/stock-movements`);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }

  let product = data.product;
  let movements = data.movements || [];

  function draw(root) {
    const body = root.querySelector('.modal-body');
    const stockBadge = product.stock <= 0
      ? '<span class="badge badge--Cancelled">Out of stock</span>'
      : (product.stock <= product.low_stock_threshold
          ? `<span class="badge badge--Pending">Low stock</span>`
          : `<span class="badge badge--Delivered">In stock</span>`);

    body.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.9rem;padding:0.85rem;background:var(--boond-cream);border:1px solid var(--boond-border);border-radius:10px;margin-bottom:1rem">
        <img src="${escapeHtml(product.image_url)}" alt="" style="width:54px;height:54px;border-radius:8px;object-fit:cover" />
        <div style="flex:1">
          <strong>${escapeHtml(product.name)}</strong>
          <div class="muted" style="font-size:0.8rem">SKU: ${escapeHtml(product.sku)} • Low-stock threshold: ${product.low_stock_threshold}</div>
        </div>
        <div style="text-align:right">
          <div style="font-family:var(--font-display);font-size:1.7rem;font-weight:800;line-height:1">${product.stock}</div>
          ${stockBadge}
        </div>
      </div>

      <form id="stk-form" style="margin-bottom:1.1rem">
        <div class="form-grid">
          <div class="field">
            <label>Action</label>
            <select name="mode" id="stk-mode">
              <option value="restock">Restock (+ quantity)</option>
              <option value="adjust">Adjust (+ / − delta)</option>
              <option value="set">Set exact stock</option>
              <option value="out_of_stock">Mark Out of Stock (0)</option>
            </select>
          </div>
          <div class="field" id="stk-qty-wrap">
            <label id="stk-qty-label">Quantity to Add</label>
            <input name="value" id="stk-qty" type="number" step="1" value="25" required />
          </div>
          <div class="field">
            <label>Low-Stock Threshold</label>
            <input name="low_stock_threshold" type="number" min="0" step="1" value="${product.low_stock_threshold}" />
          </div>
          <div class="field">
            <label>Note / Reference</label>
            <input name="note" placeholder="e.g. Batch #12 received" />
          </div>
        </div>
        <button type="submit" class="btn btn--primary btn--block" id="stk-save-btn">Apply Stock Update</button>
      </form>

      <h4 style="margin:0.85rem 0 0.5rem">Stock Movement History (${movements.length})</h4>
      ${movements.length ? `
        <div class="table-scroll" style="max-height:240px;overflow-y:auto">
          <table class="data-table" style="min-width:480px">
            <thead><tr><th>Date</th><th>Change</th><th>Before → After</th><th>Reason</th><th>Note</th></tr></thead>
            <tbody>
              ${movements.map((m) => `
                <tr>
                  <td style="font-size:0.8rem">${formatDate(m.created_at)}</td>
                  <td><strong style="color:${m.delta > 0 ? 'var(--status-success)' : (m.delta < 0 ? 'var(--status-danger)' : 'var(--boond-muted)')}">${m.delta > 0 ? `+${m.delta}` : m.delta}</strong></td>
                  <td>${m.previous_stock} → <strong>${m.new_stock}</strong></td>
                  <td><span class="badge badge--Confirmed">${escapeHtml(REASON_LABELS[m.reason] || m.reason)}</span></td>
                  <td style="font-size:0.8rem">${escapeHtml(m.note || m.reference_order || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No stock movements recorded yet for this product.</p>'}
    `;

    const modeEl = body.querySelector('#stk-mode');
    const qtyWrap = body.querySelector('#stk-qty-wrap');
    const qtyLabel = body.querySelector('#stk-qty-label');
    const qtyInput = body.querySelector('#stk-qty');
    const syncMode = () => {
      const m = modeEl.value;
      qtyWrap.style.display = m === 'out_of_stock' ? 'none' : '';
      qtyInput.required = m !== 'out_of_stock';
      if (m === 'restock') { qtyLabel.textContent = 'Quantity to Add'; qtyInput.value = '25'; }
      else if (m === 'adjust') { qtyLabel.textContent = 'Adjustment (+ or −)'; qtyInput.value = '-5'; }
      else if (m === 'set') { qtyLabel.textContent = 'Exact New Stock'; qtyInput.value = String(product.stock); }
    };
    modeEl.addEventListener('change', syncMode);

    body.querySelector('#stk-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const mode = f.mode.value;
      const btn = body.querySelector('#stk-save-btn');
      const payload = {
        mode,
        low_stock_threshold: Number(f.low_stock_threshold.value),
        note: f.note.value.trim(),
      };
      if (mode === 'restock') payload.quantity = Number(f.value.value);
      else if (mode === 'adjust') payload.delta = Number(f.value.value);
      else if (mode === 'set') payload.stock = Number(f.value.value);

      try {
        const res = await runButtonProgress(
          btn,
          async () => {
            const out = await api.post(`/api/admin/products/${product.id}/stock`, payload);
            await refreshStorefront();
            return out;
          },
          { loadingText: 'Updating...', successText: 'Updated', errorText: 'Retry', restoreOnSuccess: false }
        );
        product = res.product;
        movements = res.movements || [];
        toast('Stock updated & logged!', 'success');
        onUpdated();
        draw(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  openModal(`Inventory — ${product.name}`, '', { wide: true, onMount: draw });
}

/* ==================== CATEGORIES MODAL ==================== */
function openCategoriesModal(categories, onChange) {
  openModal(
    'Manage Categories',
    `
      <div id="cat-list" style="margin-bottom:1rem">
        ${categories.map((c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0;border-bottom:1px solid var(--boond-border)">
            <div><strong>${escapeHtml(c.name)}</strong> <span class="muted">(${c.product_count || 0} products)</span></div>
            <button type="button" class="text-link-danger" data-del-cat="${c.id}">Delete</button>
          </div>
        `).join('')}
      </div>
      <form id="cat-add-form" class="coupon-row">
        <input name="name" required placeholder="New category name" />
        <button type="submit" class="btn btn--primary btn--sm">Add</button>
      </form>
    `,
    {
      onMount: (root) => {
        root.querySelector('#cat-add-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = e.target.querySelector('button[type="submit"]');
          try {
            await runButtonProgress(
              btn,
              async () => {
                await api.post('/api/admin/categories', { name: e.target.name.value.trim() });
                await refreshStorefront();
              },
              { loadingText: 'Adding...', successText: 'Added', errorText: 'Retry', restoreOnSuccess: false }
            );
            closeModal();
            toast('Category added!', 'success');
            onChange();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        root.querySelectorAll('[data-del-cat]').forEach((b) =>
          b.addEventListener('click', () => {
            const cat = categories.find((c) => c.id === Number(b.dataset.delCat));
            openHoldConfirmModal({
              title: `Delete Category "${cat?.name || ''}"`,
              description: 'Products inside this category will become uncategorized. This action cannot be undone.',
              confirmLabel: 'Hold to Delete',
              loadingText: 'Deleting...',
              successText: 'Deleted',
              onConfirm: async () => {
                try {
                  await api.del(`/api/admin/categories/${b.dataset.delCat}`);
                  await refreshStorefront();
                  toast('Category deleted.', 'info');
                  onChange();
                } catch (err) {
                  toast(err.message, 'error');
                  throw err;
                }
              },
            });
          })
        );
      },
    }
  );
}
