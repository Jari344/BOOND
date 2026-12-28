let rafId = null;
let revealObserver = null;
const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initParallaxAndReveals() {
  // Sticky header shadow
  const header = document.getElementById('site-header');
  const onScrollHeader = () => {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 18);
  };
  window.addEventListener('scroll', onScrollHeader, { passive: true });
  onScrollHeader();

  // Scroll-driven GPU parallax using translate3d
  const updateParallax = () => {
    rafId = null;
    if (prefersReduced()) return;
    const vh = window.innerHeight || 800;
    const nodes = document.querySelectorAll('[data-parallax]');
    for (const el of nodes) {
      const speed = Number(el.dataset.parallax || 0.12);
      const rect = el.getBoundingClientRect();
      const centerOffset = rect.top + rect.height / 2 - vh / 2;
      const shift = Math.max(-70, Math.min(70, centerOffset * speed));
      const rotate = el.dataset.parallaxRotate ? centerOffset * Number(el.dataset.parallaxRotate) : 0;
      el.style.transform = rotate
        ? `translate3d(0, ${shift.toFixed(1)}px, 0) rotate(${rotate.toFixed(2)}deg)`
        : `translate3d(0, ${shift.toFixed(1)}px, 0)`;
    }
  };

  window.addEventListener(
    'scroll',
    () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateParallax);
    },
    { passive: true }
  );
  window.addEventListener('resize', () => {
    if (!rafId) rafId = window.requestAnimationFrame(updateParallax);
  });

  refreshReveals();
  updateParallax();
}

export function refreshReveals() {
  if (revealObserver) revealObserver.disconnect();
  const els = document.querySelectorAll('.reveal');
  if (prefersReduced() || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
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
    { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
  );
  els.forEach((el) => revealObserver.observe(el));

  // Trigger initial parallax position for newly rendered views
  if (!prefersReduced()) {
    window.requestAnimationFrame(() => window.dispatchEvent(new Event('scroll')));
  }
}
