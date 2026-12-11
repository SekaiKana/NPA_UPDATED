'use client';

import { useRef, useState, type ReactNode } from 'react';
import { gsap, EASE } from '@/lib/motion/gsap';
import { whenUncovered } from '@/lib/motion/curtain';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useLang } from '@/components/LangContext';
import { TransitionLink, useTransitionNav } from '@/components/motion/PageTransition';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Reveal from '@/components/motion/Reveal';
import Magnetic from '@/components/motion/Magnetic';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import { useStageGround } from '@/hooks/useStageGround';
import { useCalmZones } from '@/hooks/useCalmZone';
import { useActiveRow } from '@/hooks/useActiveRow';
import { APPROACH_PLATE, HERO_CTA } from '@/lib/site/flags';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import SectionHead from '@/components/ui/SectionHead';
import IndexRow from '@/components/ui/IndexRow';
import ScrollStatement from '@/components/home/ScrollStatement';
import Odometer from '@/components/motion/Odometer';
import Decode from '@/components/motion/Decode';
import Drift from '@/components/motion/Drift';
import GlassSurface from '@/components/glass/GlassSurface';
import Reel from '@/components/reel/Reel';
import styles from './home.module.css';

/** The three the homepage leads with; /capabilities carries the rest. */
const LEAD_CAPABILITIES = ['1', '2', '3'] as const;

/**
 * The one shown cut off underneath, as a hint that the list continues.
 *
 * Interactive sites rather than whichever key happens to be next, because the
 * teaser is the only capability a visitor sees without clicking through, and
 * this is the one worth spending it on. The row's number is its position in
 * the homepage's own short list, not its position on the capabilities page;
 * the two have never matched and do not need to.
 */
const TEASED_CAPABILITY = '7';

/* What the particle drawing beside the list becomes for each of the three
   rows, in the rows' order: stacked planes for the screens of a web
   application, a network for AI systems, a ledger for the systems a business
   keeps its records in. */
const CAPABILITY_SHAPES: readonly ShapeKey[] = ['planes', 'network', 'ledger'];

/* Ownership, then the first-version guide. Two weeks is typical for a
   tight scope, not a universal promise. */
const SPECS = ['3', '1'] as const;

/* What the hero hands to the particle body as calm zones: each line of the
   headline (a `DisplayReveal` directly inside the h1) and the standfirst.
   The type's own boxes, never the shell they sit in. */
const HERO_CALM = 'h1 > [data-reveal], p';

/**
 * The reveal the hero's standfirst and pill use: the site's `Reveal`, played
 * as soon as the page is uncovered and not when the element scrolls into
 * place.
 *
 * `Reveal` waits until its top edge is within 88% of the screen's height. The
 * hero is on the first screen by definition, and whatever of it sat lower
 * than that mark stayed invisible until the first scroll: the standfirst on
 * most phones, the pill on small tablets. The first screen ended on a bare
 * rule. The headline's lines already play at once (`immediate`), and these
 * two now follow them the same way.
 */
function HeroReveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useIsomorphicLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (reduced) {
      node.dataset.reveal = 'shown';
      gsap.set(node, { clearProps: 'opacity,transform' });
      return;
    }

    /* Held until nothing is covering the page, as `Reveal` is. */
    const held: { ctx?: gsap.Context } = {};
    const cancel = whenUncovered(() => {
      held.ctx = gsap.context(() => {
        gsap.set(node, { opacity: 0, y: 26 });
        node.dataset.reveal = 'shown';
        gsap.to(node, { opacity: 1, y: 0, duration: 1, ease: EASE, delay });
      }, node);
    });

    return () => {
      cancel();
      held.ctx?.revert();
    };
  }, [reduced, delay]);

  return (
    <div ref={ref} data-reveal="">
      {children}
    </div>
  );
}

