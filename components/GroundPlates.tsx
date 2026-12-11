'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { listGrounds, setGroundPlate, subscribeGrounds } from '@/lib/webgl/particles/grounds';
import styles from './GroundPlates.module.css';

interface Placed {
  plate: HTMLDivElement;
  /** Whether the plate is in the document. A section with no size gets none. */
  shown: boolean;
  /** What was last written, so a measurement that changed nothing costs no style work. */
  top: number;
  height: number;
}

/**
 * The ink of every ink band, painted under the canvas.
 *
 * An ink section used to be one of two things: opaque CSS, which buried the
 * canvas, or see-through over a ground drawn in WebGL, which left light type
 * on the bone page until the canvas arrived and for good where it never did.
 * Now the ink is a plain element underneath the canvas. The section paints
 * its own ink as it always has; once its plate is in place and the Stage is
 * running, a rule in globals.css lets the section go transparent, and what
 * shows is the same ink one layer down with the canvas drawn over it. Nothing
 * is handed between CSS and WebGL, so there is nothing to see change hands.
 *
 * One plate per section registered in `grounds.ts`, positioned in document
 * coordinates from the section's own rect. Positions are written straight to
 * the plates: nothing here is React state, and nothing here needs the Stage.
 * Where the Stage never mounts the plates lie under sections that never
 * stepped aside, and cost nothing.
 *
 * A placed plate is announced twice: `setGroundPlate`, so the band's shutter
 * can clip the plate along with the band, and `data-ground-plate` on the
 * section, which is what the CSS rule waits for.
 */
export default function GroundPlates() {
  const rootRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<(() => void) | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const placed = new Map<HTMLElement, Placed>();

    const present = (section: HTMLElement, entry: Placed) => {
      /* A band waiting under its shutter is already clipped by the time its
         plate arrives. The plate is born wearing the same clip, or its ink
         would fill the steps until the shutter next moved. */
      entry.plate.style.clipPath = section.style.clipPath;
      root.appendChild(entry.plate);
      entry.shown = true;
      setGroundPlate(section, entry.plate);
      section.dataset.groundPlate = '';
    };

    const withdraw = (section: HTMLElement, entry: Placed) => {
      delete section.dataset.groundPlate;
      setGroundPlate(section, null);
      entry.plate.remove();
      entry.plate.style.clipPath = '';
      entry.shown = false;
    };

    /* Every rect is read before any plate is written, so a pass is one layout
       however many bands there are. Measured against the container rather
       than against scrollY: two rects taken together differ by the same
       amount at any scroll position, fractional ones included.

       The plate has to land on the same device pixel as its section, at both
       edges. Layout works in sixty-fourths of a pixel, so the numbers are put
       back on that grid before they are written: what the subtraction leaves
       in the last decimal places could otherwise tip a plate to the other
       side of a rounding its section went the opposite way on. */
    const measure = () => {
      if (placed.size === 0) return;
      const origin = root.getBoundingClientRect().top;
      const rects: DOMRect[] = [];
      for (const section of placed.keys()) rects.push(section.getBoundingClientRect());

      let i = 0;
      for (const [section, entry] of placed) {
        const rect = rects[i];
        i += 1;
        if (rect.width <= 0 || rect.height <= 0) {
          if (entry.shown) withdraw(section, entry);
          continue;
        }
        const top = Math.round((rect.top - origin) * 64) / 64;
        const height = Math.round(rect.height * 64) / 64;
        if (top !== entry.top) {
          entry.plate.style.top = `${top}px`;
          entry.top = top;
        }
        if (height !== entry.height) {
          entry.plate.style.height = `${height}px`;
          entry.height = height;
        }
        if (!entry.shown) present(section, entry);
      }
    };

    /* A plate moves when its section does, and a section moves when anything
       above it changes height: a route, a language, a font arriving, a
       window resize. Two boxes are watched for that.

       The page's `main` is the one that matters. Every ground is either
       inside it or comes directly after it, so content that grows or shrinks
       above a ground changes the height of main with it.

       The body is not enough on its own. It is never shorter than the screen
       (`min-height: 100vh`), so on a page that does not fill the screen its
       box stays the same while the content above the footer grows or
       shrinks: the footer moved and its plate stayed, with a strip of bare
       page inside the footer or a strip of ink above it until the next
       resize. It is still watched, for a change of width and for anything
       that is ever put in the flow outside main. */
    const sizes = new ResizeObserver(measure);
    sizes.observe(document.body);
    const page = document.querySelector('main');
    if (page) sizes.observe(page);

    const sync = () => {
      const wanted = new Set(listGrounds());
      for (const [section, entry] of placed) {
        if (wanted.has(section)) continue;
        sizes.unobserve(section);
        if (entry.shown) withdraw(section, entry);
        placed.delete(section);
      }
      for (const section of wanted) {
        if (placed.has(section)) continue;
        const plate = document.createElement('div');
        plate.className = styles.plate;
        placed.set(section, { plate, shown: false, top: NaN, height: NaN });
        sizes.observe(section);
      }
      measure();
    };

    /* Registrations are acted on at once, inside the call that makes them. A
       section that unmounts takes its plate with it in the same commit, so a
       band of ink is never left behind on the page that replaces it. */
    sync();
    const unsubscribe = subscribeGrounds(sync);
    measureRef.current = measure;

    let gone = false;
    window.addEventListener('resize', measure);
    document.fonts?.ready.then(() => {
      if (!gone) measure();
    });

    return () => {
      gone = true;
      measureRef.current = null;
      unsubscribe();
      window.removeEventListener('resize', measure);
      sizes.disconnect();
      for (const [section, entry] of placed) {
        if (entry.shown) withdraw(section, entry);
      }
      placed.clear();
    };
  }, []);

  /* The footer outlives the page, and a new route moves it. The observer
     above would catch that a frame later; measuring in the commit that
     brought the route in means the new page's own effects never see a plate
     still lying where the old page's footer was. */
  useIsomorphicLayoutEffect(() => {
    measureRef.current?.();
  }, [pathname]);

  return <div ref={rootRef} className={styles.plates} aria-hidden="true" />;
}
