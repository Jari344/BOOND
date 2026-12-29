import { api } from '../api.js';
import { escapeHtml, formatINR, formatDate, toast, openModal, closeModal } from '../utils.js';
import { observeRollingNumbers } from '../motion.js';
import {
  openOriginMenu,
  renderOriginDropdownButton,
  runButtonProgress,
  openHoldConfirmModal,
} from '../interactions.js';

/* ==================== PACKAGING MATERIALS ==================== */
export async function renderPackagingTab(host) {
  const [pRes, sRes] = await Promise.all([api.get('/api/admin/packaging'), api.get('/api/admin/suppliers')]);
  const materials = pRes.materials || [];
  const suppliers = sRes.suppliers || [];
  const totalVal = materials.reduce((sum, m) => sum + Number(m.stock_qty) * Number(m.unit_cost_inr), 0);
  const lowCount = materials.filter((m) => Number(m.stock_qty) <= Number(m.reorder_level)).length;

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Packaging Materials</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Sleeves, outer boxes, dry-seal pouches &amp; shipping supplies.</p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <a href="/api/admin/export/packaging" class="btn btn--ghost btn--sm" download>↓ Export CSV</a>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-pkg">+ Add Material</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--blue"><div class="kpi-card__label">Total SKUs</div><div class="kpi-card__value" data-roll-number="${materials.length}">${materials.length}</div></div>
      <div class="kpi-card ${lowCount ? 'kpi-card--warn' : ''}"><div class="kpi-card__label">Low Stock Alerts</div><div class="kpi-card__value" data-roll-number="${lowCount}">${lowCount}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Inventory Value</div><div class="kpi-card__value" data-roll-number="${totalVal}" data-roll-format="inr">${formatINR(totalVal)}</div></div>
    </div>

    <div class="admin-panel">
      ${materials.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Material</th><th>SKU</th><th>Category</th><th>Stock</th><th>Unit Cost</th><th>Supplier</th><th>Actions</th></tr></thead>
            <tbody>
              ${materials.map((m) => `
                <tr>
                  <td><strong>${escapeHtml(m.name)}</strong>${m.notes ? `<div class="muted" style="font-size:0.76rem">${escapeHtml(m.notes)}</div>` : ''}</td>
                  <td><code>${escapeHtml(m.sku)}</code></td>
                  <td>${escapeHtml(m.category)}</td>
                  <td><span class="badge ${m.stock_qty <= m.reorder_level ? 'badge--Cancelled' : 'badge--Delivered'}">${m.stock_qty} ${escapeHtml(m.unit)}</span></td>
                  <td>${formatINR(m.unit_cost_inr)}</td>
                  <td>${escapeHtml(m.supplier_name || '—')}</td>
                  <td>
                    <div style="display:flex;gap:0.4rem">
                      <button type="button" class="btn btn--ghost btn--sm" data-edit-pkg="${m.id}">Edit</button>
                      <button type="button" class="btn btn--danger btn--sm" data-del-pkg="${m.id}">Del</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No packaging materials logged yet. Track your BOOND sleeves, boxes, pouches, and mailers here.</p>'}
    </div>
  `;

  const openPkgModal = (mat) => {
    const isEdit = Boolean(mat);
    openModal(
      isEdit ? `Edit ${mat.name}` : 'Add Packaging Material',
      `
        <form id="pkg-form">
          <div class="form-grid">
            <div class="field"><label>Material Name</label><input name="name" required value="${escapeHtml(mat?.name || '')}" placeholder="e.g. Gamer Sleeve Box" /></div>
            <div class="field"><label>SKU</label><input name="sku" required value="${escapeHtml(mat?.sku || '')}" placeholder="PKG-GAM-SLV" /></div>
            <div class="field"><label>Category</label>
              <select name="category">
                ${['Sleeve', 'Outer Box', 'Dry Pouch', 'Shipping Mailer', 'Sticker / Label', 'Insert Card'].map((c) => `<option ${mat?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Unit</label><input name="unit" value="${escapeHtml(mat?.unit || 'pcs')}" placeholder="pcs / rolls / sheets" /></div>
            <div class="field"><label>Stock Qty</label><input name="stock_qty" type="number" min="0" required value="${mat?.stock_qty ?? 0}" /></div>
            <div class="field"><label>Reorder Level</label><input name="reorder_level" type="number" min="0" value="${mat?.reorder_level ?? 100}" /></div>
            <div class="field"><label>Unit Cost (₹)</label><input name="unit_cost_inr" type="number" step="0.01" min="0" value="${mat?.unit_cost_inr ?? 0}" /></div>
            <div class="field"><label>Supplier</label>
              <select name="supplier_id">
                <option value="">— None —</option>
                ${suppliers.map((s) => `<option value="${s.id}" ${mat?.supplier_id === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field field--full"><label>Notes</label><textarea name="notes">${escapeHtml(mat?.notes || '')}</textarea></div>
          </div>
          <button type="submit" class="btn btn--primary btn--block">${isEdit ? 'Save Material' : 'Add Material'}</button>
        </form>
      `,
      {
        wide: true,
        onMount: (root) => {
          root.querySelector('#pkg-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.target;
            const payload = {
              name: f.name.value.trim(),
              sku: f.sku.value.trim(),
              category: f.category.value,
              unit: f.unit.value.trim() || 'pcs',
              stock_qty: Number(f.stock_qty.value || 0),
              reorder_level: Number(f.reorder_level.value || 0),
              unit_cost_inr: Number(f.unit_cost_inr.value || 0),
              supplier_id: f.supplier_id.value ? Number(f.supplier_id.value) : null,
              notes: f.notes.value.trim(),
            };
            const submitBtn = f.querySelector('button[type="submit"]');
            try {
              await runButtonProgress(
                submitBtn,
                () => (isEdit ? api.put(`/api/admin/packaging/${mat.id}`, payload) : api.post('/api/admin/packaging', payload)),
                { loadingText: 'Saving...', successText: 'Saved', errorText: 'Retry', restoreOnSuccess: false }
              );
              closeModal();
              toast(isEdit ? 'Packaging updated!' : 'Material added!', 'success');
              renderPackagingTab(host);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      }
    );
  };

  host.querySelector('#btn-add-pkg').addEventListener('click', () => openPkgModal(null));
  observeRollingNumbers(host);
  host.querySelectorAll('[data-edit-pkg]').forEach((b) =>
    b.addEventListener('click', () => openPkgModal(materials.find((x) => x.id === Number(b.dataset.editPkg))))
  );
  host.querySelectorAll('[data-del-pkg]').forEach((b) =>
    b.addEventListener('click', () => {
      const mat = materials.find((x) => x.id === Number(b.dataset.delPkg));
      openHoldConfirmModal({
        title: `Delete "${mat?.name || 'Material'}"`,
        description: 'This permanently deletes the packaging material record from inventory.',
        detailHtml: mat ? `<strong>${escapeHtml(mat.name)}</strong> · SKU <code>${escapeHtml(mat.sku)}</code>` : '',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/packaging/${b.dataset.delPkg}`);
            toast('Material removed.', 'info');
            renderPackagingTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    })
  );
}

/* ==================== SUPPLIERS ==================== */
export async function renderSuppliersTab(host) {
  const res = await api.get('/api/admin/suppliers');
  const suppliers = res.suppliers || [];

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Suppliers (${suppliers.length})</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Vendors for soap sheets, custom molds, packaging, and printing.</p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <a href="/api/admin/export/suppliers" class="btn btn--ghost btn--sm" download>↓ Export CSV</a>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-sup">+ Add Supplier</button>
      </div>
    </div>

    <div class="admin-panel">
      ${suppliers.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Supplier</th><th>Contact</th><th>Category</th><th>City</th><th>Lead Time</th><th>Materials</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              ${suppliers.map((s) => `
                <tr>
                  <td><strong>${escapeHtml(s.name)}</strong><div class="muted" style="font-size:0.76rem">${escapeHtml(s.contact_person || '—')}</div></td>
                  <td>${escapeHtml(s.phone || '—')}<div class="muted" style="font-size:0.76rem">${escapeHtml(s.email || '')}</div></td>
                  <td>${escapeHtml(s.category)}</td>
                  <td>${escapeHtml(s.city || '—')}</td>
                  <td>${s.lead_time_days} days</td>
                  <td>${s.material_count || 0}</td>
                  <td><span class="badge badge--${escapeHtml(s.status)}">${escapeHtml(s.status)}</span></td>
                  <td>
                    <div style="display:flex;gap:0.4rem">
                      <button type="button" class="btn btn--ghost btn--sm" data-edit-sup="${s.id}">Edit</button>
                      <button type="button" class="btn btn--danger btn--sm" data-del-sup="${s.id}">Del</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No suppliers added yet. Add your manufacturers, print vendors, and courier partners.</p>'}
    </div>
  `;

  const openSupModal = (sup) => {
    const isEdit = Boolean(sup);
    openModal(
      isEdit ? `Edit ${sup.name}` : 'Add Supplier',
      `
        <form id="sup-form">
          <div class="form-grid">
            <div class="field"><label>Supplier Name</label><input name="name" required value="${escapeHtml(sup?.name || '')}" /></div>
            <div class="field"><label>Contact Person</label><input name="contact_person" value="${escapeHtml(sup?.contact_person || '')}" /></div>
            <div class="field"><label>Phone</label><input name="phone" value="${escapeHtml(sup?.phone || '')}" /></div>
            <div class="field"><label>Email</label><input name="email" type="email" value="${escapeHtml(sup?.email || '')}" /></div>
            <div class="field"><label>City</label><input name="city" value="${escapeHtml(sup?.city || '')}" /></div>
            <div class="field"><label>Category</label>
              <select name="category">
                ${['Soap Sheets', 'Packaging', 'Printing', 'Moulds & Cases', 'Logistics', 'Other'].map((c) => `<option ${sup?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Lead Time (days)</label><input name="lead_time_days" type="number" min="1" value="${sup?.lead_time_days ?? 7}" /></div>
            <div class="field"><label>Status</label>
              <select name="status">
                ${['Active', 'Paused', 'Archived'].map((st) => `<option ${sup?.status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
            <div class="field field--full"><label>Notes</label><textarea name="notes">${escapeHtml(sup?.notes || '')}</textarea></div>
          </div>
          <button type="submit" class="btn btn--primary btn--block">${isEdit ? 'Save Supplier' : 'Add Supplier'}</button>
        </form>
      `,
      {
        wide: true,
        onMount: (root) => {
          root.querySelector('#sup-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.target;
            const payload = {
              name: f.name.value.trim(),
              contact_person: f.contact_person.value.trim(),
              phone: f.phone.value.trim(),
              email: f.email.value.trim(),
              city: f.city.value.trim(),
              category: f.category.value,
              lead_time_days: Number(f.lead_time_days.value || 7),
              status: f.status.value,
              notes: f.notes.value.trim(),
            };
            const submitBtn = f.querySelector('button[type="submit"]');
            try {
              await runButtonProgress(
                submitBtn,
                () => (isEdit ? api.put(`/api/admin/suppliers/${sup.id}`, payload) : api.post('/api/admin/suppliers', payload)),
                { loadingText: 'Saving...', successText: 'Saved', errorText: 'Retry', restoreOnSuccess: false }
              );
              closeModal();
              toast(isEdit ? 'Supplier updated!' : 'Supplier added!', 'success');
              renderSuppliersTab(host);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      }
    );
  };

  host.querySelector('#btn-add-sup').addEventListener('click', () => openSupModal(null));
  host.querySelectorAll('[data-edit-sup]').forEach((b) =>
    b.addEventListener('click', () => openSupModal(suppliers.find((x) => x.id === Number(b.dataset.editSup))))
  );
  host.querySelectorAll('[data-del-sup]').forEach((b) =>
    b.addEventListener('click', () => {
      const sup = suppliers.find((x) => x.id === Number(b.dataset.delSup));
      openHoldConfirmModal({
        title: `Delete Supplier "${sup?.name || ''}"`,
        description: 'This permanently deletes the supplier profile. Linked materials will be unlinked.',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/suppliers/${b.dataset.delSup}`);
            toast('Supplier deleted.', 'info');
            renderSuppliersTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    })
  );
}

/* ==================== SHIPPING & FULFILLMENT ==================== */
export async function renderShippingTab(host) {
  const res = await api.get('/api/admin/orders');
  const orders = (res.orders || []).filter((o) => o.order_status !== 'Cancelled' && o.order_status !== 'Refunded');
  const readyCount = orders.filter((o) => ['Pending', 'Confirmed', 'Processing'].includes(o.order_status)).length;
  const shippedCount = orders.filter((o) => o.order_status === 'Shipped').length;
  const deliveredCount = orders.filter((o) => o.order_status === 'Delivered').length;

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Shipping &amp; Fulfillment</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Assign couriers, add AWB tracking numbers, and update dispatch status.</p>
      </div>
      <a href="/api/admin/export/orders" class="btn btn--ghost btn--sm" download>↓ Export Dispatch CSV</a>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--warn"><div class="kpi-card__label">Ready / Packing</div><div class="kpi-card__value" data-roll-number="${readyCount}">${readyCount}</div></div>
      <div class="kpi-card kpi-card--blue"><div class="kpi-card__label">In Transit</div><div class="kpi-card__value" data-roll-number="${shippedCount}">${shippedCount}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Delivered</div><div class="kpi-card__value" data-roll-number="${deliveredCount}">${deliveredCount}</div></div>
    </div>

    <div class="admin-panel">
      ${orders.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Order</th><th>Destination</th><th>Status</th><th>Courier</th><th>Tracking #</th><th>Update</th></tr></thead>
            <tbody>
              ${orders.map((o) => `
                <tr>
                  <td><strong>${escapeHtml(o.order_number)}</strong><div class="muted" style="font-size:0.75rem">${escapeHtml(o.customer_name)}</div></td>
                  <td>${escapeHtml(o.city)}, ${escapeHtml(o.state)}<div class="muted" style="font-size:0.75rem">PIN ${escapeHtml(o.pincode)}</div></td>
                  <td><span class="badge badge--${escapeHtml(o.order_status)}">${escapeHtml(o.order_status)}</span></td>
                  <td><input type="text" data-sh-courier="${o.id}" value="${escapeHtml(o.courier_name || '')}" placeholder="Delhivery / Shiprocket" style="width:140px;padding:0.4rem 0.6rem;border:1px solid var(--boond-border-strong)" /></td>
                  <td><input type="text" data-sh-awb="${o.id}" value="${escapeHtml(o.tracking_number || '')}" placeholder="AWB #" style="width:130px;padding:0.4rem 0.6rem;border:1px solid var(--boond-border-strong)" /></td>
                  <td>
                    <div style="display:flex;gap:0.35rem">
                      <button type="button" class="btn btn--blue btn--sm" data-sh-save="${o.id}" data-sh-status="Shipped">Ship</button>
                      <button type="button" class="btn btn--ghost btn--sm" data-sh-save="${o.id}" data-sh-status="Delivered">Delivered</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No active shipments yet. Confirmed orders appear here automatically for dispatch.</p>'}
    </div>
  `;

  observeRollingNumbers(host);
  host.querySelectorAll('[data-sh-save]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const id = btn.dataset.shSave;
      const courier = host.querySelector(`[data-sh-courier="${id}"]`)?.value.trim() || '';
      const awb = host.querySelector(`[data-sh-awb="${id}"]`)?.value.trim() || '';
      const status = btn.dataset.shStatus;
      try {
        await runButtonProgress(
          btn,
          () => api.patch(`/api/admin/orders/${id}/status`, {
            status,
            courier_name: courier,
            tracking_number: awb,
            note: `${status}${courier ? ` via ${courier}` : ''}${awb ? ` (${awb})` : ''}`,
          }),
          { loadingText: 'Saving...', successText: status, errorText: 'Retry', restoreOnSuccess: false }
        );
        toast(`Order marked ${status}!`, 'success');
        renderShippingTab(host);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
}

/* ==================== RETURNS & REFUNDS ==================== */
export async function renderReturnsTab(host) {
  const res = await api.get('/api/admin/returns');
  const returns = res.returns || [];

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Returns &amp; Refunds</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Track damaged/defective requests and trigger synced test-mode refunds.</p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <a href="/api/admin/export/returns" class="btn btn--ghost btn--sm" download>↓ Export CSV</a>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-ret">+ Log Return</button>
      </div>
    </div>

    <div class="admin-panel">
      ${returns.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Reason</th><th>Resolution</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              ${returns.map((r) => `
                <tr>
                  <td><strong>${escapeHtml(r.order_number)}</strong><div class="muted" style="font-size:0.75rem">${formatDate(r.created_at)}</div></td>
                  <td>${escapeHtml(r.customer_name)}</td>
                  <td style="max-width:220px">${escapeHtml(r.reason)}</td>
                  <td>${escapeHtml(r.resolution)}</td>
                  <td><strong>${formatINR(r.refund_amount_inr)}</strong></td>
                  <td><span class="badge badge--${escapeHtml(r.status)}">${escapeHtml(r.status)}</span></td>
                  <td>
                    <div style="display:flex;gap:0.35rem;flex-wrap:wrap">
                      <select data-ret-st="${r.id}" style="padding:0.35rem;border:1px solid var(--boond-border-strong)">
                        ${['Requested', 'Approved', 'Processing', 'Completed', 'Rejected'].map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                      </select>
                      <button type="button" class="btn btn--danger btn--sm" data-del-ret="${r.id}">Del</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No return or refund requests logged.</p>'}
    </div>
  `;

  host.querySelector('#btn-add-ret').addEventListener('click', () => {
    openModal(
      'Log Return / Refund Request',
      `
        <form id="ret-form">
          <div class="form-grid">
            <div class="field"><label>Order Number</label><input name="order_number" required placeholder="BND-261228-XXXXXX" /></div>
            <div class="field"><label>Resolution</label>
              <select name="resolution">
                <option value="Refund">Refund</option>
                <option value="Replacement">Replacement</option>
                <option value="Store Credit">Store Credit</option>
              </select>
            </div>
            <div class="field"><label>Refund Amount (₹, optional)</label><input name="refund_amount_inr" type="number" step="0.01" min="0" placeholder="Defaults to full total" /></div>
            <div class="field field--full"><label>Reason</label><textarea name="reason" required placeholder="Damaged outer box, wrong edition sent, etc."></textarea></div>
            <div class="field field--full"><label>Admin Note</label><input name="admin_note" placeholder="Optional internal note" /></div>
          </div>
          <button type="submit" class="btn btn--primary btn--block">Create Request</button>
        </form>
      `,
      {
        onMount: (root) => {
          root.querySelector('#ret-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.target;
            const payload = {
              order_number: f.order_number.value.trim(),
              resolution: f.resolution.value,
              reason: f.reason.value.trim(),
              admin_note: f.admin_note.value.trim(),
            };
            if (f.refund_amount_inr.value !== '') payload.refund_amount_inr = Number(f.refund_amount_inr.value);
            const submitBtn = f.querySelector('button[type="submit"]');
            try {
              await runButtonProgress(
                submitBtn,
                () => api.post('/api/admin/returns', payload),
                { loadingText: 'Saving...', successText: 'Created', errorText: 'Retry', restoreOnSuccess: false }
              );
              closeModal();
              toast('Return request created!', 'success');
              renderReturnsTab(host);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      }
    );
  });

  host.querySelectorAll('[data-ret-st]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        await api.patch(`/api/admin/returns/${sel.dataset.retSt}`, { status: sel.value, sync_order_refund: true });
        toast(`Return marked ${sel.value}!`, 'success');
        renderReturnsTab(host);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  host.querySelectorAll('[data-del-ret]').forEach((b) =>
    b.addEventListener('click', () => {
      const ret = returns.find((x) => x.id === Number(b.dataset.delRet));
      openHoldConfirmModal({
        title: `Delete Return Record`,
        description: 'This permanently deletes this return/refund record.',
        detailHtml: ret ? `Order <strong>${escapeHtml(ret.order_number)}</strong> · ${formatINR(ret.refund_amount_inr)}` : '',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/returns/${b.dataset.delRet}`);
            toast('Return record deleted.', 'info');
            renderReturnsTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    })
  );
}

/* ==================== EXPENSES TRACKER ==================== */
export async function renderExpensesTab(host) {
  const res = await api.get('/api/admin/expenses');
  const expenses = res.expenses || [];
  const total = Number(res.total_inr || 0);

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Expenses Tracker</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Total recorded business spend: <strong>${formatINR(total)}</strong></p>
      </div>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap">
        <a href="/api/admin/export/expenses" class="btn btn--ghost btn--sm" download>↓ Export CSV</a>
        <button type="button" class="btn btn--primary btn--sm" id="btn-add-exp">+ Add Expense</button>
      </div>
    </div>

    <div class="admin-panel">
      ${expenses.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Vendor</th><th>Mode</th><th>Amount</th><th>Actions</th></tr></thead>
            <tbody>
              ${expenses.map((ex) => `
                <tr>
                  <td>${formatDate(ex.incurred_on)}</td>
                  <td><strong>${escapeHtml(ex.title)}</strong>${ex.notes ? `<div class="muted" style="font-size:0.75rem">${escapeHtml(ex.notes)}</div>` : ''}</td>
                  <td><span class="badge badge--Confirmed">${escapeHtml(ex.category)}</span></td>
                  <td>${escapeHtml(ex.vendor || '—')}</td>
                  <td>${escapeHtml(ex.payment_mode)}</td>
                  <td><strong>${formatINR(ex.amount_inr)}</strong></td>
                  <td>
                    <div style="display:flex;gap:0.4rem">
                      <button type="button" class="btn btn--ghost btn--sm" data-edit-exp="${ex.id}">Edit</button>
                      <button type="button" class="btn btn--danger btn--sm" data-del-exp="${ex.id}">Del</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<p class="muted" style="margin:0">No expenses logged yet. Record packaging buys, shipping bills, ads, and manufacturing costs here.</p>'}
    </div>
  `;

  const openExpenseModal = (ex) => {
    const isEdit = Boolean(ex);
    const today = new Date().toISOString().slice(0, 10);
    const categories = ['Manufacturing', 'Packaging', 'Shipping', 'Marketing & Ads', 'Software / Hosting', 'Operations', 'Misc'];
    const modes = ['UPI', 'Bank Transfer', 'Card', 'Cash'];
    openModal(
      isEdit ? `Edit Expense — ${ex.title}` : 'Log Business Expense',
      `
        <form id="exp-form">
          <div class="form-grid">
            <div class="field field--full"><label>Expense Title</label><input name="title" required value="${escapeHtml(ex?.title || '')}" placeholder="e.g. Printed Controller Sleeves Batch #4" /></div>
            <div class="field"><label>Category</label>
              <select name="category">
                ${categories.map((c) => `<option value="${escapeHtml(c)}" ${ex?.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Amount (₹)</label><input name="amount_inr" type="number" step="0.01" min="0" required value="${ex?.amount_inr ?? ''}" /></div>
            <div class="field"><label>Date</label><input name="incurred_on" type="date" value="${escapeHtml(String(ex?.incurred_on || today).slice(0, 10))}" required /></div>
            <div class="field"><label>Payment Mode</label>
              <select name="payment_mode">${modes.map((m) => `<option value="${escapeHtml(m)}" ${ex?.payment_mode === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}</select>
            </div>
            <div class="field field--full"><label>Vendor</label><input name="vendor" value="${escapeHtml(ex?.vendor || '')}" placeholder="Vendor or platform name" /></div>
            <div class="field field--full"><label>Notes</label><textarea name="notes">${escapeHtml(ex?.notes || '')}</textarea></div>
          </div>
          <button type="submit" class="btn btn--primary btn--block">${isEdit ? 'Save Changes' : 'Save Expense'}</button>
        </form>
      `,
      {
        onMount: (root) => {
          root.querySelector('#exp-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.target;
            const submitBtn = f.querySelector('button[type="submit"]');
            const payload = {
              title: f.title.value.trim(),
              category: f.category.value,
              amount_inr: Number(f.amount_inr.value),
              incurred_on: f.incurred_on.value,
              payment_mode: f.payment_mode.value,
              vendor: f.vendor.value.trim(),
              notes: f.notes.value.trim(),
            };
            try {
              await runButtonProgress(
                submitBtn,
                () => (isEdit ? api.put(`/api/admin/expenses/${ex.id}`, payload) : api.post('/api/admin/expenses', payload)),
                { loadingText: 'Saving...', successText: isEdit ? 'Updated' : 'Recorded', errorText: 'Retry', restoreOnSuccess: false }
              );
              closeModal();
              toast(isEdit ? 'Expense updated!' : 'Expense recorded!', 'success');
              renderExpensesTab(host);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      }
    );
  };

  host.querySelector('#btn-add-exp').addEventListener('click', () => openExpenseModal(null));
  host.querySelectorAll('[data-edit-exp]').forEach((b) =>
    b.addEventListener('click', () => openExpenseModal(expenses.find((x) => x.id === Number(b.dataset.editExp))))
  );

  host.querySelectorAll('[data-del-exp]').forEach((b) =>
    b.addEventListener('click', () => {
      const ex = expenses.find((x) => x.id === Number(b.dataset.delExp));
      openHoldConfirmModal({
        title: `Delete Expense`,
        description: 'This permanently deletes this expense entry from your reports.',
        detailHtml: ex ? `<strong>${escapeHtml(ex.title)}</strong> · ${formatINR(ex.amount_inr)}` : '',
        confirmLabel: 'Hold to Delete',
        loadingText: 'Deleting...',
        successText: 'Deleted',
        onConfirm: async () => {
          try {
            await api.del(`/api/admin/expenses/${b.dataset.delExp}`);
            toast('Expense deleted.', 'info');
            renderExpensesTab(host);
          } catch (err) {
            toast(err.message, 'error');
            throw err;
          }
        },
      });
    })
  );
}

/* ==================== BUSINESS REPORTS & ANALYTICS ==================== */
export async function renderReportsTab(host) {
  const data = await api.get('/api/admin/reports');
  const s = data.summary;

  host.innerHTML = `
    <div class="admin-topbar">
      <div>
        <h1>Business Reports &amp; Analytics</h1>
        <p class="muted" style="margin:0;font-size:0.9rem">Live financial rollups from Document DB orders, inventory, and expenses.</p>
      </div>
      ${renderOriginDropdownButton({ id: 'rep-export-btn', label: 'Export CSV', ariaLabel: 'Export business reports as CSV' })}
    </div>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--blue"><div class="kpi-card__label">Gross Sales</div><div class="kpi-card__value" data-roll-number="${s.gross_sales}" data-roll-format="inr">${formatINR(s.gross_sales)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Net Sales</div><div class="kpi-card__value" data-roll-number="${s.net_sales}" data-roll-format="inr">${formatINR(s.net_sales)}</div></div>
      <div class="kpi-card kpi-card--warn"><div class="kpi-card__label">Total Expenses</div><div class="kpi-card__value" data-roll-number="${s.total_expenses}" data-roll-format="inr">${formatINR(s.total_expenses)}</div></div>
      <div class="kpi-card ${s.net_profit_estimate >= 0 ? 'kpi-card--blue' : 'kpi-card--warn'}"><div class="kpi-card__label">Est. Net Profit</div><div class="kpi-card__value" data-roll-number="${s.net_profit_estimate}" data-roll-format="inr">${formatINR(s.net_profit_estimate)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Avg. Order Value</div><div class="kpi-card__value" data-roll-number="${s.avg_order_value}" data-roll-format="inr">${formatINR(s.avg_order_value)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Discounts Given</div><div class="kpi-card__value" data-roll-number="${s.total_discounts}" data-roll-format="inr">${formatINR(s.total_discounts)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Retail Stock Value</div><div class="kpi-card__value" data-roll-number="${s.inventory_retail_value}" data-roll-format="inr">${formatINR(s.inventory_retail_value)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Packaging Stock Value</div><div class="kpi-card__value" data-roll-number="${s.packaging_stock_value}" data-roll-format="inr">${formatINR(s.packaging_stock_value)}</div></div>
    </div>

    <div class="admin-2col">
      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Revenue by BOOND Edition</h2></div>
        ${data.byProduct.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Edition</th><th>Units Sold</th><th>Revenue</th></tr></thead>
              <tbody>
                ${data.byProduct.map((p) => `<tr><td><strong>${escapeHtml(p.product_name)}</strong></td><td>${p.units_sold}</td><td><strong>${formatINR(p.revenue)}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        ` : '<p class="muted" style="margin:0">No product sales recorded yet.</p>'}
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Expenses by Category</h2></div>
        ${data.expensesByCategory.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Category</th><th>Entries</th><th>Total</th></tr></thead>
              <tbody>
                ${data.expensesByCategory.map((e) => `<tr><td><strong>${escapeHtml(e.category)}</strong></td><td>${e.count}</td><td><strong>${formatINR(e.total)}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        ` : '<p class="muted" style="margin:0">No expenses recorded yet.</p>'}
      </div>
    </div>

    <div class="admin-2col">
      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Orders by Status</h2></div>
        ${data.byStatus.length ? data.byStatus.map((r) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0;border-bottom:1px solid var(--boond-border)">
            <span class="badge badge--${escapeHtml(r.status)}">${escapeHtml(r.status)}</span>
            <span><strong>${r.count}</strong> orders • ${formatINR(r.amount)}</span>
          </div>
        `).join('') : '<p class="muted" style="margin:0">No orders yet.</p>'}
      </div>

      <div class="admin-panel">
        <div class="admin-panel__head"><h2>Top Customers</h2></div>
        ${data.topCustomers.length ? data.topCustomers.map((c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0;border-bottom:1px solid var(--boond-border)">
            <div><strong>${escapeHtml(c.name)}</strong><div class="muted" style="font-size:0.76rem">${escapeHtml(c.email)}</div></div>
            <span><strong>${formatINR(c.spent)}</strong> (${c.orders})</span>
          </div>
        `).join('') : '<p class="muted" style="margin:0">No customer orders yet.</p>'}
      </div>
    </div>
  `;

  observeRollingNumbers(host);
  host.querySelector('#rep-export-btn')?.addEventListener('click', (e) => {
    openOriginMenu({
      trigger: e.currentTarget,
      align: 'end',
      ariaLabel: 'Export CSV reports',
      items: [
        { label: '↓ Orders CSV', href: '/api/admin/export/orders', download: true },
        { label: '↓ Products CSV', href: '/api/admin/export/products', download: true },
        { label: '↓ Expenses CSV', href: '/api/admin/export/expenses', download: true },
        { label: '↓ Packaging CSV', href: '/api/admin/export/packaging', download: true },
        { label: '↓ Suppliers CSV', href: '/api/admin/export/suppliers', download: true },
        { label: '↓ Returns CSV', href: '/api/admin/export/returns', download: true },
      ],
    });
  });
}
