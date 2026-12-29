import { api } from './api.js';
import { toast, analyticsTrack } from './utils.js';
import { springImpulse } from './motion.js';

const CART_KEY = 'boond_cart_v1';
const COUPON_KEY = 'boond_coupon_v1';
const WISHLIST_KEY = 'boond_wishlist_v1';

export const state = {
  settings: null,
  categories: [],
  products: [],
  reviews: [],
  user: null,
  cart: loadLocalArray(CART_KEY),
  wishlistIds: loadLocalArray(WISHLIST_KEY).map(Number).filter((n) => n > 0),
  couponCode: localStorage.getItem(COUPON_KEY) || '',
  loaded: false,
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notify() {
  for (const fn of listeners) fn(state);
}

function loadLocalArray(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocal(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota issues
  }
}

export function setCouponCode(code) {
  state.couponCode = (code || '').trim().toUpperCase();
  if (state.couponCode) localStorage.setItem(COUPON_KEY, state.couponCode);
  else localStorage.removeItem(COUPON_KEY);
  notify();
}

let syncTimer = null;
function buildServerCartPayload() {
  return {
    items: state.cart.map((i) => ({
      product_id: i.product_id,
      variant_label: i.variant_label,
      quantity: i.quantity,
    })),
  };
}

function scheduleServerCartSync() {
  if (!state.user) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    api.put('/api/cart', buildServerCartPayload()).catch(() => {});
  }, 250);
}

export async function syncServerCartNow() {
  if (!state.user) return null;
  clearTimeout(syncTimer);
  return api.put('/api/cart', buildServerCartPayload());
}

export async function bootstrapStore() {
  const data = await api.get('/api/storefront');
  state.settings = data.settings;
  state.categories = data.categories;
  state.products = data.products;
  state.reviews = data.reviews;
  state.user = data.user;
  state.loaded = true;

  if (data.user && Array.isArray(data.wishlist_ids)) {
    state.wishlistIds = [...new Set([...state.wishlistIds, ...data.wishlist_ids.map(Number)])];
    saveLocal(WISHLIST_KEY, state.wishlistIds);
  }

  // Refresh cart item metadata against live DB products
  state.cart = state.cart
    .map((ci) => {
      const live = state.products.find((p) => p.id === ci.product_id);
      if (!live) return null;
      const vMatch = live.variants?.find((v) => v.label === ci.variant_label);
      return {
        ...ci,
        slug: live.slug,
        name: live.name,
        image_url: live.image_url,
        unit_price_inr: vMatch ? Number(vMatch.price_inr) : Number(live.price_inr),
        stock: live.stock,
        quantity: Math.max(1, Math.min(ci.quantity, Math.max(1, live.stock))),
      };
    })
    .filter(Boolean);
  saveLocal(CART_KEY, state.cart);
  notify();
}

export async function refreshStorefront() {
  return bootstrapStore();
}

export async function mergeServerCartOnLogin() {
  if (!state.user) return;
  try {
    const [cartRes, wishRes] = await Promise.all([
      api.get('/api/cart'),
      api.get('/api/wishlist').catch(() => ({ product_ids: [] })),
    ]);
    if (Array.isArray(cartRes.items) && cartRes.items.length) {
      for (const sItem of cartRes.items) {
        const existing = state.cart.find(
          (i) => i.product_id === sItem.product_id && i.variant_label === sItem.variant_label
        );
        if (existing) existing.quantity = Math.max(existing.quantity, sItem.quantity);
        else state.cart.push(sItem);
      }
      saveLocal(CART_KEY, state.cart);
    }
    const localWishes = [...state.wishlistIds];
    const serverWishes = Array.isArray(wishRes.product_ids) ? wishRes.product_ids.map(Number) : [];
    for (const pid of localWishes) {
      if (!serverWishes.includes(pid)) {
        api.post('/api/wishlist', { product_id: pid }).catch(() => {});
      }
    }
    state.wishlistIds = [...new Set([...localWishes, ...serverWishes])];
    saveLocal(WISHLIST_KEY, state.wishlistIds);
    scheduleServerCartSync();
    notify();
  } catch {
    // Non-blocking
  }
}

// Wishlist API
export function isWishlisted(productId) {
  return state.wishlistIds.includes(Number(productId));
}

