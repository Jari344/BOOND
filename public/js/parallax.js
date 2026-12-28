/**
 * BOOND Continuous Scroll-Driven Parallax & Editorial Motion Engine
 * GPU-composited transforms (translate3d / rotate / scale) driven directly by window.scrollY
 * with smooth lerp damping, opposing horizontal drift, scroll-lit word reveals,
 * and full mobile + prefers-reduced-motion support.
 */

let rafId = null;
let revealObserver = null;
let currentScroll = 0;
let targetScroll = 0;
let initialized = false;

const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => window.innerWidth <= 880;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function updateScrollProgressAndHeader(scrollY) {
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const progress = clamp(scrollY / maxScroll, 0, 1);

  const bar = document.getElementById('scroll-progress');
  if (bar) bar.style.transform = `scaleX(${progress.toFixed(4)})`;

  const header = document.getElementById('site-header');
  if (header) {
    const hero = document.querySelector('.ed-hero, .page-hero');
    const heroBottom = hero ? hero.offsetTop + hero.offsetHeight - 80 : 120;
    header.classList.toggle('is-scrolled', scrollY > 16);
    header.classList.toggle('is-on-cream', !hero || scrollY > heroBottom);
  }
  return progress;
}

function updateHeroLayers(scrollY, mobileFactor) {
  const hero = document.querySelector('.ed-hero');
  if (!hero) return 0;

  const h = Math.max(480, hero.offsetHeight);
  const local = clamp(scrollY / h, 0, 1.4);
  const effectiveY = Math.min(scrollY, h * 1.35);

  const nodes = hero.querySelectorAll('[data-hero-parallax]');
  for (const el of nodes) {
    const speed = Number(el.dataset.heroParallax || 1);
    const driftX = Number(el.dataset.heroDriftX || 0) * mobileFactor;
    const rotDeg = Number(el.dataset.heroRotate || 0);
    const scaleAmt = Number(el.dataset.heroScale || 0);
    const baseRot = Number(el.dataset.baseRotate || 0);

    // Distinct vertical velocity per layer:
    //   speed < 1 (0.15, 0.35, 0.65) lags behind scroll (+Y relative to container)
    //   speed > 1 (1.15) races ahead of scroll (-Y relative to container)
    const lagOffset = (1 - speed) * 0.72 * effectiveY * (mobileFactor === 1 ? 1 : 0.62);
    const tx = driftX * local;
    const rot = baseRot + rotDeg * local;
    const sc = 1 + scaleAmt * local;

    el.style.transform = `translate3d(${tx.toFixed(1)}px, ${lagOffset.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
  }
  return nodes.length;
}

function updateSectionParallax(vh, mobileFactor) {
  const nodes = document.querySelectorAll('[data-parallax], [data-parallax-x], [data-parallax-rotate], [data-parallax-scale]');
  const mult = mobileFactor === 1 ? 1 : 0.52;

  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    // Skip elements very far away from viewport for smooth 60fps
    if (rect.bottom < -vh * 0.8 || rect.top > vh * 1.8) continue;

    // Normalized position: 0 when element center hits viewport center, -1 above, +1 below
    const p = clamp((rect.top + rect.height / 2 - vh / 2) / (vh * 0.85), -1.3, 1.3);

    const speedY = Number(el.dataset.parallax || 0);
    const speedX = Number(el.dataset.parallaxX || 0);
    const rotMax = Number(el.dataset.parallaxRotate || 0);
    const scaleAmt = Number(el.dataset.parallaxScale || 0);
    const baseRot = Number(el.dataset.baseRotate || 0);

    const ty = clamp(p * speedY * 180 * mult, -170, 170);
    const tx = clamp(p * speedX * 160 * mult, -180, 180);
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
    const end = vh * 0.22;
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
    updateScrollProgressAndHeader(window.scrollY);
    document.querySelectorAll('.scroll-word').forEach((w) => w.classList.add('is-lit'));
    return;
  }

  targetScroll = window.scrollY || window.pageYOffset || 0;
  // Smooth lerp toward target scroll position
  const diff = targetScroll - currentScroll;
  currentScroll = Math.abs(diff) < 0.35 ? targetScroll : currentScroll + diff * 0.16;

  const vh = window.innerHeight || 800;
  const mobileFactor = isMobile() ? 0.5 : 1;

  const progress = updateScrollProgressAndHeader(currentScroll);
  const heroCount = updateHeroLayers(currentScroll, mobileFactor);
  const secCount = updateSectionParallax(vh, mobileFactor);
  updateScrollLitWords(vh);

  window.__BOOND_PARALLAX__ = {
    scrollY: Number(currentScroll.toFixed(1)),
    progress: Number(progress.toFixed(4)),
    activeNodes: heroCount + secCount,
  };

  if (Math.abs(targetScroll - currentScroll) >= 0.35) {
    rafId = window.requestAnimationFrame(renderFrame);
  }
}

function scheduleTick() {
  if (!rafId) rafId = window.requestAnimationFrame(renderFrame);
}

export function initParallaxAndReveals() {
  if (!initialized) {
    initialized = true;
    currentScroll = window.scrollY || 0;
    targetScroll = currentScroll;
    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
  }
  refreshReveals();
  renderFrame();
}

export function refreshReveals() {
  if (revealObserver) revealObserver.disconnect();
  const els = document.querySelectorAll('.reveal');
  if (prefersReduced() || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
    document.querySelectorAll('.scroll-word').forEach((w) => w.classList.add('is-lit'));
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
    { threshold: 0.1, rootMargin: '0px 0px -24px 0px' }
  );
  els.forEach((el) => revealObserver.observe(el));

  // Snap current scroll right after route changes so hero parallax starts accurately
  currentScroll = window.scrollY || 0;
  targetScroll = currentScroll;
  scheduleTick();
}
