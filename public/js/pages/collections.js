import { state } from '../store.js';
import { COLLECTION_IDENTITY, renderCollectionsLookbook } from '../components.js';
import { escapeHtml } from '../utils.js';

export function renderCollectionsPage(container) {
  const products = state.products || [];
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="kicker kicker--periwinkle">Editorial Lookbook</span>
        <h1>The Five <span class="text-outline--navy">Collections</span></h1>
        <p style="max-width:600px;margin:0;color:var(--boond-navy)">
          Every BOOND edition has its own silhouette, colour mood, and pocket story — each packed with 50 ultra-thin paper soap sheets.
        </p>
        <div class="col-jump-strip">
          ${COLLECTION_IDENTITY.map((c) => `
            <a href="#col-${c.key}" class="col-jump-chip" data-col-jump="#col-${c.key}">
              <i style="background:${c.colorDot}"></i> ${escapeHtml(c.name)}
            </a>
          `).join('')}
        </div>
      </div>
    </section>

    <section>
      ${renderCollectionsLookbook(products)}
    </section>

    <section class="ed-cta">
      <div class="container ed-cta__inner">
        <h2 class="ed-cta__title" style="font-size:clamp(2.2rem,5vw,4.4rem)">Ready For A Fresh New Idea?</h2>
        <p class="ed-cta__sub">Mix and match packs in our full catalog and unlock free shipping above ₹299.</p>
        <a href="/shop" data-link class="btn btn--primary btn--lg">Shop All BOOND</a>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-col-jump]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      container.querySelector(a.dataset.colJump)?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}
