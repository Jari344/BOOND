import { state } from '../store.js';
import { api } from '../api.js';
import { escapeHtml, toast } from '../utils.js';
import { renderWhyFeatures, renderHowItWorks, bindHowItWorks, renderFaqSection } from '../components.js';
import { runButtonProgress } from '../interactions.js';

export function renderStoryPage(container) {
  const s = state.settings || {};
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow eyebrow--saffron"><span class="eyebrow__dot"></span> Our Story</span>
        <h1>${escapeHtml(s.story_heading || 'Ek Chhoti Si BOOND, Ek Naya Idea.')}</h1>
        <p class="hindi-text" style="font-size:1.35rem;font-weight:700;color:var(--accent);margin:0">${escapeHtml(s.tagline_hi || 'छोटी सी बूंद, बड़ी सफ़ाई।')}</p>
      </div>
    </section>

    <section class="section section--white">
      <div class="container story-grid">
        <div class="story-copy reveal">
          ${(Array.isArray(s.story_paragraphs) ? s.story_paragraphs : []).map((p) => `<p style="font-size:1.08rem">${escapeHtml(p)}</p>`).join('')}
          <div style="margin-top:1.5rem;display:flex;gap:0.8rem;flex-wrap:wrap">
            <a href="/shop" data-link class="btn btn--primary">Explore All Editions</a>
            <a href="/why-boond" data-link class="btn btn--outline">Why BOOND?</a>
          </div>
        </div>
        <div class="reveal" style="display:flex;flex-direction:column;gap:1.25rem">
          <img src="/assets/brand/banner.webp" alt="BOOND official brand story banner" style="border-radius:var(--radius-xl);box-shadow:var(--shadow-md)" />
          <img src="/assets/brand/product-collection.webp" alt="BOOND shaped pocket paper soap lineup" style="border-radius:var(--radius-xl);box-shadow:var(--shadow-sm)" />
        </div>
      </div>
    </section>
  `;
}

export function renderWhyPage(container) {
  const s = state.settings || {};
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow">Made For Everyday Carry</span>
        <h1>Why BOOND?</h1>
        <p class="muted" style="max-width:600px;margin:0">Smart, playful, compact paper soap designed to make everyday handwashing genuinely convenient across India.</p>
      </div>
    </section>
    <section class="section section--light">
      <div class="container">
        ${renderWhyFeatures()}
      </div>
    </section>
    <section class="section section--white">
      <div class="container">
        <div class="section-head">
          <h2>How It Works</h2>
          <p>Tap each step to preview the effortless three-step BOOND routine.</p>
        </div>
        ${renderHowItWorks()}
      </div>
    </section>
    <section class="section section--cream">
      <div class="container">
        <div class="section-head">
          <h2>Frequently Asked Questions</h2>
        </div>
        ${renderFaqSection(s.faq_items)}
      </div>
    </section>
  `;
  bindHowItWorks(container);
}

