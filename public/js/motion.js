/**
 * BOOND — Apple-Inspired Fluid Spring Physics Engine
 * ---------------------------------------------------
 * Implements WWDC *Designing Fluid Interfaces* mechanics with zero dependencies:
 *  - Parameterized springs via `dampingRatio` (1.0 = critically damped, <1 = bouncy) & `response` (sec)
 *  - Interruptible re-targeting from live presentation value + continuous velocity handoff
 *  - Exponential momentum projection (`project(velocity, decelerationRate)`)
 *  - Progressive boundary resistance (`rubberband(overshoot, dimension)`)
 *  - Number-rolling spring statistics (tabular-nums safe)
 *  - 1:1 Pointer Events drag-to-dismiss sheet controller
 *  - Shared-element FLIP / View Transitions helper
 *  - Respects `prefers-reduced-motion` everywhere
 */

export const isReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * Apple's exact exponential-decay momentum projection function.
 */
export function projectMomentum(velocityPxPerSec, decelerationRate = 0.996) {
  return (velocityPxPerSec / 1000) * decelerationRate / (1 - decelerationRate);
}

/**
 * Soft boundary resistance (rubber-banding).
 */
export function rubberband(overshoot, dimension, constant = 0.55) {
  const abs = Math.abs(overshoot);
  const res = (abs * dimension * constant) / (dimension + constant * abs);
  return Math.sign(overshoot) * res;
}

/**
 * Converts Apple's designer parameters (dampingRatio, response) into physics stiffness & damping.
 */
function springParams(dampingRatio = 1.0, response = 0.36) {
  const omega = (2 * Math.PI) / Math.max(0.08, response);
  const stiffness = omega * omega;
  const damping = 2 * dampingRatio * omega;
  return { stiffness, damping };
}

/**
 * Drives a single scalar spring on requestAnimationFrame.
 * Interruptible: calling `.to(nextTarget)` mid-flight keeps live position AND velocity.
 */
export function createSpringValue(initial = 0, { dampingRatio = 1.0, response = 0.36, onUpdate, onRest } = {}) {
  let value = initial;
  let velocity = 0;
  let target = initial;
  let rafId = null;
  let lastTime = 0;
  let activeDamping = dampingRatio;
  let activeResponse = response;

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const step = (now) => {
    rafId = null;
    if (isReducedMotion()) {
      value = target;
      velocity = 0;
      onUpdate?.(value);
      onRest?.(value);
      return;
    }
    const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const { stiffness, damping } = springParams(activeDamping, activeResponse);
    // Sub-step twice for crisp numerical stability even with low response values
    const subDt = dt / 2;
    for (let i = 0; i < 2; i++) {
      const displacement = value - target;
      const accel = -stiffness * displacement - damping * velocity;
      velocity += accel * subDt;
      value += velocity * subDt;
    }

    onUpdate?.(value);

    const settled = Math.abs(value - target) < 0.08 && Math.abs(velocity) < 0.8;
    if (settled) {
      value = target;
      velocity = 0;
      onUpdate?.(value);
      onRest?.(value);
      return;
    }
    rafId = requestAnimationFrame(step);
  };

  return {
    get: () => value,
    getVelocity: () => velocity,
    setImmediate(v) {
      stop();
      value = v;
      target = v;
      velocity = 0;
      onUpdate?.(value);
    },
    to(nextTarget, opts = {}) {
      target = nextTarget;
      if (opts.velocity !== undefined) velocity = opts.velocity;
      if (opts.dampingRatio !== undefined) activeDamping = opts.dampingRatio;
      if (opts.response !== undefined) activeResponse = opts.response;
      if (isReducedMotion()) {
        stop();
        value = target;
        velocity = 0;
        onUpdate?.(value);
        onRest?.(value);
        return;
      }
      if (rafId === null) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(step);
      }
    },
    stop,
  };
}

/**
 * Tactile spring pop (scale impulse) on any element — e.g. cart badge, wishlist heart, qty stepper.
 */
export function springImpulse(el, { fromScale = 1.24, toScale = 1, dampingRatio = 0.68, response = 0.34 } = {}) {
  if (!el || isReducedMotion()) return;
  el.style.willChange = 'transform';
  const spring = createSpringValue(fromScale, {
    dampingRatio,
    response,
    onUpdate: (v) => {
      el.style.transform = `scale(${v.toFixed(4)})`;
    },
    onRest: () => {
      el.style.transform = '';
      el.style.willChange = '';
    },
  });
  spring.to(toScale);
}

