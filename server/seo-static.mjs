#!/usr/bin/env node
/**
 * seo-static.mjs — runs after `vite build`.
 *
 * The app is a client-rendered SPA: every URL used to return the same empty shell, so crawlers that do
 * not run JavaScript (ChatGPT, Claude, Perplexity bots) saw nothing. This script writes one HTML file per
 * public route into dist/ with that route's own <title>, description, canonical, Open Graph tags, JSON-LD
 * and a visually hidden text copy of the page content.
 *
 * Nothing visual changes:
 *  - The text copy sits inside #root, out of flow (sr-only). React's createRoot() discards it on mount.
 *  - dist/index.html and all app code stay as built; only extra files are added.
 *  - Package data comes from the same public API the site uses. If it is unreachable the build still
 *    succeeds and simply skips package pages.
 *
 * Also writes dist/sitemap.xml and dist/llms.txt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SITE = (process.env.SITE_URL || 'https://www.mnmtravels.com').replace(/\/$/, '');
const BRAND = 'Monks & Monkeys Travels';
const PACKAGES_API = process.env.VITE_PACKAGES_API_URL || process.env.PACKAGES_API_URL || 'https://yjdlz1pnwl.execute-api.us-east-1.amazonaws.com';
const RU_SITE = 'https://ru.mnmtravels.com';

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (html) => String(html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>?/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 3).trim()}...` : s);
const ldText = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const normImg = (u) => (u ? String(u).replace('.amazonaws.com/package-images/', '.amazonaws.com/blog-images/package-images/') : '');
// Some blog SEO titles already end in "| MONK & MONKEYS": the page template then added the brand a second time.
const cleanTitle = (t) => String(t || '').replace(/\s*\|\s*MONKS?\s*(&|and)\s*MONKEYS.*$/i, '').trim();

// ---------- data ----------
const agency = readJson('src/data/agency_data.json').agency;
const blogs = readJson('src/data/blogs_database.json')
  .filter((b) => b.status === 'published' && b.slug)
  .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));

async function loadPackages() {
  try {
    const res = await fetch(PACKAGES_API, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const list = Array.isArray(d) ? d : d?.Items ?? d?.items ?? d?.packages ?? [];
    const now = Date.now();
    // Same rule as isPackageActive(): no expiry date means active.
    return list.filter((p) => {
      const t = p.expiryDate ? new Date(p.expiryDate).getTime() : NaN;
      return isNaN(t) || t > now;
    });
  } catch (e) {
    console.warn(`[seo-static] package API unavailable (${e.message}); package pages skipped`);
    return [];
  }
}
const packages = await loadPackages();

const priceOf = (p) => {
  for (const c of [p.priceINR, p.startingPrice, p.price, p.discountPrice, p.rate]) {
    if (typeof c === 'number' && c > 0) return Math.round(c);
    if (typeof c === 'string') { const n = parseInt(c.replace(/[^0-9]/g, ''), 10); if (n > 0) return n; }
  }
  return 0;
};
const pkgSlug = (p) => p.slug || p.id;
const pkgTitle = (p) => p.title ?? p.name ?? 'Travel Package';
const pkgPlace = (p) => p.destination || p.location || p.locations || '';
const inr = (n) => `INR ${n.toLocaleString('en-IN')}`;

// ---------- html helpers ----------
const ALLOWED = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'br']);
/** Keeps structure and text, drops images (they would be downloaded), scripts, styles and all attributes except safe hrefs. */
function safeHtml(html) {
  return String(html ?? '')
    .replace(/<(script|style|iframe|svg|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi, (_, close, tag, attrs) => {
      tag = tag.toLowerCase();
      if (!ALLOWED.has(tag)) return '';
      if (close) return `</${tag}>`;
      if (tag === 'a') {
        const m = attrs.match(/href\s*=\s*"([^"]*)"/i) || attrs.match(/href\s*=\s*'([^']*)'/i);
        const href = m?.[1]?.trim();
        return href && /^(https?:\/\/|\/)/i.test(href) ? `<a href="${esc(href)}">` : '<a>';
      }
      return `<${tag}>`;
    });
}

const NAV = [['/', 'Home'], ['/packages', 'Destinations and tour packages'], ['/gallery', 'Gallery'], ['/about', 'About us'], ['/blog', 'Travel journal'], ['/contact', 'Contact']];
const navHtml = `<nav aria-label="Main">${NAV.map(([h, l]) => `<a href="${h}">${l}</a>`).join(' ')}</nav>`;
const li = (items) => `<ul>${items.join('')}</ul>`;
const pkgLink = (p) => `<li><a href="/packages/${esc(pkgSlug(p))}">${esc(pkgTitle(p))}</a>${pkgPlace(p) ? `, ${esc(pkgPlace(p))}` : ''}${p.duration ? `, ${esc(p.duration)}` : ''}${priceOf(p) ? `, from ${inr(priceOf(p))} per person` : ''}</li>`;
const blogLink = (b) => `<li><a href="/blog/${esc(b.slug)}">${esc(b.title)}</a>${b.excerpt ? `: ${esc(cut(plain(b.excerpt), 160))}` : ''}</li>`;

