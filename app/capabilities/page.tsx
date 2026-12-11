'use client';

import { useRef, useState } from 'react';
import { useLang } from '@/components/LangContext';
import Reveal from '@/components/motion/Reveal';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import Drift from '@/components/motion/Drift';
import IndexRow from '@/components/ui/IndexRow';
import Caliper from '@/components/ui/Caliper';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import shell from '../page-shell.module.css';
import styles from './capabilities.module.css';

/* Reading order, not key order. The numbers down the page are positional, so
   these are stable identifiers into the copy rather than the figures shown.

   `7` sits second because it is the answer to "can you build us a site like
   this one", and burying that at the bottom of a list of seven is the one
   place it does not do its job. Move it back to the end by putting it last. */
const CAPABILITIES = ['1', '7', '2', '3', '4', '5', '6'] as const;

/* What the particle body draws beside each capability while its row is the
   one being read. Keyed by the copy and not by position, so a row keeps its
   drawing wherever the order above puts it. */
const DRAWINGS: Record<(typeof CAPABILITIES)[number], ShapeKey> = {
  '1': 'planes',
  '2': 'network',
  '3': 'ledger',
  '4': 'streams',
  '5': 'surface',
  '6': 'cube',
  '7': 'icosa',
};

/* What it draws before any row is the one being read, and in the masthead of
   a screen too narrow to keep a drawing beside the list. */
const OPENING: ShapeKey = 'planes';

export default function CapabilitiesPage() {
  const { t } = useLang();

  /* The masthead and the list together. On a wide screen they share one grid
     with the drawing's column, and the drawing stays in place for as long as
     this box is being read: its own slot is stuck and cannot say when. */
  const splitRef = useRef<HTMLDivElement>(null);

  /* The row the caliper is on. It changes when a row boundary is crossed and
     never per frame, so it is ordinary state, and the slot below hands each
     change to the director itself. */
  const [active, setActive] = useState(-1);
  const key = active >= 0 ? CAPABILITIES[active] : undefined;
  const drawing = key ? DRAWINGS[key] : OPENING;

  return (
    <div ref={splitRef} className={`shell ${styles.split}`}>
      <header className={`${shell.masthead} ${styles.masthead}`}>
        {/* The narrow screen's drawing: a block above the label. On a wide
            screen it is not laid out and the slot beside the list is. */}
        <ParticleAnchor
          id="cap-masthead"
          shape={OPENING}
          fit={0.9}
          inflow
          className={styles.mastArt}
        />
        <div className={shell.mastheadInner}>
          {/* A shallow drift. The lead under the title does not sink with it,
              and at a deeper one the title's last line came down over the
              lead while both were still on screen. */}
          <Drift className={shell.mastLead} depth={0.05} fade={0.4}>
            <Reveal>
              <Decode className="label" text={t('cap.label')} />
            </Reveal>
            <DisplayReveal as="h1" className={`display d-lg ${shell.title}`}>
              {t('cap.title')}
            </DisplayReveal>
          </Drift>
          <Reveal delay={0.12} className={shell.lead}>
            <p className="body">{t('cap.desc')}</p>
          </Reveal>
        </div>
      </header>

      <section className={`${shell.sectionTight} ${styles.list}`}>
        {/* The caliper renders the list's own container, so it can measure the
            rows inside it without being handed a ref to a parent that React
            has not attached yet. */}
        <Caliper
          total={CAPABILITIES.length}
          className={styles.index}
          /* The titles change with the language and the rows change height with
             them, so the instrument has to re-measure. It cannot detect that
             itself: see the prop's own note. */
          revision={CAPABILITIES.map((n) => t(`cap.${n}.title`)).join('|')}
          /* The drawing follows the instrument, so the two can never be on
             different rows. */
          onActive={setActive}
        >
          <Reveal stagger={0.07}>
            {CAPABILITIES.map((n, i) => (
              <IndexRow
                key={n}
                index={String(i + 1)}
                title={t(`cap.${n}.title`)}
                body={t(`cap.${n}.desc`)}
              />
            ))}
          </Reveal>
        </Caliper>
      </section>

      {/* The wide screen's drawing. The cell runs the height of the masthead
          and the list, and the slot inside it stays under the navigation
          while they scroll past. */}
      <div className={styles.rail} aria-hidden="true">
        <ParticleAnchor
          id="cap-rail"
          shape={drawing}
          rangeRef={splitRef}
          className={styles.railArt}
        />
      </div>
    </div>
  );
}
