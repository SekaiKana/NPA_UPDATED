'use client';

import { useRef, useState } from 'react';
import { useLang } from '@/components/LangContext';
import Reveal from '@/components/motion/Reveal';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import ShutterEdge from '@/components/motion/ShutterEdge';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import { useStageGround } from '@/hooks/useStageGround';
import { STEP_LEADING_ZERO } from '@/lib/site/flags';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import styles from './Commitment.module.css';
import fx from '@/components/ui/rowFx.module.css';

const STEPS = ['1', '2', '3', '4'] as const;

/* What the band's drawing is while each step is open, in the order of the
   steps, each a picture of what its own text says: the work as it runs today
   with the place it stalls, the agreed structure with what is left out of
   scope, the short cycles it is built in, and the files that are handed
   over. (They were the reel's four pictures at first, which had little to do
   with the steps beside them.) */
const STEP_SHAPES: readonly ShapeKey[] = ['workflow', 'blueprint', 'cycles', 'files'];

/**
 * The four commitment statements, as an expanding stepped list.
 *
 * Replaces the old tab strip. Tabs hide three quarters of the content behind
 * an interaction and read as an app control; a stepped list keeps the whole
 * sequence visible as a numbered progression, which is both more on-register
 * and better for anyone who just wants to read the page top to bottom.
 */
export default function Commitment() {
  const { t } = useLang();
  const [open, setOpen] = useState(0);
  // An ink ground: the canvas may draw on the band once its plate is under it.
  const ground = useRef<HTMLElement>(null);
  useStageGround(ground);

  return (
    <section ref={ground} className={`${styles.section} invert`}>
      {/* The page's one ink band arrives the way a page does: in shutters. */}
      <ShutterEdge />
      {/* The band's own drawing, in light on the ink, beside the steps on a
          wide screen. It is whichever step is open: a change of shape on a
          slot that is already registered turns the body into the new drawing
          where it stands. The section speaks for when it is in place. */}
      <ParticleAnchor
        id="studio-commitment"
        shape={STEP_SHAPES[open] ?? 'workflow'}
        rangeRef={ground}
        className={styles.art}
      />
      <div className={`shell ${styles.shell}`}>
        <Reveal>
          <Decode className="label label-accent" text={t('studio.commitment.label')} />
        </Reveal>
        <DisplayReveal as="h2" className={`display d-md ${styles.title}`}>
          {t('studio.commitment.title')}
        </DisplayReveal>

        <Reveal className={styles.steps} stagger={0.06}>
          {STEPS.map((n, i) => {
            const isOpen = open === i;
            return (
              <div
                key={n}
                className={`${styles.step} ${fx.row} ${
                  /* The open step stays lit without the cursor on it. Its own
                     state is the same state hovering produces, so it is set
                     through the shared flag rather than restyled here. */
                  isOpen ? `${styles.stepOpen} ${fx.rowOn}` : ''
                }`}
              >
                <button
                  type="button"
                  className={`${styles.stepHead} ${fx.hit}`}
                  onClick={() => setOpen(i)}
                  aria-expanded={isOpen}
                  aria-controls={`commit-${n}`}
                >
                  <span className={`${styles.plate} ${fx.plate}`} aria-hidden="true" />
                  <span className={`${styles.stepIndex} ${fx.index}`}>
                    {STEP_LEADING_ZERO ? String(i + 1).padStart(2, '0') : String(i + 1)}
                  </span>
                  {/* The open step is the one being read, so its title is set a
                      size up from the three that are only being listed. */}
                  <span
                    className={`display ${isOpen ? 'd-md' : 'd-sm'} ${styles.stepLabel} ${fx.title}`}
                  >
                    {t(`studio.c${n}.label`)}
                  </span>
                  <span className={`${styles.stepMark} ${fx.mark}`} aria-hidden="true" />
                </button>
                <div
                  id={`commit-${n}`}
                  className={styles.stepBody}
                  /* Height is animated in CSS via grid-template-rows, which
                     unlike max-height needs no magic number and stays correct
                     when the copy reflows or the language changes. */
                  data-open={isOpen ? 'true' : 'false'}
                >
                  <div className={styles.stepBodyInner}>
                    <p>{t(`studio.c${n}.body`)}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}