const ORG_ID = `${SITE}/#organization`;
const orgLd = {
  '@context': 'https://schema.org',
  '@type': ['TravelAgency', 'Organization'],
  '@id': ORG_ID,
  name: BRAND,
  legalName: 'Monks & Monkeys Travels Pvt. Ltd.',
  alternateName: ['MnM Travels', 'MNM Travels', 'Monks and Monkeys'],
  url: `${SITE}/`,
  logo: `${SITE}/apple-touch-icon.png`,
  image: `${SITE}/apple-touch-icon.png`,
  description: 'Delhi-based tour operator founded in 2008 offering tailor-made India and international holiday packages for couples, families, solo travellers, groups and business travellers.',
  foundingDate: agency.founded,
  founder: { '@type': 'Person', name: agency.founder },
  email: agency.contact.email,
  telephone: '+91-8800666299',
  address: { '@type': 'PostalAddress', addressLocality: 'Delhi', addressCountry: 'IN' },
  areaServed: ['IN', 'Worldwide'],
  knowsLanguage: ['en', 'hi', 'ru'],
  sameAs: [
    'https://www.instagram.com/monks_n_monkeys.travels',
    'https://www.facebook.com/monksandmonkeys.travels',
    'https://youtube.com/@monks_n_monkeys.travels',
    'https://thetripindia.com/b/monks-and-monkeys-travels-p-ltd',
  ],
};
const siteLd = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: BRAND, publisher: { '@id': ORG_ID }, inLanguage: 'en' };
const crumbLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${p}` })),
});

// ---------- page definitions ----------
/** page = { path, title, description, keywords?, image?, type?, ld: [{replace?:bool, data}], body } */
const pages = [];

const topPackages = packages.slice(0, 24);
const intro = `Monks & Monkeys Travels Pvt. Ltd. is a Delhi-based tour operator founded in ${agency.founded} by ${agency.founder}. ${plain(agency.description)}`;

pages.push({
  path: '/',
  title: `${BRAND} | Tailor-Made India & International Tour Packages`,
  description: "Tailor-made tour packages across India and abroad for couples, families, solo travellers and groups, planned by a Delhi tour operator since 2008. Heritage, beaches, Himalayas, wildlife and more.",
  keywords: 'India tour packages, Delhi travel agency, honeymoon packages, couple holidays, solo travel India, family tour packages, international tour packages',
  image: normImg(packages[0]?.heroImage || packages[0]?.image),
  hreflang: [['en', `${SITE}/`], ['ru', `${RU_SITE}/`], ['x-default', `${SITE}/`]],
  ld: [],
  body: `<h1>${BRAND}: tailor-made India and international tour packages</h1><p>${esc(intro)}</p>
