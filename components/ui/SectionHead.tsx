'use client';

import type { ReactNode } from 'react';
import Reveal from '@/components/motion/Reveal';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import styles from './SectionHead.module.css';

/* The two sizes a section heading comes in, as classes of the display scale
   in globals.css. */
const SIZE = { head: 'd-head', md: 'd-md' } as const;

/**
 * The label-plus-display pairing that opens every section.
 *
 * Kept in one component so that the step from the small sans label to the
 * serif heading is the same on every page. Set by hand, section by section,
 * it drifts, and that step is most of what makes the pages read as one
 * system.
 */
export default function SectionHead({
  label,
  title,
  aside,
  size = 'head',
  titleClassName = '',
}: {
  label: string;
  title: ReactNode;
  aside?: ReactNode;
  /**
   * `head` is the section heading of the display scale. `md` is the step
   * below it, for a head that stands over type larger than itself, where the
   * full size would compete with what it introduces.
   */
  size?: keyof typeof SIZE;
  /** Extra class for the heading, for a section that needs to set it differently. */
  titleClassName?: string;
}) {
  return (
    <div className={`${styles.head} ${aside ? '' : styles.solo}`}>
      <div className={styles.lead}>
        <Reveal>
          <Decode className="label" text={label} />
        </Reveal>
        <DisplayReveal
          as="h2"
          className={`display ${SIZE[size]} ${styles.title} ${
            size === 'md' ? styles.md : ''
          } ${titleClassName}`}
        >
          {title}
        </DisplayReveal>
      </div>
      {aside ? <div className={styles.aside}>{aside}</div> : null}
    </div>
  );
}
