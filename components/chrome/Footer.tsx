'use client';

import { useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useLang } from '@/components/LangContext';
import { TransitionLink } from '@/components/motion/PageTransition';
import Magnetic from '@/components/motion/Magnetic';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Reveal from '@/components/motion/Reveal';
import Decode from '@/components/motion/Decode';
import ShutterEdge from '@/components/motion/ShutterEdge';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import { useStageGround } from '@/hooks/useStageGround';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { CTA_HEADLINE_LINK, WORK_CTA_BAND } from '@/lib/site/flags';
import Image from 'next/image';
import styles from './Footer.module.css';

const EMAIL = 'sekai.kanamori@npanalytica.com';

const INDEX = [
  { href: '/capabilities', key: 'nav.capabilities' },
  { href: '/studio', key: 'nav.studio' },
  { href: '/contact', key: 'nav.contact' },
];

/* Japanese documents a crawler can request. Kept off the pill: the pill is
   the homepage's navigation, and these are a language, not a fourth section. */
const JA_LINKS = [
  { href: '/ja', label: '概要' },
  { href: '/ja/ai-agent', label: 'AIエージェント' },
  { href: '/ja/dx-web', label: 'Webサイト' },
];

/**
 * Site footer, doubling as the closing call to action.
 *
 * It is one composed screen, and every page ends on the mark: the particle
 * body's last drawing on any route is the flat NPA mark, in a slot of its
 * own above the link row.
 *
 * The big prompt is suppressed on /contact, because asking someone to get in
 * touch on the page where they are already getting in touch is noise. It is
 * suppressed on /work for the same reason while `WORK_CTA_BAND` is off: that
 * page's one action already goes to /contact. On both, the link row and the
 * mark close the page.
 */
export default function Footer() {
  const { t } = useLang();
  const pathname = usePathname();
  const showCta = pathname !== '/contact' && (WORK_CTA_BAND || pathname !== '/work');
  // An ink ground: the canvas may draw on the footer once its plate is under it.
  const ground = useRef<HTMLElement>(null);
  useStageGround(ground);

  /* The mark's slot is sized so that the whole mark is on screen at the last
     scroll position: whatever a screen has left once the navigation and the
     link row with its base line are in. How tall those two are depends on the
     language, the width and the fonts, so it is measured and handed to the
     stylesheet as `--foot-low`. */
  const low = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    const footer = ground.current;
    const el = low.current;
    if (!footer || !el) return;
    const write = () => footer.style.setProperty('--foot-low', `${el.offsetHeight}px`);
    write();
    const sizes = new ResizeObserver(write);
    sizes.observe(el);
    return () => {
      sizes.disconnect();
      footer.style.removeProperty('--foot-low');
    };
  }, []);

  return (
    <footer
      ref={ground}
      className={`${styles.footer} invert`}
      data-cta={showCta ? '' : undefined}
    >
      {/* The ink rises into the page in five columns, the way a route change
          covers it, and draws level before the first line of type. */}
      <ShutterEdge />
      {showCta && (
        <section className={styles.cta}>
          <div className="shell">
            <Decode key={`cta-label-${pathname}`} className="label label-accent" text={t('cta.label')} />
            {CTA_HEADLINE_LINK ? (
              <>
                {/* The headline is the action. The h2 keeps a string child:
                    DisplayReveal splits it again for the other language only
                    when it can see the text change. The arrow is outside the
                    reveal and has its own, a beat later, so it never shows
                    beside a headline that has yet to rise. */}
                <TransitionLink href="/contact" className={styles.ctaHead} data-cursor="expand">
                  <DisplayReveal
                    key={`cta-title-${pathname}`}
                    as="h2"
                    className={`display ${styles.ctaHeadline}`}
                  >
                    {t('cta.title')}
                  </DisplayReveal>
                  <Reveal key={`cta-disc-${pathname}`} delay={0.2} className={styles.ctaDiscSlot}>
                    <Magnetic>
                      <span aria-hidden="true" className={styles.ctaDisc}>
                        <svg viewBox="0 0 24 24" fill="none" className={styles.ctaDiscArrow}>
                          <path
                            d="M4 12h16M13 5l7 7-7 7"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </Magnetic>
                  </Reveal>
                </TransitionLink>
                <Reveal key={`cta-body-${pathname}`} delay={0.3}>
                  <p className={`body ${styles.ctaBody}`}>{t('cta.body')}</p>
                </Reveal>
              </>
            ) : (
              <>
                <DisplayReveal key={`cta-title-${pathname}`} as="h2" className={`display d-lg ${styles.ctaTitle}`}>
                  {t('cta.title')}
                </DisplayReveal>
                <Magnetic>
                  <TransitionLink href="/contact" className={styles.ctaLink} data-cursor="expand">
                    <span>{t('cta.button')}</span>
                    <span aria-hidden="true" className={styles.ctaArrow}>&#8594;</span>
                  </TransitionLink>
                </Magnetic>
              </>
            )}
          </div>
        </section>
      )}

      <div ref={low} className={`shell ${styles.low}`}>
        <div className={styles.grid}>
          <div className={styles.brand}>
            {/* The light artwork, not the dark one filtered: see
                Footer.module.css. It is the stand-in, shown only where no
                particle body runs (reduced motion, no canvas). Everywhere
                else the footer's ink is a plate under the shared canvas and
                the mark is drawn on it in light, in the slot below, so the
                small picture would be the same mark twice. */}
            <Image
              src="/NPA-White.png"
              alt=""
              width={44}
              height={44}
              className={styles.brandMark}
            />
            <span className={styles.brandName}>Neural Point Analytica</span>
          </div>

          <nav className={styles.col} aria-label={t('a11y.footer')}>
            <Decode key={`nav-${pathname}`} className="label" text={t('footer.nav')} />
            <ul className={styles.list}>
              {INDEX.map((item) => (
                <li key={item.href}>
                  <TransitionLink href={item.href} className="link-u">
                    {t(item.key)}
                  </TransitionLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className={styles.col}>
            <Decode key={`contact-${pathname}`} className="label" text={t('footer.contact')} />
            <a href={`mailto:${EMAIL}`} className={`${styles.email} link-u`}>
              {EMAIL}
            </a>
          </div>
        </div>

        {/* Where the body draws the mark. On a wide screen the slot is lifted
            out of the flow to stand above the link row at the right; on a
            narrow one it is a block here, between the links and the base
            line. Either way it is the last thing the body draws on the page.
            `inflow` takes the block away wherever no body will come.

            Only beside the prompt. On a page without it (/contact, and /work
            while its band is off) the mark stood alone at the right of an
            empty band of ink, which read as something missing, so there the
            footer is its links and its base line and the small picture of
            the mark stands in the brand column. */}
        {showCta && (
          <ParticleAnchor id="footer-mark" shape="mark" fit={0.92} inflow className={styles.mark} />
        )}

        <div className={styles.base}>
          <span className="meta">{t('footer.copy')}</span>
          <nav className={styles.jaIndex} aria-label="日本語のページ">
            {JA_LINKS.map((link) => (
              <TransitionLink
                key={link.href}
                href={link.href}
                className="link-u"
                aria-current={pathname === link.href ? 'page' : undefined}
              >
                {link.label}
              </TransitionLink>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
