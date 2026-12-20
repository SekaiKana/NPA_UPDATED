import type { Metadata } from 'next';

export const SITE = 'https://www.npanalytica.com';

export const ORG_ID = `${SITE}/#organization`;

const ORGANIZATION_DESCRIPTION =
  '東京を拠点に、中小企業向けのAIエージェント導入、業務自動化、受託開発、Webサイト制作を行うソフトウェア開発会社。';

export function absolute(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path === '/' || path === '') return SITE;
  return `${SITE}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Document metadata for a Japanese landing page.
 *
 * `enPath` is set only when an English URL is the same document in the other
 * language. The dedicated service pages have no English twin; a hreflang
 * `en` pointing at a different page would tell Google they are translations.
 */
export function jaPageMetadata(opts: {
  title: string;
  description: string;
  path: string;
  enPath?: string;
  keywords?: string[];
}): Metadata {
  const url = absolute(opts.path);
  const languages: Record<string, string> = { ja: url };
  if (opts.enPath) {
    const en = absolute(opts.enPath);
    languages.en = en;
    languages['x-default'] = en;
  }

  return {
    title: opts.title,
    description: opts.description,
    keywords: opts.keywords,
    alternates: {
      canonical: url,
      languages,
    },
    openGraph: {
      title: opts.title,
      description: opts.description,
      url,
      siteName: 'Neural Point Analytica',
      locale: 'ja_JP',
      type: 'website',
    },
  };
}

export function organizationNode() {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: 'Neural Point Analytica',
    url: SITE,
    logo: `${SITE}/NPA-transparent.png`,
    email: 'sekai.kanamori@npanalytica.com',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Tokyo',
      addressCountry: 'JP',
    },
    description: ORGANIZATION_DESCRIPTION,
  };
}

export function serviceNode(opts: {
  name: string;
  serviceType: string;
  path: string;
  description: string;
}) {
  const url = absolute(opts.path);
  return {
    '@type': 'Service',
    '@id': `${url}#service`,
    name: opts.name,
    serviceType: opts.serviceType,
    description: opts.description,
    url,
    provider: { '@id': ORG_ID },
    areaServed: { '@type': 'Country', name: 'JP' },
    audience: { '@type': 'BusinessAudience', audienceType: '中小企業' },
  };
}

export function faqNode(faqs: readonly { q: string; a: string }[]) {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: { '@type': 'Answer', text: faq.a },
    })),
  };
}

export function breadcrumbNode(items: readonly { name: string; path: string }[]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: absolute(item.path),
    })),
  };
}
