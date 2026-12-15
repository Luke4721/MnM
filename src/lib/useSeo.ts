import { useEffect } from 'react';

export interface SeoTags {
  title: string;
  description: string;
  keywords?: string;
  /** Absolute or site-relative image URL for og:image / twitter:image. */
  image?: string;
  /** Path on this site, e.g. /blog/red-fort-delhi or /packages/kerala — canonical + og:url. */
  canonicalPath?: string;
  type?: 'website' | 'article';
  /** Arbitrary JSON-LD object(s), rendered in a <script type="application/ld+json">. */
  jsonLd?: object | object[];
}

function upsertMeta(selector: string, attrs: Record<string, string>, created: Element[]): HTMLMetaElement | null {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.head.appendChild(el);
    created.push(el);
  }
  return el;
}

/**
 * Sets document title, meta description, Open Graph / Twitter tags, a
 * canonical link, and optional JSON-LD structured data while the component
 * is mounted. Everything this hook created is removed again on unmount, so
 * navigating back to a page without SEO leaves the base index.html tags.
 */
export function useSeo(seo: SeoTags): void {
  const { title, description, keywords, image, canonicalPath, type, jsonLd } = seo;

  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;

    const created: Element[] = [];
    // The build writes page schema into the static HTML for crawlers without JS (scripts/seo-static.mjs);
    // drop it once this hook supplies the same data, so schema is not duplicated.
    if (jsonLd) document.head.querySelectorAll('script[data-static-jsonld="replace"]').forEach((el) => el.remove());
    const setMeta = (selector: string, attrs: Record<string, string>, content: string) => {
      const el = upsertMeta(selector, attrs, created);
      if (el) el.setAttribute('content', content);
    };
    const setPlain = (name: string, content: string) =>
      setMeta(`meta[name="${name}"]`, { name }, content);
    const setOg = (prop: string, content: string) =>
      setMeta(`meta[property="${prop}"]`, { property: prop }, content);
    const setTwitter = (name: string, content: string) =>
      setMeta(`meta[name="twitter:${name}"]`, { name: `twitter:${name}` }, content);

    // Google Search Console Verification fallback
    let gsc = document.head.querySelector<HTMLMetaElement>('meta[name="google-site-verification"]');
    if (!gsc) {
      gsc = document.createElement('meta');
      gsc.setAttribute('name', 'google-site-verification');
      gsc.setAttribute('content', 'dCAme0sYM-0VHIqd_ObPjyXSIQxY05Ap_fLFLiKn2KQ');
      document.head.appendChild(gsc);
    } else if (gsc.getAttribute('content') !== 'dCAme0sYM-0VHIqd_ObPjyXSIQxY05Ap_fLFLiKn2KQ') {
      gsc.setAttribute('content', 'dCAme0sYM-0VHIqd_ObPjyXSIQxY05Ap_fLFLiKn2KQ');
    }

    setPlain('description', description);
    if (keywords) {
      setPlain('keywords', keywords);
    }
    setOg('og:title', title);
    setOg('og:description', description);
    setOg('og:type', type || 'website');
    setOg('og:site_name', 'Monks & Monkeys Travels');
    setTwitter('card', image ? 'summary_large_image' : 'summary');
    setTwitter('title', title);
    setTwitter('description', description);

    const url = canonicalPath
      ? `${window.location.origin}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`
      : window.location.href;
    setOg('og:url', url);
    if (image) {
      const absolute = image.startsWith('http') ? image : `${window.location.origin}${image.startsWith('/') ? image : `/${image}`}`;
      setOg('og:image', absolute);
      setTwitter('twitter:image', absolute);
    }

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
      created.push(canonical);
    }
    canonical.href = url;

    const ldScripts: HTMLScriptElement[] = [];
    if (jsonLd) {
      const items = Array.isArray(jsonLd) ? jsonLd : [jsonLd];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const s = document.createElement('script');
        s.type = 'application/ld+json';
        s.setAttribute('data-seo', 'jsonld');
        s.textContent = JSON.stringify(item);
        document.head.appendChild(s);
        ldScripts.push(s);
      }
    }

    return () => {
      document.title = previousTitle;
      created.forEach((el) => el.remove());
      ldScripts.forEach((s) => s.remove());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, description, keywords, image, canonicalPath, type, JSON.stringify(jsonLd)]);
}