export default function Home() {
  const { t } = useLang();
  const { navigate } = useTransitionNav();

  const hero = useRef<HTMLElement>(null);
  const heroCopy = useRef<HTMLDivElement>(null);
  useStageGround(hero);
  useCalmZones(heroCopy, HERO_CALM);

  /* The row being read decides the drawing beside the list. Only the three
     rows that are the list's own children are asked: the clipped teaser
     under them sits a level deeper and names no drawing. */
  const capList = useRef<HTMLDivElement>(null);
  const [capShape, setCapShape] = useState<ShapeKey>(CAPABILITY_SHAPES[0]);
  useActiveRow(capList, (i) => setCapShape(CAPABILITY_SHAPES[i] ?? CAPABILITY_SHAPES[0]));

  /* The Approach copy: its label, heading and paragraph. On a plate of its
     own or straight on the page, by `APPROACH_PLATE`. */
  const approachCopy = (
    <>
      <Reveal>
        <Decode className="label" text={t('home.approach.label')} />
      </Reveal>
      <DisplayReveal as="h2" className={`display d-md ${styles.approachTitle}`}>
        {t('home.approach.title')}
      </DisplayReveal>
      <Reveal delay={0.1}>
        <p className="body">{t('home.approach.body')}</p>
      </Reveal>
    </>
  );

  return (
    <>
      {/* ---------- HERO ---------- */}
      <section ref={hero} className={`${styles.hero} invert`} data-hero-stage>
        {/* The particle body's place in the hero, where it draws the mark
            with depth. `inflow` because on a phone and on a tablet held
            upright the slot is a block above the headline, and a page
            without the canvas must not keep that block. Where the slot is
            laid over the band it takes no room and the attribute costs
            nothing. */}
        <ParticleAnchor id="hero" shape="armillary" className={styles.heroArt} inflow />

        <div ref={heroCopy} className={`shell ${styles.heroInner}`}>
          {/* The headline hangs back as the hero scrolls away, and the
              standfirst fades sooner, so the page reads as layered rather
              than as one sheet sliding off. */}
          <Drift depth={0.16} fade={0.55}>
            <h1 className={`display d-xl ${styles.heroTitle}`}>
              <DisplayReveal immediate delay={0.15}>
                {t('home.hero.l1')}
              </DisplayReveal>
              {t('home.hero.l2') && (
                <DisplayReveal immediate delay={0.24}>
                  {t('home.hero.l2')}
                </DisplayReveal>
              )}
              <DisplayReveal immediate delay={0.33} className={styles.heroAccent}>
                {t('home.hero.l3')}
              </DisplayReveal>
            </h1>
          </Drift>

          <Drift className={styles.heroFoot} depth={0.06} fade={1}>
            <HeroReveal delay={0.5}>
              <p className={styles.heroSub}>{t('home.hero.sub')}</p>
            </HeroReveal>
          </Drift>

          {/* The navigation's own call to action, for the widths at which
              the navigation has folded it into the menu (home.module.css
              shows it at 880px and below). After the standfirst here, which
              is the order to read them in; on a phone the stylesheet lifts
              it above the rule so it stays on the first screen.

              It drifts at a rate between its neighbours'. On a phone it
              sits a gap away from each of them, and at either of their
              rates it would be run into by the one that moves differently
              before the hero had left the screen. */}
          {HERO_CTA && (
            <Drift className={styles.heroCta} depth={0.13} fade={1}>
              <HeroReveal delay={0.62}>
                <TransitionLink
                  href="/contact"
                  className={styles.heroPill}
                  data-cursor="expand"
                >
                  {t('nav.cta')}
                </TransitionLink>
              </HeroReveal>
            </Drift>
          )}
        </div>
      </section>

      {/* ---------- STATEMENT ---------- */}
      <ScrollStatement
        label={t('home.statement.label')}
        body={t('home.statement.body')}
      />

      {/* ---------- CAPABILITIES ---------- */}
      <section className={`shell ${styles.section} ${styles.capSection}`} id="capabilities">
        <SectionHead
          label={t('home.cap.label')}
          title={t('home.cap.title')}
          aside={
            <Magnetic>
              <TransitionLink href="/capabilities" className={styles.asideLink}>
                <span className="link-u">{t('home.cap.link')}</span>
                <span aria-hidden="true"> &#8594;</span>
              </TransitionLink>
            </Magnetic>
          }
        />

        {/* The list, and from 1100px up a rail beside it for the particle
            drawing. The rail is laid over the section and takes no room, so
            where no drawing will come the list simply has the full width. */}
        <div className={styles.capSplit}>
          {/* The rail runs from above the list to below it, and the slot
              sticks inside it. The drawing is held in place from when the
              list's top reaches the reading line until its foot leaves it
              (`rangeRef`), and the slot has to be stuck, and so standing
              still, for all of that. */}
          <div className={styles.capRail} aria-hidden="true">
            <ParticleAnchor
              id="capabilities"
              shape={capShape}
              rangeRef={capList}
              className={styles.capArt}
            />
          </div>

          <div ref={capList} className={styles.index}>
            {LEAD_CAPABILITIES.map((n, i) => (
              <IndexRow
                key={n}
                index={String(i + 1)}
                title={t(`cap.${n}.title`)}
                body={t(`cap.${n}.desc`)}
                onActivate={() => navigate('/capabilities')}
              />
            ))}

            {/* The list running off the bottom of the section: a fourth row,
                clipped and faded out, to say there is more without offering it.

                `muted` is what makes it read as a preview rather than a row that
                has failed to work — it drops the hover response, the arrow and
                the view cursor, so there is no affordance to be disappointed by.
                `aria-hidden` because it is a duplicate of content the link
                beside the heading already reaches, and a screen reader should be
                sent there rather than through half a row. */}
            <div className={styles.moreHint} aria-hidden="true">
              <IndexRow
                index={String(LEAD_CAPABILITIES.length + 1)}
                title={t(`cap.${TEASED_CAPABILITY}.title`)}
                body={t(`cap.${TEASED_CAPABILITY}.desc`)}
                muted
              />
            </div>
          </div>
        </div>
      </section>

      {/* ---------- THE REEL ----------
          After the list of what we build, the sequence of a project. */}
      <Reel />

      {/* ---------- THE EDGE ---------- */}
      <section className={`shell ${styles.section}`} id="approach">
        <div className={styles.approach}>
          {/* The spray's balls pass behind this copy, dark on dark type. On a
              frosted plate a ball behind it is a soft blur and every line
              keeps its contrast. The plate is only as large as the copy, so
              the channel between it and the figures stays open for the balls
              to cross in the clear. The reveals are inside the plate: a
              plate inside something still fading would not blur at all. */}
          {APPROACH_PLATE === 'none' ? (
            <div className={styles.approachLead}>{approachCopy}</div>
          ) : (
            <GlassSurface
              className={`${styles.approachLead} ${styles.approachPlate}`}
              radius={3}
              tint={0.84}
              frost
            >
              {approachCopy}
            </GlassSurface>
          )}

          {/* The three claims as a spec table rather than stat cards — reads
              as a datasheet, which is the register the whole site is in. */}
          {/* The datasheet sits on a glass plate: with WebGL live this is a
              real refraction of the field moving behind the page, not a
              backdrop-filter blur. GlassSurface falls back to the blur on
              its own where WebGL is unavailable. */}
          <GlassSurface className={styles.specPanel} radius={3} tint={0.5}>
            <Reveal className={styles.specs} stagger={0.09}>
              {SPECS.map((n) => (
                <div key={n} className={styles.spec}>
                  <Odometer
                    value={t(`home.spec${n}.value`)}
                    className={styles.specValue}
                  />
                  <span className={styles.specUnit}>{t(`home.spec${n}.unit`)}</span>
                  <span className={styles.specLabel}>{t(`home.spec${n}.label`)}</span>
                </div>
              ))}
            </Reveal>
          </GlassSurface>
        </div>
      </section>
    </>
  );
}
