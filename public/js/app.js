import { api } from './api.js';
import { state, bootstrapStore, subscribe, getCartCount, addToCart } from './store.js';
import { escapeHtml, formatINR, toast, tryCloseModal } from './utils.js';
import { initParallaxAndReveals, refreshReveals } from './parallax.js';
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
}

function updateActiveNav(pathname) {
  document.querySelectorAll('.nav-links .nav-link').forEach((a) => {
    const href = a.getAttribute('href');
    const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
    a.classList.toggle('is-active', active);
  });
}

async function renderRoute() {
  const pathname = window.location.pathname;
  const query = parseQuery(window.location.search);

  document.body.classList.toggle('is-admin', pathname.startsWith('/admin'));
  updateActiveNav(pathname);
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (pathname.startsWith('/admin')) {
    document.title = 'Admin Dashboard | BOOND';
    await renderAdminPage(appEl, navigate);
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
    await renderAccountPage(appEl, navigate);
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

function bindGlobalEvents() {
  // SPA link delegation
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      closeMobileMenu();
      if (link.hasAttribute('data-close-cart')) closeCartDrawer();
      closeSearch();
      navigate(link.getAttribute('href'));
      return;
    }

    const addBtn = e.target.closest('[data-add-to-cart]');
    if (addBtn) {
      const pid = Number(addBtn.dataset.addToCart);
      const product = state.products.find((p) => p.id === pid);
      if (product) addToCart(product, { quantity: 1, openDrawer: true });
    }
  });

  window.addEventListener('popstate', renderRoute);

  // Promo close
  document.getElementById('promo-bar-close')?.addEventListener('click', () => {
    document.getElementById('promo-bar').hidden = true;
    sessionStorage.setItem('boond_promo_dismissed', '1');
  });

  // Mobile drawer
  const mobileDrawer = document.getElementById('mobile-drawer');
  const openMobileMenu = () => { mobileDrawer.hidden = false; };
  const closeMobileMenu = () => { mobileDrawer.hidden = true; };
  document.getElementById('mobile-menu-open')?.addEventListener('click', openMobileMenu);
  document.getElementById('mobile-menu-close')?.addEventListener('click', closeMobileMenu);
  mobileDrawer?.addEventListener('click', (e) => { if (e.target === mobileDrawer) closeMobileMenu(); });

  // Cart drawer
  const cartDrawer = document.getElementById('cart-drawer');
  const openCartDrawer = () => { renderCartDrawer(); cartDrawer.hidden = false; };
  const closeCartDrawer = () => { cartDrawer.hidden = true; };
  document.getElementById('cart-open')?.addEventListener('click', openCartDrawer);
  document.getElementById('cart-close')?.addEventListener('click', closeCartDrawer);
  cartDrawer?.addEventListener('click', (e) => { if (e.target === cartDrawer) closeCartDrawer(); });
  window.addEventListener('boond:open-cart', openCartDrawer);

  // Search overlay
  const searchOverlay = document.getElementById('search-overlay');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const closeSearch = () => { searchOverlay.hidden = true; };
  const renderSearchHits = (q) => {
    const term = q.trim().toLowerCase();
    const hits = term
      ? state.products.filter((p) =>
          p.name.toLowerCase().includes(term) ||
          p.shape_style.toLowerCase().includes(term) ||
          p.short_description.toLowerCase().includes(term)
        )
      : state.products;
    if (!hits.length) {
      searchResults.innerHTML = '<p class="muted" style="padding:1rem;text-align:center;margin:0">No matching editions found.</p>';
      return;
    }
    searchResults.innerHTML = hits.map((p) => `
      <a href="/products/${encodeURIComponent(p.slug)}" data-link class="search-hit">
        <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" />
        <div style="flex:1">
          <strong style="color:var(--boond-navy);display:block">${escapeHtml(p.name)}</strong>
          <span class="muted" style="font-size:0.84rem">${escapeHtml(p.shape_style)}</span>
        </div>
        <strong>${formatINR(p.price_inr)}</strong>
      </a>
    `).join('');
  };
  document.getElementById('search-open')?.addEventListener('click', () => {
    searchOverlay.hidden = false;
    renderSearchHits(searchInput.value);
    setTimeout(() => searchInput.focus(), 50);
  });
  document.getElementById('search-close')?.addEventListener('click', closeSearch);
  searchOverlay?.addEventListener('click', (e) => { if (e.target === searchOverlay) closeSearch(); });
  searchInput?.addEventListener('input', (e) => renderSearchHits(e.target.value));

  // Newsletter form
  document.getElementById('newsletter-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = document.getElementById('newsletter-msg');
    try {
      const res = await api.post('/api/newsletter', { email: f.email.value.trim() });
      f.reset();
      if (msg) msg.textContent = res.message;
      toast('Subscribed to BOOND updates!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Escape closes overlays (respects unsaved-changes check on modals)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modalRoot = document.getElementById('modal-root');
      if (modalRoot && !modalRoot.hidden) {
        tryCloseModal();
        return;
      }
      closeMobileMenu();
      closeCartDrawer();
      closeSearch();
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
