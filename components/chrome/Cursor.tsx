'use client';

/* The ticker writes the dot's and the ring's state straight to their nodes. */

'use no memo';

import { useEffect, useRef } from 'react';
import { gsap } from '@/lib/motion/gsap';
import { getBodyState } from '@/lib/webgl/particles/director';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useFinePointer } from '@/hooks/useMediaQuery';
import styles from './Cursor.module.css';

/**
 * Custom cursor: a small filled dot that tracks precisely, plus a hairline
 * ring that trails behind it.
 *
 * The native cursor is never hidden globally, only over the page body, and
 * only on fine pointers. Hiding the system cursor site-wide is the mistake
 * that makes these feel broken: form fields still need an I-beam, and a
 * visitor whose JS half-loads should never be left with no pointer at all.
 *
 * Elements opt into states with `data-cursor="expand"` or `data-cursor="view"`.
 * Where no element has claimed the pointer and it is over the particle body,
 * the state is `stir`. Over an `.invert` section both parts switch to the
 * light palette so they stay visible on ink.
 */
export default function Cursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const fine = useFinePointer();
  const enabled = fine && !reduced;

  useEffect(() => {
    if (!enabled) return;
    const dot = dotRef.current;
    const ring = ringRef.current;
    if (!dot || !ring) return;

    document.body.classList.add(styles.hideNative);

    // The dot is nearly instant; the ring lags, which is what reads as weight.
    const dotX = gsap.quickTo(dot, 'x', { duration: 0.08, ease: 'none' });
    const dotY = gsap.quickTo(dot, 'y', { duration: 0.08, ease: 'none' });
    const ringX = gsap.quickTo(ring, 'x', { duration: 0.5, ease: 'power3.out' });
    const ringY = gsap.quickTo(ring, 'y', { duration: 0.5, ease: 'power3.out' });

    let visible = false;
    // Where the pointer last was, for the times the page moves and it does not.
    let x = 0;
    let y = 0;
    // The page has scrolled since the cursor last looked at what is under it.
    let stale = false;
    // A link, a button or a `data-cursor` element has the pointer.
    let claimed = false;

    const setState = (state: string) => {
      if (ring.dataset.state === state) return;
      ring.dataset.state = state;
      dot.dataset.state = state;
    };

    /* The particle body is drawn on the canvas behind the page, and its slot
       takes no pointer events, so no element can say that the pointer is over
       it. The Stage publishes where it last drew the body instead. Only a
       drawing that has arrived counts: one still gathering, or passing
       between two places, is not yet something to stir. */
    const overBody = () => {
      const body = getBodyState();
      return (
        body.inPlace !== null &&
        body.presence > 0.5 &&
        Math.hypot(x - body.x, y - body.y) <= body.radius
      );
    };

    const read = (el: Element | null) => {
      const target = el?.closest<HTMLElement>('[data-cursor], a, button') ?? null;
      claimed = target !== null;
      setState(target ? (target.dataset.cursor ?? 'expand') : overBody() ? 'stir' : 'default');

      /* Light cursor over dark ground. `.invert` is the single marker for an
         ink section anywhere on the site: the navigation bar watches it to
         flip its own treatment, and the ink plate under the canvas is laid
         for the section carrying it. Keying off the same class is what keeps
         the cursor in step with the background instead of tracking scroll
         position separately and drifting out of sync. Works for the footer
         and any future ink band for free. */
      const ground = el?.closest('.invert') ? 'dark' : 'light';
      if (ring.dataset.ground !== ground) {
        ring.dataset.ground = ground;
        dot.dataset.ground = ground;
      }
    };

    const onMove = (e: MouseEvent) => {
      if (!visible) {
        visible = true;
        gsap.to([dot, ring], { autoAlpha: 1, duration: 0.3 });
      }
      x = e.clientX;
      y = e.clientY;
      dotX(x);
      dotY(y);
      ringX(x);
      ringY(y);

      stale = false;
      read(e.target instanceof Element ? e.target : null);
    };

    /* A scroll slides the page along under a pointer that has not moved, and
       no mousemove reports it: the ring kept the state of whatever had been
       there, so it sat open over empty ground and closed over a row. The
       scroll only leaves a note. The look is taken on the next tick, so a
       burst of scroll events costs one hit test a frame. */
    const onScroll = () => {
      stale = true;
    };

    const onTick = () => {
      if (!visible) return;
      if (stale) {
        stale = false;
        read(document.elementFromPoint(x, y));
      } else if (!claimed) {
        // The body can arrive under a pointer at rest, and it can leave.
        setState(overBody() ? 'stir' : 'default');
      }
    };

    const onLeave = () => {
      visible = false;
      gsap.to([dot, ring], { autoAlpha: 0, duration: 0.25 });
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('mouseleave', onLeave);
    gsap.ticker.add(onTick);

    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('mouseleave', onLeave);
      gsap.ticker.remove(onTick);
      document.body.classList.remove(styles.hideNative);
      gsap.killTweensOf([dot, ring]);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div aria-hidden="true">
      <div ref={ringRef} className={styles.ring} />
      <div ref={dotRef} className={styles.dot} />
    </div>
  );
}
