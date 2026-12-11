'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { gsap, EASE, EASE_IO } from '@/lib/motion/gsap';
import { setCovered } from '@/lib/motion/curtain';
import { getStageStatus, subscribeStageStatus } from '@/lib/webgl/stageStatus';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useLenis } from '@/components/motion/SmoothScroll';
import { useLang } from '@/components/LangContext';
import styles from './Preloader.module.css';

const SESSION_KEY = 'npa:intro-seen';

/* sessionStorage is external state, so it is read through a store rather than
   copied into component state by an effect. It never changes while the page is
   open, so the subscription is a no-op; the value only matters on mount. */
const introSeenStore = {
  subscribe: () => () => {},
  getSnapshot: () => {
    try {
      return sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      // Private mode or blocked storage: show it, it is only cosmetic.
      return false;
    }
  },
  getServerSnapshot: () => true,
};
/** Long enough to read as deliberate, short enough not to be a toll booth. */
const MIN_MS = 2200;
const MAX_MS = 5200;

/* The way out. The four rules retract one after another, and the sheet starts
   to lift a little before the last of them has gone. */
const RETRACT_S = 0.5;
const RETRACT_STAGGER_S = 0.04;
const LIFT_LEAD_S = 0.15;
/** How long the count takes to run out to 100. Shorter than the retraction it rides inside. */
const COUNT_OUT_S = 0.4;

/** Three figures, so the count keeps its width from 000 to 100. */
const figures = (value: number) => String(Math.round(value)).padStart(3, '0');

/**
 * The intro: a blueprint being drawn, then lifted away.
 *
 * Three rules it follows, because preloaders usually break all of them:
 *
 *  - It is gated on something real (fonts, window load, and the WebGL stage
 *    having its first drawing ready), not a fake timer, so the number means
 *    something. A hard ceiling stops a slow asset holding the page hostage.
 *  - It is skippable (click, key, or scroll) and says so.
 *  - It runs once per session. Coming back to the homepage from /work does not
 *    replay it, which is what makes intros infuriating on the second view.
 *
 * Under reduced motion it never renders at all.
 */
