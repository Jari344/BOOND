export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatINR(amount) {
  const n = Number(amount || 0);
  return '₹' + n.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function renderStars(rating) {
  const r = Math.max(0, Math.min(5, Math.round(Number(rating || 0))));
  return '★'.repeat(r) + '☆'.repeat(5 - r);
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function toast(message, type = 'info') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast--error' : type === 'success' ? 'toast--success' : ''}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.textContent = message;
  region.appendChild(el);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => el.classList.add('is-mounted'));
  });
  setTimeout(() => {
    el.classList.remove('is-mounted');
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

let activeModalBeforeClose = null;
let modalHideTimer = null;
let lastFocusedBeforeModal = null;

export function openModal(title, bodyHtml, { wide = false, onMount = null, onBeforeClose = null } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  window.clearTimeout(modalHideTimer);
  if (root.hidden || !root.classList.contains('is-open')) {
    lastFocusedBeforeModal = document.activeElement;
  }
  activeModalBeforeClose = typeof onBeforeClose === 'function' ? onBeforeClose : null;
  root.innerHTML = `
    <div class="modal-card ${wide ? 'modal-card--wide' : ''}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-head">
        <h3 style="margin:0">${escapeHtml(title)}</h3>
        <button type="button" class="icon-btn" id="modal-close-btn" aria-label="Close modal">×</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;
  root.hidden = false;
  root.querySelector('#modal-close-btn')?.addEventListener('click', () => tryCloseModal());
  root.onclick = (e) => {
    if (e.target === root) tryCloseModal();
  };
  if (typeof onMount === 'function') onMount(root);

  window.requestAnimationFrame(() => {
    root.classList.add('is-open');
    const firstInput = root.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), #modal-close-btn');
    if (firstInput) {
      try {
        firstInput.focus({ preventScroll: true });
      } catch {
        firstInput.focus();
      }
    }
  });
}

export function tryCloseModal() {
  if (typeof activeModalBeforeClose === 'function') {
    const allowed = activeModalBeforeClose();
    if (allowed === false) return false;
  }
  closeModal();
  return true;
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  activeModalBeforeClose = null;
  root.classList.remove('is-open');
  const prev = lastFocusedBeforeModal;
  lastFocusedBeforeModal = null;
  if (prev && prev.isConnected && typeof prev.focus === 'function') {
    try {
      prev.focus({ preventScroll: true });
    } catch {
      prev.focus();
    }
  }
  window.clearTimeout(modalHideTimer);
  const delay = prefersReducedMotion() ? 160 : 280;
  modalHideTimer = window.setTimeout(() => {
    if (!root.classList.contains('is-open')) {
      root.hidden = true;
      root.innerHTML = '';
    }
  }, delay);
}

export function analyticsTrack(eventName, params = {}) {
  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, params);
    }
    window.dispatchEvent(new CustomEvent('boond:analytics', { detail: { eventName, params, ts: Date.now() } }));
  } catch {
    // Non-blocking
  }
}

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
];

export const ORDER_STATUSES = [
  'Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Refunded',
];