/**
 * Animation #10: Number-rolling spring statistics.
 * Reads elements with `[data-roll-number]` (numeric value) and optional prefix/suffix/decimals.
 */
export function rollNumberElement(el, targetValue, { prefix = '', suffix = '', decimals = 0, formatInr = false } = {}) {
  if (!el) return;
  const end = Number(targetValue || 0);
  const format = (n) => {
    const val = decimals > 0 ? Number(n.toFixed(decimals)) : Math.round(n);
    if (formatInr) {
      return '₹' + Math.max(0, val).toLocaleString('en-IN', {
        minimumFractionDigits: decimals > 0 ? decimals : 0,
        maximumFractionDigits: decimals,
      });
    }
    return `${prefix}${val.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
  };

  if (isReducedMotion() || !Number.isFinite(end)) {
    el.textContent = format(end);
    return;
  }

  const start = Number(el.dataset.rollFrom ?? 0);
  el.dataset.rollFrom = String(end);
  const duration = 680;
  const t0 = performance.now();

  const tick = (now) => {
    if (!el.isConnected) return;
    const p = Math.min(1, (now - t0) / duration);
    // Strong ease-out quartic curve matching iOS counter deceleration
    const eased = 1 - Math.pow(1 - p, 4);
    const cur = start + (end - start) * eased;
    el.textContent = format(p >= 1 ? end : cur);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function observeRollingNumbers(root = document) {
  const els = root.querySelectorAll('[data-roll-number]');
  if (!els.length) return;
  const run = (el) => {
    if (el.dataset.rollDone === '1') return;
    el.dataset.rollDone = '1';
    const target = Number(el.dataset.rollNumber || 0);
    const formatInr = el.dataset.rollFormat === 'inr';
    const decimals = Number(el.dataset.rollDecimals || 0);
    const prefix = el.dataset.rollPrefix || '';
    const suffix = el.dataset.rollSuffix || '';
    rollNumberElement(el, target, { prefix, suffix, decimals, formatInr });
  };
  if (isReducedMotion() || !('IntersectionObserver' in window)) {
    els.forEach(run);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          run(entry.target);
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.25 }
  );
  els.forEach((el) => io.observe(el));
}

/**
 * Animation #9: 1:1 Pointer Events drag-to-dismiss for the right-side Cart Bag Drawer
 * (tracks finger horizontally, rubber-bands left, projects momentum on release).
 */
export function bindHorizontalDismissDrag(panelEl, { onDismiss, direction = 'right' } = {}) {
  if (!panelEl || panelEl.dataset.dragDismissBound === '1') return;
  panelEl.dataset.dragDismissBound = '1';

  let dragging = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let lockedAxis = null; // 'x' | 'y'
  let offsetX = 0;
  let samples = [];

  const spring = createSpringValue(0, {
    dampingRatio: 0.92,
    response: 0.34,
    onUpdate: (v) => {
      if (v === 0 && !dragging) {
        panelEl.style.transform = '';
      } else {
        panelEl.style.transform = `translate3d(${v.toFixed(1)}px, 0, 0)`;
      }
    },
    onRest: (v) => {
      if (!dragging && Math.abs(v) < 1) {
        panelEl.style.transform = '';
        panelEl.style.transition = '';
      }
    },
  });

  const sign = direction === 'right' ? 1 : -1;

  panelEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Ignore drags starting on interactive inputs/buttons/quantity controls
    if (e.target.closest('button, a, input, select, textarea, .qty-pill')) return;
    if (dragging) return;
    dragging = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    offsetX = 0;
    lockedAxis = null;
    samples = [{ x: e.clientX, t: performance.now() }];
  });

  panelEl.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!lockedAxis) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15 && dx * sign > 0) {
        lockedAxis = 'x';
        spring.stop();
        panelEl.style.transition = 'none';
        try { panelEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      } else {
        lockedAxis = 'y';
        dragging = false;
        return;
      }
    }

    const now = performance.now();
    samples.push({ x: e.clientX, t: now });
    if (samples.length > 5) samples.shift();

    const width = Math.max(240, panelEl.offsetWidth || 380);
    if (dx * sign >= 0) {
      offsetX = dx;
    } else {
      offsetX = rubberband(dx, width * 0.4, 0.35);
    }
    panelEl.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
  });

  const finishDrag = (cancelled = false) => {
    if (!dragging) return;
    dragging = false;
    pointerId = null;
    if (lockedAxis !== 'x') return;

    if (cancelled) {
      spring.setImmediate(offsetX);
      spring.to(0, { dampingRatio: 1.0, response: 0.32 });
      return;
    }

    let vx = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = Math.max(0.012, (last.t - first.t) / 1000);
      if (performance.now() - last.t < 90) {
        vx = (last.x - first.x) / dt;
      }
    }

    const width = Math.max(240, panelEl.offsetWidth || 380);
    const projected = offsetX + projectMomentum(vx, 0.992);
    const shouldDismiss = (projected * sign) > width * 0.36 || (offsetX * sign) > width * 0.42;

    panelEl.style.transition = '';
    if (shouldDismiss) {
      panelEl.style.transform = '';
      onDismiss?.();
    } else {
      spring.setImmediate(offsetX);
      spring.to(0, { velocity: vx, dampingRatio: 0.88, response: 0.36 });
    }
  };

  panelEl.addEventListener('pointerup', (e) => {
    if (e.pointerId === pointerId) finishDrag(false);
  });
  panelEl.addEventListener('pointercancel', (e) => {
    if (e.pointerId === pointerId) finishDrag(true);
  });
}

/**
 * Animation #3: Shared-element handoff cache.
 * Records the clicked product card/cutout bounding rect so the PDP hero image can smoothly
 * morph/fly from the card's exact position on screen (plus native View Transitions API where available).
 */
let pendingSharedTransition = null;

export function captureSharedProductOrigin(sourceEl, slug) {
  if (!sourceEl || isReducedMotion()) {
    pendingSharedTransition = null;
    return;
  }
  const img = sourceEl.tagName === 'IMG' ? sourceEl : sourceEl.querySelector('img');
  if (!img) return;
  const rect = img.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  pendingSharedTransition = {
    slug,
    src: img.currentSrc || img.src,
    rect: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    },
    radius: getComputedStyle(img).borderRadius || '12px',
    ts: performance.now(),
  };
}

export function playSharedProductArrival(targetImg, slug) {
  const origin = pendingSharedTransition;
  if (!origin || origin.slug !== slug || performance.now() - origin.ts > 2200 || !targetImg || isReducedMotion()) {
    pendingSharedTransition = null;
    return;
  }
  pendingSharedTransition = null;

  requestAnimationFrame(() => {
    const dest = targetImg.getBoundingClientRect();
    if (dest.width < 20 || dest.height < 20) return;

    const dx = origin.rect.left - dest.left;
    const dy = origin.rect.top - dest.top;
    const sx = origin.rect.width / dest.width;
    const sy = origin.rect.height / dest.height;

    const ghost = document.createElement('img');
    ghost.src = origin.src;
    ghost.alt = '';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = `
      position: fixed;
      left: ${dest.left}px;
      top: ${dest.top}px;
      width: ${dest.width}px;
      height: ${dest.height}px;
      object-fit: cover;
      border-radius: ${origin.radius};
      transform-origin: top left;
      transform: translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy});
      z-index: 190;
      pointer-events: none;
      box-shadow: 0 24px 54px rgba(0, 0, 0, 0.28);
      will-change: transform, opacity;
    `;
    document.body.appendChild(ghost);
    targetImg.style.opacity = '0';

    const start = performance.now();
    const anim = ghost.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 1 },
        { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
      ],
      {
        duration: 460,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      }
    );

    const finish = () => {
      targetImg.style.opacity = '';
      ghost.remove();
    };
    anim.onfinish = finish;
    anim.oncancel = finish;
    setTimeout(() => {
      if (ghost.isConnected && performance.now() - start >= 450) finish();
    }, 560);
  });
}

/**
 * Animation #2: Smooth SPA route transitions using View Transitions API when supported,
 * with a crisp compositor fade/lift fallback.
 */
export async function runPageTransition(renderFn) {
  if (isReducedMotion()) {
    await renderFn();
    return;
  }
  const main = document.getElementById('app');
  if (typeof document.startViewTransition === 'function' && main) {
    try {
      const vt = document.startViewTransition(async () => {
        await renderFn();
      });
      await vt.updateCallbackDone;
      return;
    } catch {
      // Fallback below
    }
  }
  await renderFn();
  if (main) {
    main.classList.remove('page-enter');
    void main.offsetWidth;
    main.classList.add('page-enter');
  }
}

/**
 * Animation #15: Smooth Accordion Expansion for `<details class="faq-item">`.
 * Measures real height cleanly so opening and closing both animate smoothly at 60 FPS.
 */
export function bindSmoothAccordions(root = document) {
  root.querySelectorAll('details.smooth-accordion').forEach((details) => {
    if (details.dataset.accBound === '1') return;
    details.dataset.accBound = '1';
    const summary = details.querySelector('summary');
    const body = details.querySelector('.accordion-panel');
    if (!summary || !body) return;

    summary.addEventListener('click', (e) => {
      if (isReducedMotion()) return;
      e.preventDefault();

      const isOpen = details.hasAttribute('open');
      if (isOpen) {
        const startH = body.scrollHeight;
        body.style.height = `${startH}px`;
        body.style.overflow = 'hidden';
        requestAnimationFrame(() => {
          body.classList.add('is-animating');
          body.style.height = '0px';
          body.style.opacity = '0';
        });
        window.setTimeout(() => {
          details.removeAttribute('open');
          body.classList.remove('is-animating');
          body.style.height = '';
          body.style.opacity = '';
          body.style.overflow = '';
        }, 250);
      } else {
        details.setAttribute('open', '');
        const endH = body.scrollHeight;
        body.style.height = '0px';
        body.style.opacity = '0';
        body.style.overflow = 'hidden';
        requestAnimationFrame(() => {
          body.classList.add('is-animating');
          body.style.height = `${endH}px`;
          body.style.opacity = '1';
        });
        window.setTimeout(() => {
          body.classList.remove('is-animating');
          body.style.height = '';
          body.style.opacity = '';
          body.style.overflow = '';
        }, 270);
      }
    });
  });
}

/**
 * Animation #6: Full-screen glass Lightbox gallery viewer with swipe + keyboard navigation.
 */
export function openGalleryLightbox(images = [], startIndex = 0, alt = 'BOOND product') {
  const host = document.getElementById('lightbox-root');
  if (!host || !images.length) return;
  let index = Math.max(0, Math.min(images.length - 1, startIndex));

  host.innerHTML = `
    <div class="lightbox-dialog" role="dialog" aria-modal="true" aria-label="Product image viewer">
      <button type="button" class="icon-btn lightbox-close" id="lb-close" aria-label="Close image viewer">×</button>
      ${images.length > 1 ? `<button type="button" class="icon-btn lightbox-nav lightbox-nav--prev" id="lb-prev" aria-label="Previous image">‹</button>` : ''}
      <div class="lightbox-stage">
        <img id="lb-img" src="${images[index]}" alt="${alt} image ${index + 1}" />
      </div>
      ${images.length > 1 ? `<button type="button" class="icon-btn lightbox-nav lightbox-nav--next" id="lb-next" aria-label="Next image">›</button>` : ''}
      <div class="lightbox-meta">
        <span id="lb-counter">${index + 1} / ${images.length}</span>
      </div>
    </div>
  `;
  host.hidden = false;
  requestAnimationFrame(() => host.classList.add('is-open'));

  const imgEl = host.querySelector('#lb-img');
  const cntEl = host.querySelector('#lb-counter');

  const show = (nextIdx) => {
    index = ((nextIdx % images.length) + images.length) % images.length;
    if (imgEl) {
      imgEl.classList.add('is-swapping');
      window.setTimeout(() => {
        imgEl.src = images[index];
        imgEl.alt = `${alt} image ${index + 1}`;
        imgEl.classList.remove('is-swapping');
      }, 110);
    }
    if (cntEl) cntEl.textContent = `${index + 1} / ${images.length}`;
  };

  const close = () => {
    host.classList.remove('is-open');
    document.removeEventListener('keydown', onKey);
    window.setTimeout(() => {
      if (!host.classList.contains('is-open')) {
        host.hidden = true;
        host.innerHTML = '';
      }
    }, isReducedMotion() ? 120 : 260);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' && images.length > 1) show(index + 1);
    else if (e.key === 'ArrowLeft' && images.length > 1) show(index - 1);
  };

  document.addEventListener('keydown', onKey);
  host.querySelector('#lb-close')?.addEventListener('click', close);
  host.querySelector('#lb-prev')?.addEventListener('click', () => show(index - 1));
  host.querySelector('#lb-next')?.addEventListener('click', () => show(index + 1));
  host.onclick = (e) => {
    if (e.target === host || e.target.classList.contains('lightbox-stage')) close();
  };
}
