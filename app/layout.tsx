import type { Metadata } from 'next';
import { EB_Garamond, Nunito } from 'next/font/google';
import './globals.css';
import Providers from '@/components/Providers';
import Backdrop from '@/components/Backdrop';
import Navigation from '@/components/chrome/Navigation';
import Footer from '@/components/chrome/Footer';
import Cursor from '@/components/chrome/Cursor';
import Preloader from '@/components/intro/Preloader';
import {
  APPROACH_PLATE,
  CTA_HEADLINE_LINK,
  FORM_PLATE,
  HERO_BAND,
  HERO_CTA,
  MASTHEAD_POSTER,
  PHONE_BODY,
  PHONE_MASTHEAD_ART,
  SPEC_FIGURE,
  STATEMENT_RING,
  WORK_CTA_BAND,
} from '@/lib/site/flags';

/* Display. EB Garamond is an oldstyle, not a Didone: low stroke contrast,
   small aperture, a true italic with its own skeleton. It has no `opsz` axis,
   so size is handled entirely through weight and tracking — large settings
   take 500 and a hair of negative tracking, small ones take 600 so the
   hairlines do not disappear. The italic is loaded because the accent
   treatment on display type depends on it. */
const garamond = EB_Garamond({
  variable: '--font-garamond',
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  display: 'swap',
});

/* Body, UI and labels. Nunito is a rounded terminal sans, softer than the
   rest of the system by nature, so body copy is set a touch tighter than its
   defaults. Its large x-height holds up at the small sizes the labels and
   meta rows use, set semibold in sentence case; those
   were a monospace until the client asked for it to go (Sept 2026). */
const nunito = Nunito({
  variable: '--font-nunito',
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://www.npanalytica.com'),
  title: 'Neural Point Analytica | Custom software development in Tokyo',
  description:
    'Custom software development in Tokyo: web applications, internal systems, AI systems, data pipelines, analysis and interactive websites.',
  keywords: [
    'custom software Tokyo',
    'software development',
    'AI systems',
    'RAG',
    'data pipelines',
    'internal systems',
    'web applications',
    'interactive 3D',
  ],
  alternates: {
    canonical: '/',
    languages: {
      en: '/',
      ja: '/ja',
      'x-default': '/',
    },
  },
  /* The content value from Search Console's HTML-tag method, not the tag.
     Set NEXT_PUBLIC_GSC_VERIFICATION in Vercel and redeploy. Unset, no tag
     is rendered. */
  verification: {
    google: process.env.NEXT_PUBLIC_GSC_VERIFICATION || undefined,
  },
  icons: { icon: '/NPA-transparent.png', apple: '/NPA-transparent.png' },
  openGraph: {
    title: 'Neural Point Analytica | Custom software development in Tokyo',
    description:
      'Custom software development in Tokyo: web applications, internal systems, AI systems, data pipelines, analysis and interactive websites.',
    url: 'https://www.npanalytica.com',
    siteName: 'Neural Point Analytica',
    locale: 'en_US',
    type: 'website',
  },
};

/* A switch that is on is an empty attribute, and one that is off is no
   attribute at all, so a stylesheet tests for it with `html[data-...]`. */
const on = (flag: boolean) => (flag ? '' : undefined);

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${garamond.variable} ${nunito.variable}`}
      /* The switches of `lib/site/flags.ts` that a stylesheet has to see.
         Written here, on the server, so the first paint is already the
         arrangement each switch asks for and nothing rearranges itself once
         script arrives. */
      data-phone-body={on(PHONE_BODY)}
      data-phone-masthead={on(PHONE_BODY && PHONE_MASTHEAD_ART)}
      data-hero-band={HERO_BAND < 1 ? HERO_BAND : undefined}
      data-hero-cta={on(HERO_CTA)}
      data-statement-ring={on(STATEMENT_RING)}
      data-approach-plate={APPROACH_PLATE}
      data-spec-figure={SPEC_FIGURE}
      data-masthead={MASTHEAD_POSTER ? 'poster' : undefined}
      data-cta-link={on(CTA_HEADLINE_LINK)}
      data-work-cta={on(WORK_CTA_BAND)}
      data-form-plate={on(FORM_PLATE)}
    >
      <body>
        <Providers>
          <Preloader />
          <Cursor />
          <Backdrop />
          <Navigation />
          <main className="page">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