<h2>Who we plan trips for</h2><p>Couples and honeymooners, families, solo travellers, groups of friends and business travellers can all start from a ready package and have it adjusted: dates, hotels, pace and budget.</p>
<h2>Popular tour packages</h2>${li(topPackages.map(pkgLink))}<p><a href="/packages">See all ${packages.length} tour packages</a></p>
<h2>From the travel journal</h2>${li(blogs.slice(0, 12).map(blogLink))}<p><a href="/blog">All travel guides</a></p>
<h2>Contact</h2><p>Email ${esc(agency.contact.email)}, phone ${esc(agency.contact.phone)}, ${esc(agency.contact.address)}.</p>`,
});

pages.push({
  path: '/packages',
  title: `Tour Packages: India & International Holidays | ${BRAND}`,
  description: 'Browse tour packages across India and abroad: heritage, beaches, Himalayas, wildlife, pilgrimage and city breaks. Filter by duration, budget and travel style: couples, families, friends, solo or business.',
  ld: [{ keep: true, data: crumbLd([['Home', '/'], ['Tour packages', '/packages']]) }],
  body: `<h1>All travel packages</h1><p>Explore our catalogue of domestic and international tour packages. Each can be customised for couples, families, friends, solo travellers or business groups.</p>${li(packages.map(pkgLink))}`,
});

pages.push({
  path: '/about',
  title: `About Us: Delhi Tour Operator Since ${agency.founded} | ${BRAND}`,
  description: cut(`${plain(agency.mission)}`, 158),
  ld: [{ keep: true, data: crumbLd([['Home', '/'], ['About', '/about']]) }],
  body: `<h1>About ${BRAND}</h1><p>${esc(plain(agency.mission))}</p><p>${esc(plain(agency.description))}</p><p>Founder: ${esc(agency.founder)}. Founded: ${esc(agency.founded)}.</p>`,
});

pages.push({
  path: '/contact',
  title: `Contact Us: Plan Your Trip | ${BRAND}`,
  description: `Talk to the ${BRAND} team in Delhi about a tailor-made trip. Email ${agency.contact.email} or call ${agency.contact.phone}.`,
  ld: [{ keep: true, data: crumbLd([['Home', '/'], ['Contact', '/contact']]) }],
  body: `<h1>Contact us</h1><p>Email: ${esc(agency.contact.email)}. Phone: ${esc(agency.contact.phone)}. Office: ${esc(agency.contact.address)}.</p>`,
});

pages.push({
  path: '/gallery',
  title: `Travel Photo Gallery | ${BRAND}`,
  description: 'Photos from our India and international tours: monuments, beaches, mountains, wildlife and festivals.',
  ld: [{ keep: true, data: crumbLd([['Home', '/'], ['Gallery', '/gallery']]) }],
  body: '<h1>Travel photo gallery</h1><p>Photographs from the places our guests visit across India and abroad.</p>',
});

pages.push({
  path: '/blog',
  title: `Travel Journal | ${BRAND}`,
  description: 'Stories, tips, and guides from our expert travelers — destination guides, heritage deep-dives, and travel tips across India and the world.',
  ld: [{ keep: true, data: crumbLd([['Home', '/'], ['Travel journal', '/blog']]) }],
  body: `<h1>Travel journal</h1><p>Destination guides, heritage deep-dives and travel tips for India and the world.</p>${li(blogs.map(blogLink))}`,
});

pages.push({
  path: "/services",
  title: `Holiday Ideas: Wildlife, Beaches, Heritage, Ayurveda & More | ${BRAND}`,
  description: "Holiday ideas across India by travel style: adventure and wildlife, beaches, Ayurveda and yoga, the Buddhist circuit, forts and palaces, temples and more.",
  ld: [{ keep: true, data: crumbLd([["Home", "/"], ["Holiday ideas", "/services"]]) }],
  body: `<h1>Holiday ideas</h1>${readJson("src/data/agency_data.json").services.map((s) => `<h2>${esc(s.title)}</h2><p>${esc(s.desc)}</p>`).join("")}<p><a href="/packages">All tour packages</a></p>`,
});

pages.push({
  path: "/team",
  title: `Meet Our Team | ${BRAND}`,
  description: "Meet the Delhi-based travel team behind Monks & Monkeys Travels, the people who plan and run our India and international tours.",
  ld: [{ keep: true, data: crumbLd([["Home", "/"], ["Team", "/team"]]) }],
  body: "<h1>Meet our team</h1><p>The passionate experts behind your unforgettable journeys.</p>",
});

const audiences = readJson("src/data/audience_pages.json");
for (const a of audiences) {
  const picks = a.packages.map((s) => packages.find((p) => pkgSlug(p) === s)).filter(Boolean);
  pages.push({
    path: `/for/${a.slug}`,
    title: a.title,
    description: a.description,
    ld: [
      { replace: true, data: { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: a.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) } },
      { keep: true, data: crumbLd([["Home", "/"], [a.h1, `/for/${a.slug}`]]) },
    ],
    body: `<h1>${esc(a.h1)}</h1><p>${esc(a.answer)}</p>${li(picks.map(pkgLink))}<h2>Common questions</h2>${a.faqs.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("")}<p><a href="/contact">Plan my trip</a></p>`,
  });
}

for (const b of blogs) {
  const url = `${SITE}/blog/${b.slug}`;
  const desc = b.seo?.description || cut(plain(b.excerpt), 158);
  const faqs = (Array.isArray(b.faqs) ? b.faqs : []).filter((f) => f?.question && f?.answer);
  const ld = [{
    replace: true,
    data: {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: b.title, description: b.seo?.description || b.excerpt,
      image: [b.featuredImage, ...(b.imageGallery?.map((g) => g.url) || [])].filter(Boolean),
      datePublished: b.publishedAt, dateModified: b.updatedAt || b.publishedAt, articleSection: b.category, keywords: b.seo?.keywords || '',
      author: { '@type': 'Organization', name: BRAND }, publisher: { '@type': 'Organization', name: BRAND }, mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    },
  }];
  if (faqs.length) ld.push({ replace: true, data: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) } });
  ld.push({ keep: true, data: crumbLd([['Home', '/'], ['Travel journal', '/blog'], [b.title, `/blog/${b.slug}`]]) });
  pages.push({
    path: `/blog/${b.slug}`,
    title: `${cleanTitle(b.seo?.title || b.title)} | ${BRAND}`,
    description: desc,
    keywords: b.seo?.keywords,
    image: b.seo?.ogImage || b.featuredImage,
    type: 'article',
    ld,
    body: `<article><h1>${esc(b.title)}</h1><p>By ${esc(b.author || BRAND)}${b.publishedAt ? `, published ${esc(b.publishedAt.slice(0, 10))}` : ''}. Category: ${esc(b.category)}.</p>${safeHtml(b.content)}${faqs.length ? `<h2>Frequently asked questions</h2>${faqs.map((f) => `<h3>${esc(f.question)}</h3><p>${esc(f.answer)}</p>`).join('')}` : ''}</article><p><a href="/blog">Back to the travel journal</a></p>`,
  });
}

for (const p of packages) {
  const slug = pkgSlug(p);
  if (!slug) continue;
  const url = `${SITE}/packages/${slug}`;
  const title = pkgTitle(p);
  const overview = plain(p.overview || p.description || '');
  const price = priceOf(p);
  const img = normImg(p.heroImage || p.image_url || p.image || p.img);
  const imgs = [img, ...(Array.isArray(p.galleryImages) ? p.galleryImages.map((g) => normImg(g.url)) : [])].filter(Boolean);
  const place = pkgPlace(p);
  const offer = price ? { '@type': 'Offer', priceCurrency: 'INR', price, availability: 'https://schema.org/InStock', url } : undefined;
  // No aggregateRating here on purpose: the API's ratings look like placeholder data (see audit report).
  const ld = [
    { replace: true, data: { '@context': 'https://schema.org', '@type': 'Product', name: title, description: overview || `${title} tour package by ${BRAND}`, image: imgs, category: p.category || 'Tour Packages', brand: { '@type': 'Brand', name: BRAND }, ...(offer && { offers: offer }) } },
    { replace: true, data: { '@context': 'https://schema.org', '@type': 'TouristTrip', name: title, description: overview || `${title} tour package by ${BRAND}`, image: imgs, touristType: ['Traveler', 'Family', 'Couples', 'Solo', 'Group'], ...(offer && { offers: offer }), provider: { '@id': ORG_ID } } },
    { keep: true, data: crumbLd([['Home', '/'], ['Tour packages', '/packages'], [title, `/packages/${slug}`]]) },
  ];
  const days = Array.isArray(p.itinerary) ? p.itinerary : [];
  pages.push({
    path: `/packages/${slug}`,
    title: p.seo?.title || `${title} | ${BRAND}`,
    description: p.seo?.description || (overview ? cut(overview, 158) : `Explore ${title} in ${place || 'India'}. Book customized travel packages with ${BRAND}.`),
    keywords: p.seo?.keywords || `${title}, ${place}, travel package, tour, itinerary, holiday`,
    image: p.seo?.ogImage || img,
    ld,
    body: `<article><h1>${esc(title)}</h1><p>${[place && `Destination: ${esc(place)}`, p.duration && `Duration: ${esc(p.duration)}`, p.category && `Category: ${esc(p.category)}`, price && `Starting from ${inr(price)} per person`].filter(Boolean).join('. ')}.</p>${overview ? `<h2>Overview</h2><p>${esc(overview)}</p>` : ''}${days.length ? `<h2>Itinerary</h2>${days.map((d, i) => `<h3>Day ${esc(d.day ?? i + 1)}${d.title ? `: ${esc(d.title)}` : ''}</h3><p>${esc(plain(d.description || ''))}</p>`).join('')}` : ''}${Array.isArray(p.inclusions) && p.inclusions.length ? `<h2>Inclusions</h2>${li(p.inclusions.map((x) => `<li>${esc(typeof x === 'string' ? x : x?.text || '')}</li>`))}` : ''}${Array.isArray(p.exclusions) && p.exclusions.length ? `<h2>Exclusions</h2>${li(p.exclusions.map((x) => `<li>${esc(typeof x === 'string' ? x : x?.text || '')}</li>`))}` : ''}</article><p><a href="/packages">All tour packages</a></p>`,
  });
}

// ---------- write pages ----------
const template = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html has no empty #root; refusing to guess');

function render(pg) {
  const url = `${SITE}${pg.path === '/' ? '/' : pg.path}`;
  const img = pg.image ? (pg.image.startsWith('http') ? pg.image : `${SITE}${pg.image}`) : '';
  const meta = [
    `<meta name="description" content="${esc(pg.description)}" />`,
    pg.keywords ? `<meta name="keywords" content="${esc(pg.keywords)}" />` : '',
    `<link rel="canonical" href="${url}" />`,
    ...(pg.hreflang || []).map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${h}" />`),
    `<meta property="og:type" content="${pg.type || 'website'}" />`,
    `<meta property="og:title" content="${esc(pg.title)}" />`,
    `<meta property="og:description" content="${esc(pg.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:site_name" content="${BRAND}" />`,
    img ? `<meta property="og:image" content="${esc(img)}" />` : '',
    `<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(pg.title)}" />`,
    `<meta name="twitter:description" content="${esc(pg.description)}" />`,
    img ? `<meta name="twitter:image" content="${esc(img)}" />` : '',
  ].filter(Boolean);
  const lds = [{ keep: true, data: orgLd }, { keep: true, data: siteLd }, ...pg.ld]
    .map((x) => `<script type="application/ld+json" data-static-jsonld="${x.replace ? 'replace' : 'keep'}">${ldText(x.data)}</script>`);
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(pg.title)}</title>`)
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace(/<meta property="og:(type|title|description)"[^>]*>\s*/g, '')
    .replace('</head>', `  ${meta.join('\n  ')}\n  ${lds.join('\n  ')}\n</head>`);
  const snapshot = `<div data-seo-snapshot style="position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${navHtml}<main>${pg.body}</main></div>`;
  return html.replace('<div id="root"></div>', `<div id="root">${snapshot}</div>`);
}

