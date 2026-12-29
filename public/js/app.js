import { api } from './api.js';
import { state, bootstrapStore, subscribe, notify, getCartCount, addToCart } from './store.js';
import { escapeHtml, toast, tryCloseModal, prefersReducedMotion } from './utils.js';
import { initParallaxAndReveals, refreshReveals } from './parallax.js';
import {
  initSearchExpand,
  initPillTabs,
  updatePillTabs,
  openOriginMenu,
  closeAllOriginMenus,
  runButtonProgress,
  flashButtonSuccess,
  hydrateProgressiveImages,
} from './interactions.js';
import { renderHomePage } from './pages/home.js';
import { renderShopPage } from './pages/shop.js';
import { renderCollectionsPage } from './pages/collections.js';
import { renderProductDetailPage } from './pages/product.js';
import { renderStoryPage, renderWhyPage, renderContactPage, renderPolicyPage } from './pages/info.js';
import { renderCartDrawer, renderCartPage } from './pages/cart.js';
import { renderCheckoutPage } from './pages/checkout.js';
import { renderAccountPage, renderTrackPage } from './pages/account.js';
import { renderAdminPage } from './admin/admin.js';

const appEl = document.getElementById('app');
let searchController = null;
let navLinksEl = null;

function parseQuery(searchStr) {
  const obj = {};
  for (const [k, v] of new URLSearchParams(searchStr)) obj[k] = v;
  return obj;
}

function updateChromeFromState() {
  const s = state.settings || {};
  // Promo bar
  const promoBar = document.getElementById('promo-bar');
  const promoText = document.getElementById('promo-bar-text');
  if (promoBar && promoText && !sessionStorage.getItem('boond_promo_dismissed')) {
    if (s.promo_bar_text) {
      promoText.textContent = s.promo_bar_text;
      promoBar.hidden = false;
    } else {
      promoBar.hidden = true;
    }
  }
  // Account menu trigger label
  const accLabel = document.getElementById('account-nav-label');
  if (accLabel) {
    if (state.user?.name) {
      accLabel.textContent = String(state.user.name).trim().split(/\s+/)[0].slice(0, 12);
    } else {
      accLabel.textContent = 'Account';
    }
  }
  // Cart badge
  const badge = document.getElementById('cart-badge');
  const count = getCartCount();
  if (badge) {
    badge.textContent = String(count);
    badge.hidden = count <= 0;
  }
  // Footer dynamic info
  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  const contactEl = document.getElementById('footer-contact-info');
  if (contactEl) {
    contactEl.innerHTML = `${escapeHtml(s.contact_email || 'hello@boond.in')}${s.contact_phone ? '<br/>' + escapeHtml(s.contact_phone) : ''}${s.business_address ? '<br/>' + escapeHtml(s.business_address) : ''}`;
  }
  const waFab = document.getElementById('whatsapp-fab');
  if (waFab && s.whatsapp_number) {
    waFab.href = `https://wa.me/${String(s.whatsapp_number).replace(/\D/g, '')}?text=${encodeURIComponent('Hi BOOND! I have a question about your paper soap editions.')}`;
  }
  const socialsHost = document.getElementById('footer-socials');
  if (socialsHost) {
    const sl = s.social_links || {};
    socialsHost.innerHTML = [
      sl.instagram ? `<a href="${escapeHtml(sl.instagram)}" target="_blank" rel="noopener noreferrer">Instagram</a>` : '',
      sl.facebook ? `<a href="${escapeHtml(sl.facebook)}" target="_blank" rel="noopener noreferrer">Facebook</a>` : '',
      sl.youtube ? `<a href="${escapeHtml(sl.youtube)}" target="_blank" rel="noopener noreferrer">YouTube</a>` : '',
    ].filter(Boolean).join('');
  }
  renderCartDrawer();
  searchController?.refresh?.();
}

