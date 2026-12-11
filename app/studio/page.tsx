'use client';

import { useRef } from 'react';
import { useLang } from '@/components/LangContext';
import Reveal from '@/components/motion/Reveal';
import LinkedInMark from '@/components/ui/LinkedInMark';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import Drift from '@/components/motion/Drift';
import SectionHead from '@/components/ui/SectionHead';
import IndexRow from '@/components/ui/IndexRow';
import DrawnRule from '@/components/ui/DrawnRule';
import Caliper from '@/components/ui/Caliper';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import Commitment from '@/components/studio/Commitment';
import { useCalmZone } from '@/hooks/useCalmZone';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import shell from '../page-shell.module.css';
import fx from '@/components/ui/rowFx.module.css';
import styles from './studio.module.css';

const PRINCIPLES = ['1', '2', '3'] as const;

/* `linkedin` is optional and Rentaro has none on purpose: no profile was
   given for him, and a guessed URL on a named person is worse than no link. */
const TEAM: { name: string; key: string; linkedin?: string }[] = [
  {
    name: 'Sekai Kanamori',
    key: 'm1',
    // Supplied without a scheme; an href without one is read as a relative path.
    linkedin: 'https://www.linkedin.com/in/sekaimiller',
  },
  { name: 'Ryo Kitano', key: 'm2', linkedin: 'https://www.linkedin.com/in/ryo-kitano/' },
  {
    name: 'Kosei Nakamura',
    key: 'm3',
    linkedin: 'https://www.linkedin.com/in/kosei-nakamura-5a27b935b/',
  },
  { name: 'Rentaro Sato', key: 'm4' },
];

export default function StudioPage() {
  const { t } = useLang();
  /* The stretch of the page the armillary rides: the masthead and the list
     under it, less the last of it (see `.rideRange`). */
  const range = useRef<HTMLDivElement>(null);
  /* The lead is the one block of running text the drawing's loose grains can
     drift behind, so they are kept quiet there. */
  const lead = useRef<HTMLParagraphElement>(null);
  useCalmZone(lead);

  /* The drawing stands level with the title: its slot is hung so that the
     middle of the logo is the middle of "About". How far down the page that
     is depends on the title's size and on the lead under it, so it is
     measured and handed to the stylesheet (`--about-mid`, read by
     `.rideArt`). */
  const ride = useRef<HTMLDivElement>(null);
  const title = t('studio.title');
  useIsomorphicLayoutEffect(() => {
    const el = ride.current;
    const heading = el?.querySelector('h1');
    if (!el || !heading) return;
    const place = () => {
      const box = el.getBoundingClientRect();
      const text = heading.getBoundingClientRect();
      if (text.height === 0) return;
      el.style.setProperty('--about-mid', `${Math.round(text.top - box.top + text.height / 2)}px`);
    };
    place();
    const sizes = new ResizeObserver(place);
    sizes.observe(heading);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [title]);

  return (
    <>
      <div ref={ride} className={styles.ride}>
        <div ref={range} className={styles.rideRange} aria-hidden="true" />
        {/* On a wide screen the drawing stands in the right half and stays
            there while the masthead and the list go by. A sticky slot stops
            moving once it is stuck, so the range above speaks for it. */}
        <ParticleAnchor
          id="studio-armillary"
          shape="armillary"
          rangeRef={range}
          className={styles.rideArt}
        />

        <header className={`shell ${shell.masthead} ${styles.mast}`}>
          {/* On a narrow one there is no right half to stand in, so it is a
              block of its own above the label. Only one of the two slots is
              ever laid out, and the one that is not simply drops out. */}
          <ParticleAnchor
            id="studio-armillary-block"
            shape="armillary"
            className={styles.mastArt}
            inflow
          />
          <div className={shell.mastheadInner}>
            {/* A shallow drift. The lead stands a line under the title and does
                not sink with it, so at the depth other mastheads use the title
                came down over the lead's first line while both were on screen. */}
            <Drift className={shell.mastLead} depth={0.03} fade={0.4}>
              <Reveal>
                <Decode className="label" text={t('studio.label')} />
              </Reveal>
              <DisplayReveal as="h1" className={`display d-lg ${shell.title}`}>
                {title}
              </DisplayReveal>
            </Drift>
            <Reveal delay={0.12} className={`${shell.lead} ${styles.lead}`}>
              <p ref={lead} className="body">
                {t('studio.desc')}
              </p>
            </Reveal>
          </div>
        </header>

        {/* ---------- PRINCIPLES ---------- */}
        <section className={`shell ${shell.sectionTight} ${shell.endsOnInk}`}>
          <div className={styles.practices}>
            <Reveal>
              <Decode className="label" text={t('studio.principles.label')} />
            </Reveal>
            {/* The same instrument the capabilities index carries, so a numbered
                list behaves the same way wherever it appears on the site. */}
            <Caliper
              total={PRINCIPLES.length}
              className={styles.principles}
              revision={PRINCIPLES.map((n) => t(`studio.p${n}.title`)).join('|')}
            >
              <Reveal stagger={0.07}>
                {PRINCIPLES.map((n, i) => (
                  <IndexRow
                    key={n}
                    index={String(i + 1)}
                    title={t(`studio.p${n}.title`)}
                    body={t(`studio.p${n}.desc`)}
                  />
                ))}
              </Reveal>
            </Caliper>
          </div>
        </section>
      </div>

      {/* ---------- COMMITMENT ---------- */}
      <Commitment />

      {/* ---------- TEAM ---------- */}
      <section className={`shell ${shell.section}`}>
        <SectionHead
          label={t('studio.team.label')}
          title={t('studio.team.title')}
          size="md"
        />

        <div className={styles.team}>
          {TEAM.map((member, i) => (
            <Reveal
              key={member.name}
              delay={i * 0.06}
              className={`${styles.member} ${fx.row}`}
            >
              {/* The entry's rule, ruled in across the row one entry after another. */}
              <DrawnRule delay={i * 0.09} />
              <span className={`${styles.memberPlate} ${fx.plate}`} aria-hidden="true" />
              {/* The index used to sit on the portrait. With the photographs
                  gone it heads the row, in the column every numbered list on
                  the site keeps its number in. */}
              <span className={`${styles.memberIndex} ${fx.index}`}>{String(i + 1)}</span>
              <div className={styles.memberWho}>
                <h3 className={`display ${styles.memberName} ${fx.title}`}>{member.name}</h3>
                <p className={`${styles.memberRole} ${fx.trail}`}>
                  {t(`studio.${member.key}.title`)}
                </p>
              </div>
              <p className={styles.memberBio}>{t(`studio.${member.key}.bio`)}</p>
              {/* The cell stays when there is no link to put in it, so the
                  row keeps its four columns and the bio its measure. */}
              <div className={styles.memberRef}>
                {member.linkedin ? (
                  <a
                    className={styles.memberLink}
                    href={member.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    /* Four entries would otherwise give a screen reader four
                       links all called "LinkedIn" with nothing to tell them
                       apart. The visible label stays short. */
                    aria-label={t('a11y.linkedin').replace('{name}', member.name)}
                  >
                    <LinkedInMark className={styles.memberMark} />
                    <span className="link-u">{t('studio.linkedin')}</span>
                    <span aria-hidden="true"> &#8599;</span>
                  </a>
                ) : null}
              </div>
            </Reveal>
          ))}
        </div>
      </section>
    </>
  );
}