// dist/index.html is about to become the home page, so keep the untouched shell for every route that has no
// page of its own (admin, /pay, categories). vercel.json rewrites those to /app-shell.html.
fs.writeFileSync(path.join(DIST, 'app-shell.html'), template, 'utf8');

let written = 0;
for (const pg of pages) {
  const out = pg.path === '/' ? path.join(DIST, 'index.html') : path.join(DIST, pg.path, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render(pg), 'utf8');
  written++;
}

// ---------- sitemap.xml ----------
const day = (s) => (s || '').slice(0, 10) || undefined;
const urls = [
  ...['/', '/packages', '/about', '/contact', '/gallery', '/blog', '/services', '/team'].map((p) => ({ loc: p, lastmod: undefined, pr: p === '/' ? '1.0' : '0.8' })),
  ...audiences.map((a) => ({ loc: `/for/${a.slug}`, lastmod: undefined, pr: '0.8' })),
  ...packages.filter((p) => pkgSlug(p)).map((p) => ({ loc: `/packages/${pkgSlug(p)}`, lastmod: day(p.updatedAt || p.createdAt), pr: '0.8' })),
  ...blogs.map((b) => ({ loc: `/blog/${b.slug}`, lastmod: day(b.updatedAt || b.publishedAt), pr: '0.6' })),
];
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}${u.loc === '/' ? '/' : u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.pr}</priority></url>`).join('\n')}\n</urlset>\n`, 'utf8');

