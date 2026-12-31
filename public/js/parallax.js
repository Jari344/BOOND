/**
 * BOOND — Scroll-Linked Parallax, Adaptive Liquid Glass Surface & Staggered Reveal Engine
 * GPU-composited transforms (translate3d / rotate / scale) driven by requestAnimationFrame lerp.
 */
import { observeRollingNumbers } from './motion.js';

let rafId = null;
let revealObserver = null;
let currentScroll = 0;
let targetScroll = 0;
let initialized = false;
let cachedMaxScroll = 1;
let cachedVh = 800;
let cachedMobileFactor = 1;
let lastPromoScrolled = null;
let lastHeaderDark = null;

const prefersReduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => window.innerWidth <= 820;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function cacheViewportMetrics() {
  cachedVh = Math.max(400, window.innerHeight || 800);
  cachedMobileFactor = isMobile() ? 0.5 : 1;
  cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - cachedVh);
}

function updateScrollProgressAndHeader(scrollY) {
  const progress = clamp(scrollY / cachedMaxScroll, 0, 1);

  const bar = document.getElementById('scroll-progress');
  if (bar) bar.style.transform = `scaleX(${progress.toFixed(4)})`;

  const promoScrolled = scrollY > 36;
  if (promoScrolled !== lastPromoScrolled) {
    lastPromoScrolled = promoScrolled;
    document.body.classList.toggle('is-promo-scrolled', promoScrolled);
  }

  const header = document.getElementById('site-header');
  if (header) {
    let isDark = false;
    // On the dark full-bleed Shop exhibition, skip per-frame getBoundingClientRect() scans
    if (document.body.classList.contains('is-shop-exhibition')) {
      isDark = true;
    } else {
      const probeY = 44;
      const darkSections = document.querySelectorAll('.ed-hero, .page-hero, .ed-story, .col-band:nth-child(odd), .site-footer, [data-header-surface="dark"]');
      for (const sec of darkSections) {
        const r = sec.getBoundingClientRect();
        if (r.top <= probeY && r.bottom >= probeY) {
          isDark = true;
          break;
        }
      }
    }
    if (isDark !== lastHeaderDark) {
      lastHeaderDark = isDark;
      header.classList.toggle('site-header--dark', isDark);
      header.classList.toggle('site-header--light', !isDark);
      header.dataset.surface = isDark ? 'dark' : 'light';
    }
  }
  return progress;
}

