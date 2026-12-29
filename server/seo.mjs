import { escapeHtml } from './validators.mjs';
import { config } from './config.mjs';

export async function buildSeoPayload(repos, pathname) {
  const storeName = await repos.settings.get('store_name', 'BOOND');
  const taglineHi = await repos.settings.get('tagline_hi', 'छोटी सी बूंद, बड़ी सफ़ाई।');
  const baseUrl = config.publicBaseUrl;
  const defaultImage = `${baseUrl}/assets/brand/og-banner.jpg`;

  let title = `${storeName} — The Future of Clean Is Here | Pocket Paper Soap India`;
  let description = `${taglineHi} Discover uniquely shaped, portable BOOND paper soap editions — Gamer, Travel, Aqua, Nature & Fashion. Ultra thin, travel friendly, 50 sheets per pack.`;
  let image = defaultImage;
  const canonical = `${baseUrl}${pathname === '/' ? '' : pathname}`;
  let type = 'website';
  let jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: storeName,
    url: baseUrl,
    logo: `${baseUrl}/assets/brand/logo.png`,
    slogan: taglineHi,
  };

  if (pathname === '/shop') {
    title = `Shop All Editions | ${storeName} Paper Soap`;
    description = 'Explore Gamer, Travel, Aqua, Nature & Fashion BOOND paper soap packs. Pocket-sized convenience with 50 sheets per protective case.';
  } else if (pathname === '/collections') {
    title = `Collections Lookbook | ${storeName}`;
    description = 'Explore the five signature BOOND paper soap shapes: Gamer, Travel, Aqua, Nature, and Fashion.';
  } else if (pathname === '/story') {
    title = `Our Story — Small Drop. Big Idea. | ${storeName}`;
    description = 'The story behind BOOND, India’s creative pocket paper soap brand bringing joy and portability to everyday handwashing.';
  } else if (pathname === '/why-boond') {
    title = `Why BOOND? — Compact, Portable & Creative | ${storeName}`;
    description = 'See why students, commuters, and travelers choose BOOND shaped pocket paper soaps for convenient everyday handwashing.';
  } else if (pathname === '/contact') {
    title = `Contact Us | ${storeName}`;
    description = 'Get in touch with the BOOND team for orders, bulk inquiries, gifting, and customer support across India.';
  } else if (pathname.startsWith('/admin')) {
    title = `Admin Console | ${storeName}`;
    description = 'Secure BOOND store management dashboard.';
  } else if (pathname.startsWith('/products/')) {
    const slug = decodeURIComponent(pathname.replace('/products/', '').split('/')[0] || '');
    const p = await repos.products.findBySlug(slug, { includeInactive: false });
    if (p) {
      title = p.seo_title || `${p.name} — ${p.shape_style} Paper Soap | ${storeName}`;
      description = p.seo_description || p.short_description;
      image = p.image_url.startsWith('http') ? p.image_url : `${baseUrl}${p.image_url}`;
      type = 'product';
      jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.name,
        image: [image],
        description: p.description,
        sku: p.sku,
        brand: { '@type': 'Brand', name: storeName },
        offers: {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'INR',
          price: p.price_inr,
          availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        },
        ...(p.review_count > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: p.rating_avg,
                reviewCount: p.review_count,
              },
            }
          : {}),
      };
    }
  }

  const analyticsId = (await repos.settings.get('analytics_measurement_id', '')) || config.analyticsMeasurementId;
  return { title, description, image, canonical, type, jsonLd, analyticsId };
}

export function injectSeoHtml(templateHtml, seo) {
  const analyticsSnippet = seo.analyticsId && /^G-[A-Z0-9-]+$/i.test(seo.analyticsId)
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${escapeHtml(seo.analyticsId)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${escapeHtml(seo.analyticsId)}');</script>`
    : '';

  const tags = [
    `<title>${escapeHtml(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    `<meta property="og:image" content="${escapeHtml(seo.image)}" />`,
    `<meta property="og:url" content="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:type" content="${escapeHtml(seo.type)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(seo.image)}" />`,
    `<script type="application/ld+json">${JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c')}</script>`,
    analyticsSnippet,
  ].join('\n    ');

  return templateHtml.replace('<!--SEO_META-->', tags);
}

export async function buildSitemapXml(repos) {
  const baseUrl = config.publicBaseUrl;
  const staticPaths = ['/', '/shop', '/collections', '/story', '/why-boond', '/contact', '/policies/privacy', '/policies/terms', '/policies/shipping'];
  const products = await repos.products.list({ includeInactive: false, sort: 'featured' });
  const urls = [
    ...staticPaths.map((p) => `  <url><loc>${escapeHtml(baseUrl + p)}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`),
    ...products.map((p) => `  <url><loc>${escapeHtml(`${baseUrl}/products/${p.slug}`)}</loc><lastmod>${escapeHtml(String(p.updated_at || new Date().toISOString()).slice(0, 10))}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function buildRobotsTxt() {
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /checkout\nDisallow: /account\n\nSitemap: ${config.publicBaseUrl}/sitemap.xml\n`;
}