function updateActiveNav(pathname) {
  document.querySelectorAll('.nav-links .nav-link').forEach((a) => {
    const href = a.getAttribute('href');
    const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
    a.classList.toggle('is-active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (navLinksEl) updatePillTabs(navLinksEl, { scrollIntoView: false });
}

async function renderRoute() {
  closeAllOriginMenus({ restoreFocus: false });
  const pathname = window.location.pathname;
  const query = parseQuery(window.location.search);

  document.body.classList.toggle('is-admin', pathname.startsWith('/admin'));
  updateActiveNav(pathname);
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (pathname.startsWith('/admin')) {
    document.title = 'Admin Dashboard | BOOND';
    await renderAdminPage(appEl, navigate);
    hydrateProgressiveImages(appEl);
    return;
  }

  if (pathname === '/' || pathname === '') {
    document.title = `${state.settings?.store_name || 'BOOND'} — The Future of Clean Is Here`;
    renderHomePage(appEl);
  } else if (pathname === '/shop') {
    document.title = 'Shop All Editions | BOOND';
    renderShopPage(appEl, query);
  } else if (pathname === '/collections') {
    document.title = 'Collections Lookbook | BOOND';
    renderCollectionsPage(appEl);
  } else if (pathname.startsWith('/products/')) {
    const slug = decodeURIComponent(pathname.slice('/products/'.length).split('/')[0]);
    await renderProductDetailPage(appEl, slug, navigate);
  } else if (pathname === '/story') {
    document.title = 'Our Story | BOOND';
    renderStoryPage(appEl);
  } else if (pathname === '/why-boond') {
    document.title = 'Why BOOND? | BOOND';
    renderWhyPage(appEl);
  } else if (pathname === '/contact') {
    document.title = 'Contact Us | BOOND';
    renderContactPage(appEl);
  } else if (pathname.startsWith('/policies/')) {
    const slug = pathname.slice('/policies/'.length).split('/')[0];
    document.title = 'Store Policy | BOOND';
    renderPolicyPage(appEl, slug);
  } else if (pathname === '/cart') {
    document.title = 'Your Cart | BOOND';
    await renderCartPage(appEl);
  } else if (pathname === '/checkout') {
    document.title = 'Checkout | BOOND';
    await renderCheckoutPage(appEl, navigate);
  } else if (pathname === '/track') {
    document.title = 'Track Order | BOOND';
    renderTrackPage(appEl, query);
  } else if (pathname === '/account') {
    document.title = 'My Account | BOOND';
    await renderAccountPage(appEl, navigate, query);
  } else {
    appEl.innerHTML = `
      <section class="section">
        <div class="container">
          <div class="empty-state-box">
            <h1>Page Not Found</h1>
            <p class="muted">We couldn't find that page. Let's get you back to fresh pocket soaps!</p>
            <a href="/" data-link class="btn btn--primary">Back to Home</a>
          </div>
        </div>
      </section>
    `;
  }

  hydrateProgressiveImages(appEl);
  refreshReveals();
}

export function navigate(to) {
  if (to === window.location.pathname + window.location.search) {
    renderRoute();
    return;
  }
  window.history.pushState({}, '', to);
  renderRoute();
}

function createDrawerController(drawerEl) {
  if (!drawerEl) return { open: () => {}, close: () => {}, isOpen: () => false };
  let hideTimer = null;
  let lastTrigger = null;

  const open = (triggerEl = document.activeElement) => {
    closeAllOriginMenus({ restoreFocus: false });
    searchController?.close?.({ restoreFocus: false });
    window.clearTimeout(hideTimer);
    lastTrigger = triggerEl;
    drawerEl.hidden = false;
    window.requestAnimationFrame(() => {
      drawerEl.classList.add('is-open');
      const closeBtn = drawerEl.querySelector('.icon-btn');
      if (closeBtn) {
        try { closeBtn.focus({ preventScroll: true }); } catch { closeBtn.focus(); }
      }
    });
  };

  const close = ({ restoreFocus = false } = {}) => {
    if (drawerEl.hidden && !drawerEl.classList.contains('is-open')) return;
    drawerEl.classList.remove('is-open');
    window.clearTimeout(hideTimer);
    const delay = prefersReducedMotion() ? 160 : 420;
    hideTimer = window.setTimeout(() => {
      if (!drawerEl.classList.contains('is-open')) drawerEl.hidden = true;
    }, delay);
    if (restoreFocus && lastTrigger?.isConnected) {
      try { lastTrigger.focus({ preventScroll: true }); } catch { lastTrigger.focus(); }
    }
  };

  return { open, close, isOpen: () => drawerEl.classList.contains('is-open') };
}

function bindGlobalEvents() {
  const mobileDrawer = createDrawerController(document.getElementById('mobile-drawer'));
  const cartDrawer = createDrawerController(document.getElementById('cart-drawer'));

  // 1. Expandable Inline Header Search
  searchController = initSearchExpand({
    getProducts: () => state.products,
    onNavigate: navigate,
  });

  // 3. Sliding Pill Glide on Primary Header Navigation
  navLinksEl = document.querySelector('.nav-links');
  if (navLinksEl) {
    initPillTabs(navLinksEl, { itemSelector: '.nav-link', activeClass: 'is-active' });
  }

  // 5. Origin-Aware Account Dropdown Menu
  const accountBtn = document.getElementById('account-nav-btn');
  accountBtn?.addEventListener('click', () => {
    searchController?.close?.({ restoreFocus: false });
    if (state.user) {
      const items = [
        { label: 'My Account & Orders', href: '/account', spa: true },
        { label: 'Track Order', href: '/track', spa: true },
      ];
      if (state.user.role === 'admin') {
        items.push({ label: 'Admin Console', href: '/admin', spa: true, badge: 'Admin' });
      }
      items.push({ type: 'separator' });
      items.push({
        label: 'Sign Out',
        danger: true,
        onSelect: async () => {
          try {
            await api.post('/api/auth/logout');
          } catch {
            // Clear local session regardless
          }
          state.user = null;
          notify();
          toast('Signed out successfully.', 'info');
          navigate('/');
        },
      });
      openOriginMenu({
        trigger: accountBtn,
        align: 'end',
        ariaLabel: 'Account menu',
        headerHtml: `<strong>${escapeHtml(state.user.name || 'Customer')}</strong><span>${escapeHtml(state.user.email || '')}</span>`,
        items,
      });
    } else {
      openOriginMenu({
        trigger: accountBtn,
        align: 'end',
        ariaLabel: 'Account menu',
        items: [
          { label: 'Sign In', href: '/account?mode=login', spa: true },
          { label: 'Create Account', href: '/account?mode=register', spa: true },
          { type: 'separator' },
          { label: 'Track an Order', href: '/track', spa: true },
          { label: 'Admin Console', href: '/admin', spa: true },
        ],
      });
    }
  });

  // SPA link delegation
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      mobileDrawer.close({ restoreFocus: false });
      if (link.hasAttribute('data-close-cart')) cartDrawer.close({ restoreFocus: false });
      searchController?.close?.({ restoreFocus: false });
      closeAllOriginMenus({ restoreFocus: false });
      navigate(link.getAttribute('href'));
      return;
    }

    // 6. Button-to-Progress Add to Cart (strict real state — no fake delays)
    const addBtn = e.target.closest('[data-add-to-cart]');
    if (addBtn && !addBtn.disabled) {
      const pid = Number(addBtn.dataset.addToCart);
      const product = state.products.find((p) => p.id === pid);
      if (!product) return;
      const result = addToCart(product, { quantity: 1, openDrawer: true });
      if (!result.added) return;
      if (result.promise) {
        runButtonProgress(addBtn, () => result.promise, {
          loadingText: 'Adding...',
          successText: 'Added',
          errorText: 'Retry',
          holdSuccessMs: 900,
        }).catch(() => {});
      } else {
        flashButtonSuccess(addBtn, 'Added', 900);
      }
    }
  });

  window.addEventListener('popstate', renderRoute);

  // Promo close
  document.getElementById('promo-bar-close')?.addEventListener('click', () => {
    document.getElementById('promo-bar').hidden = true;
    sessionStorage.setItem('boond_promo_dismissed', '1');
  });

  // Mobile drawer
  const mobileDrawerEl = document.getElementById('mobile-drawer');
  document.getElementById('mobile-menu-open')?.addEventListener('click', (e) => mobileDrawer.open(e.currentTarget));
  document.getElementById('mobile-menu-close')?.addEventListener('click', () => mobileDrawer.close({ restoreFocus: true }));
  mobileDrawerEl?.addEventListener('click', (e) => { if (e.target === mobileDrawerEl) mobileDrawer.close({ restoreFocus: true }); });

  // Cart drawer
  const cartDrawerEl = document.getElementById('cart-drawer');
  const openCart = (trigger) => { renderCartDrawer(); cartDrawer.open(trigger); };
  document.getElementById('cart-open')?.addEventListener('click', (e) => openCart(e.currentTarget));
  document.getElementById('cart-close')?.addEventListener('click', () => cartDrawer.close({ restoreFocus: true }));
  cartDrawerEl?.addEventListener('click', (e) => { if (e.target === cartDrawerEl) cartDrawer.close({ restoreFocus: true }); });
  window.addEventListener('boond:open-cart', () => openCart(document.getElementById('cart-open')));

  // Newsletter form with Button-to-Progress
  document.getElementById('newsletter-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = document.getElementById('newsletter-msg');
    const btn = f.querySelector('button[type="submit"]');
    try {
      await runButtonProgress(
        btn,
        async () => {
          const res = await api.post('/api/newsletter', { email: f.email.value.trim() });
          f.reset();
          if (msg) msg.textContent = res.message;
          toast('Subscribed to BOOND updates!', 'success');
        },
        { loadingText: 'Joining...', successText: 'Joined', errorText: 'Retry' }
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Escape closes top-most overlay in clean priority order
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (searchController?.isOpen?.()) {
      searchController.close({ restoreFocus: true });
      return;
    }
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot && !modalRoot.hidden) {
      tryCloseModal();
      return;
    }
    if (cartDrawer.isOpen()) {
      cartDrawer.close({ restoreFocus: true });
      return;
    }
    if (mobileDrawer.isOpen()) {
      mobileDrawer.close({ restoreFocus: true });
    }
  });
}

async function init() {
  subscribe(updateChromeFromState);
  bindGlobalEvents();
  try {
    await bootstrapStore();
  } catch (err) {
    if (!window.location.pathname.startsWith('/admin')) {
      appEl.innerHTML = `<section class="section"><div class="container"><div class="empty-state-box"><h2>Unable to connect to store</h2><p class="muted">${escapeHtml(err.message)}</p></div></div></section>`;
      return;
    }
  }
  initParallaxAndReveals();
  await renderRoute();
}

init();
