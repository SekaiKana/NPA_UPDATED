'use client';

/* The instrument's position and height are written to the node every move. */

'use no memo';

import { useCallback, useRef, type ReactNode } from 'react';
import { gsap } from '@/lib/motion/gsap';
import { useActiveRow } from '@/hooks/useActiveRow';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import styles from './Caliper.module.css';

/* Every row inside the instrument, at any depth: the lists it wraps put a
   reveal wrapper between it and their rows. */
const ROWS = '[data-index-row]';

/**
 * A dimension annotation that measures whichever row you are looking at.
 *
 * Used on the numbered indexes that carry the site's content: two jaws close
 * onto the active row's top and bottom edges, an extension line joins them in
 * the gutter, and a readout gives the row's number against the total.
 *
 * What makes it the page's own rather than a variation on the row hover it sits
 * over is continuity. The row hover is a state each row enters and leaves
 * independently; this is a single object that *travels*, carrying its overshoot
 * from one row to the next. That is a different mechanic, and it is the reason
 * it reads as an instrument rather than as a highlight.
 *
 * It follows the pointer where there is one, and otherwise follows the reading
 * line as the page scrolls. The fallback is not a consolation: on a phone it
 * becomes a position indicator that tells you where you are in the list,
 * which is arguably more useful than the desktop behaviour.
 *
 * Which row that is, it is told by `useActiveRow`, the one place on the site
 * that question is answered. Where the row is, it measures itself.
 */
export default function Caliper({
  children,
  total,
  revision,
  onActive,
  className = '',
}: {
  children: ReactNode;
  /** Denominator in the readout. The row count, stated by the caller. */
  total: number;
  /**
   * Anything that changes when the rows' content changes.
   *
   * The instrument is sized to the row it is measuring, so it has to be told
   * when the rows change shape. It cannot work that out for itself: its own
   * props do not change when the copy inside a sibling does, and the React
   * Compiler will memoise this element and skip re-rendering it entirely. The
   * visible result is an instrument still drawn to the Japanese line heights
   * after a switch back to English, with the bottom jaw through the middle of
   * the next title.
   */
  revision?: string | number;
  /**
   * Told which row the instrument is on, each time that changes: the row's
   * index from 0, or -1 for a list with no rows. For a page that shows
   * something else in step with the list.
   */
  onActive?: (index: number) => void;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const reduced = usePrefersReducedMotion();

  /* The row the instrument is on. */
  const active = useRef(-1);
  /* Whether it has ever actually been placed: the first placement is made
     differently from every one after it. */
  const placed = useRef(false);

  /* Read on demand, never cached.
     Three separate bugs here came from holding geometry and trying to work out
     when it had gone stale: measured during the staggered entry, the rows were
     26px high in the wrong place; measured before the web fonts arrived, they
     were barely half their eventual height; measured before a language change,
     they were sized to the wrong script. Every one of those was a missing
     invalidation rather than a wrong calculation.

     So there is nothing to invalidate. The row is read at the moment the
     instrument needs to know where it is, which is a handful of `offsetTop`
     reads on elements the browser has just laid out anyway. `offsetTop` rather
     than `getBoundingClientRect` because it reports the laid-out position and
     ignores the entry transform. */
  const measure = useCallback((index: number) => {
    const wrap = wrapRef.current;
    const el = wrap?.querySelectorAll<HTMLElement>(ROWS)[index];
    if (!wrap || !el) return null;
    /* Summed up the offset chain, so an element that happens to be
       positioned between a row and the container cannot shift everything. */
    let top = 0;
    let node: HTMLElement | null = el;
    while (node && node !== wrap) {
      top += node.offsetTop;
      node = node.offsetParent as HTMLElement | null;
    }
    return { top, height: el.offsetHeight };
  }, []);

  /** Puts the instrument on a row, at the row's size as it is now. */
  const place = useCallback(
    (index: number) => {
      const bar = barRef.current;
      if (!bar) return;
      const row = measure(index);
      if (!row) {
        // A list with no rows has nothing to measure.
        bar.classList.remove(styles.on);
        return;
      }

      if (readoutRef.current) {
        readoutRef.current.textContent = String(index + 1);
      }
      bar.classList.add(styles.on);

      /* The first placement is a set, not a tween.
         An instrument that slides in from the top of the list on load is
         announcing itself, which is not what it is for: it should simply
         already be measuring the row you arrive at. Travel is what it does
         between rows, once it is on one. */
      if (!placed.current) {
        placed.current = true;
        gsap.set(bar, { y: row.top, height: row.height });
        return;
      }

      gsap.to(bar, {
        y: row.top,
        height: row.height,
        /* Fired on a change of row or of the row's size, never per frame: the
           cost of the whole instrument is one tween every time you cross a
           boundary.

           `back.out` rather than an eased slide: a measuring tool snapping onto
           a subject overshoots and settles, and that overshoot is most of what
           makes this feel like an object instead of a moving rectangle. */
        duration: reduced ? 0 : 0.52,
        ease: 'back.out(1.7)',
        overwrite: true,
      });
    },
    [measure, reduced]
  );

  /* ---- Which row ---- */
  useActiveRow(
    wrapRef,
    (index) => {
      active.current = index;
      place(index);
      onActive?.(index);
    },
    { selector: ROWS }
  );

  /* ---- Where it is ----
     The row can change size under the instrument without the instrument
     changing row, and then nobody above will say so. */
  useIsomorphicLayoutEffect(() => {
    const again = () => {
      if (active.current >= 0) place(active.current);
    };

    /* One more pass after the first paint. The rows are laid out by then
       whatever the entry animation is doing, so this is the placement that is
       guaranteed to be against real geometry. */
    const settle = requestAnimationFrame(again);

    window.addEventListener('resize', again, { passive: true });

    /* The fonts change every row's height when they land. Nothing is cached,
       so this only has to re-apply the position rather than re-derive it. */
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) again();
    });

    return () => {
      live = false;
      cancelAnimationFrame(settle);
      window.removeEventListener('resize', again);
    };
    /* `revision` is not read in the body of this effect. Changing it is the
       point: it re-runs everything above, which re-measures. */
  }, [place, revision]);

  return (
    <div ref={wrapRef} className={`${styles.wrap} ${className}`}>
      <div ref={barRef} className={styles.caliper} aria-hidden="true">
        <span className={`${styles.jaw} ${styles.jawTop}`} />
        <span className={`${styles.jaw} ${styles.jawBottom}`} />
        <span className={styles.stem} />
        <span className={`${styles.tick} ${styles.tickTop}`} />
        <span className={`${styles.tick} ${styles.tickBottom}`} />
        {/* The closing side. Drawn only where the readout is not — see the
            narrow block in the stylesheet. */}
        <span className={`${styles.stem} ${styles.stemRight}`} />
        <span className={`${styles.tick} ${styles.tickTop} ${styles.tickRight}`} />
        <span
          className={`${styles.tick} ${styles.tickBottom} ${styles.tickRight}`}
        />
        <span className={styles.readout}>
          <span ref={readoutRef}>1</span>
          <span className={styles.readoutTotal}>
            {' / '}
            {String(total)}
          </span>
        </span>
      </div>

      {children}
    </div>
  );
}
