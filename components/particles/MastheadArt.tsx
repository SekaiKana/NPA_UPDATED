'use client';

import type { RefObject } from 'react';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import ParticleAnchor from './ParticleAnchor';
import styles from './MastheadArt.module.css';

interface MastheadArtProps {
  /** Unique on the page. */
  id: string;
  /** The drawing the body holds here. May change while mounted. */
  shape: ShapeKey;
  /**
   * Body radius = fit * the slot's shorter side / 2. A `--fit` set by the
   * caller's class wins over it.
   */
  fit?: number;
  /** The box that decides when the body is in place, if not the slot itself. */
  rangeRef?: RefObject<HTMLElement | null>;
  /**
   * Whether the slot becomes a block above the label below 1000px. A route
   * that opens on something else there (the contact form) passes false and
   * has no drawing in its masthead at that width.
   */
  block?: boolean;
  /** Adjustments from the page. Write them two classes deep. */
  className?: string;
}

/**
 * The particle body's slot in a subpage masthead.
 *
 * Every route below the homepage opens the same way, and where a route
 * carries a drawing in its masthead the drawing stands in the same place too:
 * over the right of the masthead on a wide screen, in a block above the label
 * on a narrow one, and not at all on a phone (the geometry and the phone's
 * switch are in the stylesheet). What differs by route is the drawing.
 *
 * It goes first inside the masthead's header, before the column of type, so
 * that the block is above the label where it is a block. The header has to
 * be positioned for the wide arrangement; the shared shell's masthead is.
 */
export default function MastheadArt({
  id,
  shape,
  fit = 0.9,
  rangeRef,
  block = true,
  className = '',
}: MastheadArtProps) {
  return (
    <ParticleAnchor
      id={id}
      shape={shape}
      fit={fit}
      rangeRef={rangeRef}
      /* Only a slot that can be a block takes room in the flow, and only
         such a slot has to be taken out where no body will be drawn. */
      inflow={block}
      className={`${styles.art} ${block ? '' : styles.noBlock} ${className}`}
    />
  );
}
