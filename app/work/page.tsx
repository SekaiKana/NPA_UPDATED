'use client';

import { useEffect, useState } from 'react';
import { useLang } from '@/components/LangContext';
import { TransitionLink } from '@/components/motion/PageTransition';
import Reveal from '@/components/motion/Reveal';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import Magnetic from '@/components/motion/Magnetic';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import shell from '../page-shell.module.css';
import styles from './work.module.css';

const SLOT_ID = 'work-plate';

/**
 * How near the pointer has to come, as a share of the slot's radius (half its
 * shorter side), before the plate closes its border.
 */
const NEAR = 0.6;

/**
 * The slot for the page's drawing: a plate whose border is not finished.
 *
 * It closes the border while a mouse is near its centre and lets go when the
 * mouse leaves, which is the one thing on this page that answers the visitor.
 * It is a component of its own so that the change of drawing renders this
 * element and nothing else: the title and the label beside it are mid-reveal
 * when a pointer is most likely to cross the plate.
 */
function PlateSlot() {
  const [whole, setWhole] = useState(false);

  useEffect(() => {
    // A finger has no resting place to be near, so only a mouse is listened to.
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const slot = document.querySelector<HTMLElement>(`[data-particle-slot="${SLOT_ID}"]`);
    if (!slot) return;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      /* Read on each move and not kept: the slot's box follows the window,
         the language and the scroll, and a rect that is not dirty costs
         nothing to read. */
      const box = slot.getBoundingClientRect();
      const reach = (Math.min(box.width, box.height) / 2) * NEAR;
      if (reach <= 0) {
        setWhole(false);
        return;
      }
      const dx = e.clientX - (box.left + box.width / 2);
      const dy = e.clientY - (box.top + box.height / 2);
      setWhole(dx * dx + dy * dy <= reach * reach);
    };
    const onLeave = () => setWhole(false);

    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <ParticleAnchor
      id={SLOT_ID}
      shape={whole ? 'plateWhole' : 'plate'}
      inflow
      className={styles.art}
    />
  );
}

/**
 * Work, held back.
 *
 * The route is kept rather than removed so nothing 404s: it is linked from
 * nowhere on the site now, but /case-studies still redirects here (see
 * next.config.ts) and any inbound link from the previous site lands here too.
 * The index and its content module are left in place for when real case
 * studies are ready; this page is the only thing that needs reverting.
 *
 * Until then it is one screen and means to be: the unfinished plate above,
 * the label, title, lead and the one action in a single column below it.
 */
export default function WorkPage() {
  const { t } = useLang();

  return (
    <header className={`shell ${shell.masthead} ${styles.masthead}`}>
      <PlateSlot />
      <div className={`${shell.mastheadInner} ${styles.copy}`}>
        {/* A station that draws nothing, as on the contact page. Where the
            plate is a block above the copy, the footer's mark is straight
            below it, and a body travelling from one to the other crossed the
            title, the lead and the button on the way. Beside a station at
            presence 0 it does not travel: the plate fades where it stands and
            the mark gathers in the footer. It takes no room, and is laid out
            only at the widths where the plate is that block. */}
        <ParticleAnchor
          id="work-rest"
          shape="plate"
          presence={0}
          span={[0.1, 0.1]}
          className={styles.rest}
        />
        {/* No Drift on this route. The copy stands at the foot of a masthead
            a whole screen tall, so it is still in view for most of the
            masthead's way out, and a title falling behind over that distance
            sank onto its own lead. */}
        <div className={shell.mastLead}>
          <Reveal>
            <Decode className="label label-accent" text={t('work.soon.label')} />
          </Reveal>
          <DisplayReveal as="h1" className={`display d-lg ${shell.title}`}>
            {t('work.soon.title')}
          </DisplayReveal>
        </div>
        <Reveal delay={0.12} className={shell.lead}>
          <p className="body">{t('work.soon.desc')}</p>
          {/* A light pull from close by. The reach of the pull grows with the
              width of what it holds, and at the house strength a button this
              wide was drawn up over the lead from a third of the screen away. */}
          <Magnetic className={styles.actionWrap} radius={16} pull={0.08}>
            <TransitionLink href="/contact" className={styles.primary} data-cursor="expand">
              <span className={styles.primaryText}>{t('work.soon.cta')}</span>
              <span className={styles.disc} aria-hidden="true">
                <svg viewBox="0 0 14 14" width="14" height="14" fill="none">
                  <path
                    d="M1.5 7h11M8 2.5 12.5 7 8 11.5"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </TransitionLink>
          </Magnetic>
        </Reveal>
      </div>
    </header>
  );
}