export function renderContactPage(container) {
  const s = state.settings || {};
  const waNum = (s.whatsapp_number || '919876543210').replace(/\D/g, '');
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <span class="eyebrow eyebrow--saffron"><span class="eyebrow__dot"></span> Say Hello</span>
        <h1>Contact BOOND</h1>
        <p class="muted" style="max-width:580px;margin:0">Questions about your order, bulk/corporate gifting, college events, or retail stocking? We would love to hear from you.</p>
      </div>
    </section>

    <section class="section section--cream">
      <div class="container checkout-grid">
        <div class="card">
          <h2>Send Us a Message</h2>
          <form id="contact-form">
            <div class="form-grid">
              <div class="field">
                <label for="c-name">Full Name</label>
                <input id="c-name" name="name" required placeholder="Your name" />
              </div>
              <div class="field">
                <label for="c-email">Email</label>
                <input id="c-email" name="email" type="email" required placeholder="you@example.com" />
              </div>
              <div class="field">
                <label for="c-phone">Mobile Number (optional)</label>
                <input id="c-phone" name="phone" placeholder="10-digit mobile" />
              </div>
              <div class="field">
                <label for="c-subject">Subject</label>
                <select id="c-subject" name="subject">
                  <option>Order Support</option>
                  <option>Bulk / Retail Inquiry</option>
                  <option>Gifting &amp; Events</option>
                  <option>Product Question</option>
                  <option>General Feedback</option>
                </select>
              </div>
              <div class="field field--full">
                <label for="c-msg">Message</label>
                <textarea id="c-msg" name="message" required minlength="8" placeholder="How can we help?"></textarea>
              </div>
            </div>
            <button type="submit" class="btn btn--primary btn--lg">Send Message</button>
          </form>
        </div>

        <div style="display:flex;flex-direction:column;gap:1.1rem">
          <div class="card">
            <h3>Reach Our Team</h3>
            <p><strong>Email:</strong> <a href="mailto:${escapeHtml(s.contact_email)}" style="color:var(--accent-dark);font-weight:600">${escapeHtml(s.contact_email || 'hello@boond.in')}</a></p>
            ${s.contact_phone ? `<p><strong>Phone:</strong> ${escapeHtml(s.contact_phone)}</p>` : ''}
            ${s.business_address ? `<p style="margin-bottom:0"><strong>Location:</strong> ${escapeHtml(s.business_address)}</p>` : ''}
          </div>
          <div class="card" style="background:var(--bg-warm-2)">
            <h3>Quick WhatsApp Support</h3>
            <p class="muted" style="font-size:0.92rem">Prefer chatting directly? Tap below to message our support desk on WhatsApp.</p>
            <a class="btn btn--blue" href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>
          </div>
        </div>
      </div>
    </section>
  `;

  container.querySelector('#contact-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      await runButtonProgress(
        btn,
        async () => {
          const res = await api.post('/api/contact', {
            name: form.name.value.trim(),
            email: form.email.value.trim(),
            phone: form.phone.value.trim(),
            subject: form.subject.value,
            message: form.message.value.trim(),
          });
          form.reset();
          toast(res.message || 'Message received!', 'success');
        },
        { loadingText: 'Sending...', successText: 'Message Sent', errorText: 'Retry' }
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export function renderPolicyPage(container, slug) {
  const s = state.settings || {};
  const policies = {
    privacy: {
      title: 'Privacy Policy',
      body: `
        <p>At ${escapeHtml(s.store_name || 'BOOND')}, we respect your privacy and collect only the information needed to fulfill orders, provide support, and improve your shopping experience.</p>
        <h3>Information We Collect</h3>
        <p>When you place an order, create an account, or send a message, we store your name, contact details, delivery address, and order history securely in our database. Passwords are always stored as salted cryptographic hashes — never in plain text.</p>
        <h3>How We Use Your Information</h3>
        <p>We use your information to process orders, send status updates, verify coupon eligibility, and respond to inquiries. We do not sell customer information to third parties.</p>
        <h3>Contact</h3>
        <p>For any privacy request or account deletion inquiry, email us at <strong>${escapeHtml(s.contact_email || 'hello@boond.in')}</strong>.</p>
      `,
    },
    terms: {
      title: 'Terms & Conditions',
      body: `
        <p>Welcome to ${escapeHtml(s.store_name || 'BOOND')}. By browsing or placing an order on this website, you agree to these terms.</p>
        <h3>Pricing &amp; Availability</h3>
        <p>All prices are listed in Indian Rupees (INR / ₹). Inventory is verified in real time at checkout, and all totals, discounts, and shipping charges are calculated server-side.</p>
        <h3>Orders &amp; Payments</h3>
        <p>Cash on Delivery orders are confirmed subject to serviceability. Online test/gateway orders are marked paid only after verified cryptographic confirmation from the payment provider.</p>
        <h3>Product Usage</h3>
        <p>BOOND paper soap products are intended for everyday external handwashing with clean water. Keep away from eyes and store in a dry place.</p>
      `,
    },
    shipping: {
      title: 'Shipping, Returns & Refunds',
      body: `
        <h3>Shipping Across India</h3>
        <p>Orders are typically dispatched within 1–2 business days. Standard shipping takes 3–7 business days depending on your PIN code. Flat shipping is ₹${Number(s.shipping_flat_inr ?? 49)}, and orders above ₹${Number(s.free_shipping_above_inr ?? 299)} qualify for free shipping.</p>
        <h3>Returns &amp; Replacements</h3>
        <p>For hygiene and personal-care safety, opened paper soap packs are not eligible for return. If your parcel arrives damaged, defective, or incomplete, please contact us within 48 hours of delivery with photos and your Order ID.</p>
        <h3>Refunds</h3>
        <p>Approved refunds for cancelled or eligible orders are processed back to the original payment method through our payment provider.</p>
      `,
    },
  };
  const p = policies[slug] || policies.privacy;
  container.innerHTML = `
    <section class="page-hero">
      <div class="container">
        <h1>${p.title}</h1>
      </div>
    </section>
    <section class="section section--white">
      <div class="container" style="max-width:820px">
        <div class="card">${p.body}</div>
      </div>
    </section>
  `;
}