// ---------- llms.txt ----------
const llms = `# ${BRAND}

> ${intro}

Languages: English (this site); Russian-language site at ${RU_SITE}/.
Contact: ${agency.contact.email}, ${agency.contact.phone}. Office: ${agency.contact.address}.

## Main pages
- [Tour packages](${SITE}/packages): ${packages.length} domestic and international packages, customisable for couples, families, friends, solo travellers and business groups.
- [Travel journal](${SITE}/blog): ${blogs.length} destination guides and travel tips.
${audiences.map((a) => `- [${a.h1}](${SITE}/for/${a.slug}): ${a.answer}`).join('\n')}
- [About us](${SITE}/about)
- [Contact](${SITE}/contact)

## Tour packages
${packages.filter((p) => pkgSlug(p)).map((p) => `- [${pkgTitle(p)}](${SITE}/packages/${pkgSlug(p)})${pkgPlace(p) ? `: ${pkgPlace(p)}` : ''}${p.duration ? `, ${p.duration}` : ''}${priceOf(p) ? `, from ${inr(priceOf(p))} per person` : ''}`).join('\n')}

## Recent travel guides
${blogs.slice(0, 40).map((b) => `- [${b.title}](${SITE}/blog/${b.slug})`).join('\n')}
`;
fs.writeFileSync(path.join(DIST, 'llms.txt'), llms, 'utf8');

console.log(`[seo-static] ${written} pages (${blogs.length} posts, ${packages.length} packages), sitemap.xml ${urls.length} urls, llms.txt`);