export async function toggleWishlist(productId, triggerBtn = null) {
  const pid = Number(productId);
  if (!pid) return false;
  const saved = isWishlisted(pid);
  if (saved) {
    state.wishlistIds = state.wishlistIds.filter((id) => id !== pid);
  } else {
    state.wishlistIds = [pid, ...state.wishlistIds];
  }
  saveLocal(WISHLIST_KEY, state.wishlistIds);
  notify();

  if (triggerBtn) {
    triggerBtn.classList.toggle('is-saved', !saved);
    triggerBtn.setAttribute('aria-pressed', !saved ? 'true' : 'false');
    springImpulse(triggerBtn, { fromScale: saved ? 0.86 : 1.28, toScale: 1, dampingRatio: 0.62, response: 0.34 });
  }

  const product = state.products.find((p) => p.id === pid);
  toast(
    !saved
      ? `${product?.name || 'Edition'} saved to wishlist`
      : `${product?.name || 'Edition'} removed from wishlist`,
    !saved ? 'success' : 'info'
  );

  if (state.user) {
    try {
      if (saved) await api.del(`/api/wishlist/${pid}`);
      else await api.post('/api/wishlist', { product_id: pid });
    } catch (err) {
      // Revert on server failure
      if (saved) state.wishlistIds = [pid, ...state.wishlistIds];
      else state.wishlistIds = state.wishlistIds.filter((id) => id !== pid);
      saveLocal(WISHLIST_KEY, state.wishlistIds);
      notify();
      toast(err.message || 'Could not sync wishlist.', 'error');
    }
  }
  return !saved;
}

export function getCartCount() {
  return state.cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
}

export function getCartSubtotal() {
  return state.cart.reduce((sum, i) => sum + Number(i.unit_price_inr || 0) * Number(i.quantity || 0), 0);
}

export function addToCart(product, { variantLabel = '', quantity = 1, openDrawer = true } = {}) {
  if (!product || product.stock <= 0) {
    toast('Sorry, this edition is currently out of stock.', 'error');
    return { added: false, synced: false, promise: null };
  }
  const chosenVariant = variantLabel || product.variants?.[0]?.label || 'Standard Pack';
  const vMatch = product.variants?.find((v) => v.label === chosenVariant);
  const price = vMatch ? Number(vMatch.price_inr) : Number(product.price_inr);
  const prevCart = state.cart.map((i) => ({ ...i }));

  const existing = state.cart.find(
    (i) => i.product_id === product.id && i.variant_label === chosenVariant
  );
  if (existing) {
    const nextQty = Math.min(product.stock, existing.quantity + quantity);
    if (nextQty === existing.quantity) {
      toast(`Maximum available stock (${product.stock}) reached in bag.`, 'error');
      return { added: false, synced: false, promise: null };
    }
    existing.quantity = nextQty;
  } else {
    state.cart.push({
      product_id: product.id,
      slug: product.slug,
      name: product.name,
      image_url: product.image_url,
      variant_label: chosenVariant,
      unit_price_inr: price,
      stock: product.stock,
      quantity: Math.min(product.stock, Math.max(1, quantity)),
    });
  }
  saveLocal(CART_KEY, state.cart);

  const finishSuccess = () => {
    notify();
    bumpCartBadge();
    toast(`${product.name} added to your bag`, 'success');
    analyticsTrack('add_to_cart', { item_name: product.name, value: price, quantity });
    if (openDrawer) {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('boond:open-cart'));
      }, 170);
    }
  };

  if (state.user) {
    const promise = syncServerCartNow()
      .then(() => {
        finishSuccess();
        return { added: true, synced: true };
      })
      .catch((err) => {
        state.cart = prevCart;
        saveLocal(CART_KEY, state.cart);
        notify();
        toast(err.message || 'Could not update your bag. Please try again.', 'error');
        throw err;
      });
    return { added: true, synced: true, promise };
  }

  finishSuccess();
  return { added: true, synced: false, promise: null };
}

export function updateCartQty(productId, variantLabel, delta) {
  const idx = state.cart.findIndex((i) => i.product_id === productId && i.variant_label === variantLabel);
  if (idx < 0) return;
  const item = state.cart[idx];
  const next = item.quantity + delta;
  if (next <= 0) {
    state.cart.splice(idx, 1);
  } else {
    const live = state.products.find((p) => p.id === productId);
    const maxStock = live ? live.stock : item.stock || 50;
    if (next > maxStock) {
      toast(`Only ${maxStock} left in stock.`, 'error');
      return;
    }
    item.quantity = next;
  }
  saveLocal(CART_KEY, state.cart);
  scheduleServerCartSync();
  notify();
}

export function removeFromCart(productId, variantLabel) {
  state.cart = state.cart.filter((i) => !(i.product_id === productId && i.variant_label === variantLabel));
  saveLocal(CART_KEY, state.cart);
  scheduleServerCartSync();
  notify();
}

export function clearCart() {
  state.cart = [];
  setCouponCode('');
  saveLocal(CART_KEY, state.cart);
  scheduleServerCartSync();
  notify();
}

function bumpCartBadge() {
  const badge = document.getElementById('cart-badge');
  const pill = document.getElementById('cart-open');
  if (badge) springImpulse(badge, { fromScale: 1.45, toScale: 1, dampingRatio: 0.62, response: 0.36 });
  if (pill) springImpulse(pill, { fromScale: 1.08, toScale: 1, dampingRatio: 0.72, response: 0.32 });
}