function updateHeroLayers(scrollY, mobileFactor) {
  const hero = document.querySelector('.ed-hero');
  if (!hero) return 0;

  const h = Math.max(480, hero.offsetHeight);
  const local = clamp(scrollY / h, 0, 1.3);
  const effectiveY = Math.min(scrollY, h * 1.3);

  const nodes = hero.querySelectorAll('[data-hero-parallax]');
  for (const el of nodes) {
    const speed = Number(el.dataset.heroParallax || 1);
    const driftX = Number(el.dataset.heroDriftX || 0) * mobileFactor;
    const rotDeg = Number(el.dataset.heroRotate || 0);
    const scaleAmt = Number(el.dataset.heroScale || 0);
    const baseRot = Number(el.dataset.baseRotate || 0);

    const lagOffset = (1 - speed) * 0.6 * effectiveY * (mobileFactor === 1 ? 1 : 0.55);
    const tx = driftX * local;
    const rot = baseRot + rotDeg * local;
    const sc = 1 + scaleAmt * local;

    el.style.transform = `translate3d(${tx.toFixed(1)}px, ${lagOffset.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
  }
  return nodes.length;
}

function updateSectionParallax(vh, mobileFactor) {
  const nodes = document.querySelectorAll('[data-parallax], [data-parallax-x], [data-parallax-rotate], [data-parallax-scale]');
  const mult = mobileFactor === 1 ? 1 : 0.45;

  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom < -vh * 0.6 || rect.top > vh * 1.6) continue;

    const p = clamp((rect.top + rect.height / 2 - vh / 2) / (vh * 0.85), -1.2, 1.2);
    const speedY = Number(el.dataset.parallax || 0);
    const speedX = Number(el.dataset.parallaxX || 0);
    const rotMax = Number(el.dataset.parallaxRotate || 0);
    const scaleAmt = Number(el.dataset.parallaxScale || 0);
    const baseRot = Number(el.dataset.baseRotate || 0);

    const ty = clamp(p * speedY * 140 * mult, -130, 130);
    const tx = clamp(p * speedX * 140 * mult, -150, 150);
    const rot = baseRot + p * rotMax * mult;
    const sc = 1 + (1 - Math.min(1, Math.abs(p))) * scaleAmt;

    el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
  }
  return nodes.length;
}

function updateScrollLitWords(vh) {
  const blocks = document.querySelectorAll('[data-scroll-words]');
  for (const block of blocks) {
    const rect = block.getBoundingClientRect();
    const start = vh * 0.9;
    const end = vh * 0.25;
    const progress = clamp((start - rect.top) / Math.max(1, start - end), 0, 1);
    const words = block.querySelectorAll('.scroll-word');
    const litCount = Math.floor(progress * (words.length + 1));
    for (let i = 0; i < words.length; i++) {
      words[i].classList.toggle('is-lit', i < litCount);
    }
  }
}

function renderFrame() {
  rafId = null;
  if (prefersReduced()) {
    updateScrollProgressAndHeader(window.scrollY || 0);
    document.querySelectorAll('.scroll-word').forEach((w) => w.classList.add('is-lit'));
    return;
  }

  targetScroll = window.scrollY || window.pageYOffset || 0;

  // On /shop, the exhibition engine owns scroll choreography directly (single rAF loop)
  if (document.body.classList.contains('is-shop-exhibition')) {
    currentScroll = targetScroll;
    updateScrollProgressAndHeader(targetScroll);
    return;
  }

  const diff = targetScroll - currentScroll;
  currentScroll = Math.abs(diff) < 0.35 ? targetScroll : currentScroll + diff * 0.16;

  updateScrollProgressAndHeader(currentScroll);
  updateHeroLayers(currentScroll, cachedMobileFactor);
  updateSectionParallax(cachedVh, cachedMobileFactor);
  updateScrollLitWords(cachedVh);

  if (Math.abs(targetScroll - currentScroll) >= 0.35) {
    rafId = window.requestAnimationFrame(renderFrame);
  }
}

function scheduleTick() {
  if (!rafId) rafId = window.requestAnimationFrame(renderFrame);
}

function handleResize() {
  cacheViewportMetrics();
  scheduleTick();
}

export function initParallaxAndReveals() {
  if (!initialized) {
    initialized = true;
    currentScroll = window.scrollY || 0;
    targetScroll = currentScroll;
    cacheViewportMetrics();
    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
  }
  refreshReveals();
  renderFrame();
}

export function refreshReveals() {
  if (revealObserver) revealObserver.disconnect();
  lastHeaderDark = null;
  cacheViewportMetrics();
  const els = document.querySelectorAll('.reveal');
  // Assign gentle staggered delays within sibling grids (30–60ms capped)
  const parentCount = new WeakMap();
  els.forEach((el) => {
    const parent = el.parentElement;
    if (!parent) return;
    const idx = parentCount.get(parent) || 0;
    parentCount.set(parent, idx + 1);
    el.style.setProperty('--stagger-delay', `${Math.min(idx, 5) * 45}ms`);
  });

  if (prefersReduced() || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
    document.querySelectorAll('.scroll-word').forEach((w) => w.classList.add('is-lit'));
    observeRollingNumbers(document);
    scheduleTick();
    return;
  }

  revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
  );
  els.forEach((el) => revealObserver.observe(el));
  observeRollingNumbers(document);

  currentScroll = window.scrollY || 0;
  targetScroll = currentScroll;
  scheduleTick();
}