export default function Preloader() {
  const { t } = useLang();
  const reduced = usePrefersReducedMotion();
  const lenis = useLenis();
  const rootRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);
  const seen = useSyncExternalStore(
    introSeenStore.subscribe,
    introSeenStore.getSnapshot,
    introSeenStore.getServerSnapshot
  );

  /* Dismissed is the only piece of real component state here: whether this
     render pass has finished playing the intro. */
  const [dismissed, setDismissed] = useState(false);
  const doneRef = useRef(false);
  /* The number on show. In a ref because the effect starts the count and
     `finish` ends it, and neither should cost a render. */
  const countRef = useRef({ value: 0 });

  const active = !reduced && !seen && !dismissed;

  /* `natural` is true when the intro ends because the page is ready, or
     because the ceiling was reached, and false when the visitor skips it. */
  const finish = useCallback(
    (natural: boolean) => {
      if (doneRef.current) return;
      doneRef.current = true;

      try {
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        /* non-fatal */
      }

      const root = rootRef.current;
      if (!root) {
        setCovered(false);
        setDismissed(true);
        return;
      }

      /* The count stops being an estimate here. Skipped, it holds whatever it
         had reached: nothing has finished loading, and a number that ran on
         to 100 anyway would be saying that something had. */
      const count = countRef.current;
      gsap.killTweensOf(count);

      const tl = gsap
        .timeline({
          onComplete: () => {
            setDismissed(true);
            lenis.current?.start();
            document.body.style.removeProperty('overflow');
          },
        })
        .to(`.${styles.line}`, {
          scaleX: 0,
          transformOrigin: 'right center',
          duration: RETRACT_S,
          ease: EASE_IO,
          stagger: RETRACT_STAGGER_S,
        })
        .addLabel('lift', `-=${LIFT_LEAD_S}`);

      if (natural) {
        /* Ready: the count runs out to 100 while the rules retract, so the
           last thing the sheet says before it lifts is that the page has
           loaded. It rides inside the retraction and adds no time to it. */
        tl.to(
          count,
          {
            value: 100,
            duration: COUNT_OUT_S,
            ease: 'power2.out',
            onUpdate: () => {
              if (counterRef.current) counterRef.current.textContent = figures(count.value);
            },
          },
          0
        );
      }

      /* A skipped count has nothing more to say and goes at once. One that
         has just landed on 100 stays to be read, and goes as the sheet
         starts to move. */
      tl.to(`.${styles.meta}`, { opacity: 0, duration: 0.3 }, natural ? 'lift' : 0)
        /* The page's own entrance starts with the lift, not before it: the hero
           headline rises as the intro goes up, instead of having finished
           rising underneath it. */
        .call(() => setCovered(false), [], 'lift')
        // The curtain lifts rather than fading: a fade reads as a loading state
        // ending, a lift reads as a reveal beginning.
        .to(root, { yPercent: -100, duration: 0.9, ease: EASE_IO }, 'lift');
    },
    [lenis]
  );

  useEffect(() => {
    if (!active) return;

    // Hold the page still underneath the curtain.
    lenis.current?.stop();
    document.body.style.overflow = 'hidden';

    const count = countRef.current;
    count.value = 0;
    const startedAt = performance.now();
    let live = true;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();

      tl.to(`.${styles.line}`, {
        scaleX: 1,
        duration: 0.9,
        ease: EASE,
        stagger: 0.07,
      })
        .from(`.${styles.meta}`, { opacity: 0, duration: 0.5 }, 0.2)
        .from(`.${styles.markInner}`, { yPercent: 110, duration: 1, ease: EASE }, 0.25);

      /* How far the page has got cannot be measured, so while it loads the
         count is an estimate that slows as it climbs: it never jumps and
         never sits at 99. `finish` takes it over at the end. */
      gsap.to(count, {
        value: 100,
        duration: MAX_MS / 1000,
        ease: 'power2.out',
        onUpdate: () => {
          if (counterRef.current) counterRef.current.textContent = figures(count.value);
        },
      });
    }, rootRef);

    /* The WebGL stage counts as settled once it is anything but on its way:
       drawing, absent on this device, or broken. Until then the particle body
       is still compiling its programs and uploading its first drawing, and a
       sheet that lifted now would lift onto the stall. */
    let stopWatching = () => {};
    const stageSettled = new Promise<void>((res) => {
      if (getStageStatus() !== 'pending') {
        res();
        return;
      }
      stopWatching = subscribeStageStatus((status) => {
        if (status !== 'pending') res();
      });
    });

    const ready = Promise.all([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise<void>((res) => {
        if (document.readyState === 'complete') res();
        else window.addEventListener('load', () => res(), { once: true });
      }),
      stageSettled,
    ]);

    const end = () => finish(true);
    const skip = () => finish(false);

    let timeout = 0;
    ready.then(() => {
      if (!live) return;
      const elapsed = performance.now() - startedAt;
      timeout = window.setTimeout(end, Math.max(0, MIN_MS - elapsed));
    });

    // Whatever is still outstanding by now, the page is shown anyway.
    const ceiling = window.setTimeout(end, MAX_MS);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') skip();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', skip, { once: true, passive: true });
    window.addEventListener('touchstart', skip, { once: true, passive: true });

    return () => {
      live = false;
      stopWatching();
      ctx.revert();
      window.clearTimeout(timeout);
      window.clearTimeout(ceiling);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', skip);
      window.removeEventListener('touchstart', skip);
    };
  }, [active, finish, lenis]);

  if (!active) return null;

  return (
    <div
      ref={rootRef}
      className={styles.root}
      role="progressbar"
      aria-label={t('intro.loading')}
      onClick={() => finish(false)}
    >
      <div className={styles.grid} aria-hidden="true">
        <span className={styles.line} />
        <span className={styles.line} />
        <span className={styles.line} />
        <span className={styles.line} />
      </div>

      <div className={styles.mark}>
        <span className={styles.markInner}>Neural Point Analytica</span>
      </div>

      <div className={styles.meta}>
        <span className={styles.counter}>
          <span ref={counterRef}>000</span>
        </span>
        <span className={styles.skip}>{t('intro.skip')}</span>
      </div>
    </div>
  );
}
