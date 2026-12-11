'use client';

import { useRef, type RefObject } from 'react';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';

/** Where down the viewport a row counts as the one being read, 0..1. */
export const READING_LINE = 0.42;

/** Rows that are direct children of the list, which leaves out a row nested
    deeper for show (the homepage's clipped teaser). */
const DIRECT_ROWS = ':scope > [data-index-row]';

/* Where an element is laid out down the page. Summed up the offset chain and
   not read from its rect: the rect moves with the entry animation, and a row
   caught 26px low on its way in is still the row it will be. */
function layoutTop(el: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = el;
  while (node) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

/**
 * Says which row of a list is the one being read.
 *
 * A fine pointer over a row wins. Otherwise it is the row the reading line
 * falls in, a fixed share of the way down the screen: the first row until
 * the list reaches the line, the last once the list has passed it. So a list
 * with rows always has an answer, on a touch screen, from the keyboard and
 * while simply scrolling past, and `-1` means only that it has no rows.
 *
 * `onActive` is called when the answer changes and not otherwise, first of
 * all before the first paint. It is given the row's index among the rows the
 * selector finds, and the row itself.
 *
 * The caliper is built on this, and so is anything else that follows the
 * reader down a list (a drawing that changes with the row). They ask one
 * question in one place, so they cannot give two answers on one screen.
 *
 * The container has to be on the page for as long as the component is.
 */
export function useActiveRow(
  containerRef: RefObject<HTMLElement | null>,
  onActive: (index: number, row: HTMLElement | null) => void,
  options?: { selector?: string }
): void {
  const selector = options?.selector ?? DIRECT_ROWS;

  /* The caller's function is new on every render. It is kept here so that
     the listeners below are bound once, and still call the current one. */
  const latest = useRef(onActive);
  useIsomorphicLayoutEffect(() => {
    latest.current = onActive;
  });

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');

    /* The last place the pointer was, in viewport coordinates, from wherever
       on the page it last moved.

       Kept because scrolling moves the rows under a stationary cursor without
       firing a single pointer event. The row hover updates itself, being CSS,
       so the answer here has to be worked out again against where the rows
       have scrolled to. And taken from the whole window, not from the list:
       a cursor parked beside the list before the scroll began had never
       moved inside it, and the hover lit one row while the reading line
       named another. */
    let pointer: { x: number; y: number } | null = null;

    let current: number | null = null;
    const report = (index: number, row: HTMLElement | null) => {
      if (index === current) return;
      current = index;
      latest.current(index, row);
    };

    /* Read on demand, never cached: the rows are found and measured at the
       moment the question is asked, at most once a frame. Geometry that is
       held has to be invalidated, and every fault this has had was a missing
       invalidation (the entry animation, the fonts, a change of language). */
    const read = () => {
      const rows = Array.from(container.querySelectorAll<HTMLElement>(selector));
      if (rows.length === 0) {
        report(-1, null);
        return;
      }

      /* The pointer's row is whatever the browser itself would hover there:
         the same hit test the row's CSS hover is decided by, so a row under
         the navigation or behind the route curtain is not counted. */
      let index = -1;
      if (pointer) {
        const hit = document.elementFromPoint(pointer.x, pointer.y);
        if (hit) index = rows.findIndex((row) => row.contains(hit));
      }

      if (index === -1) {
        const base = layoutTop(container);
        const line =
          window.innerHeight * READING_LINE - container.getBoundingClientRect().top;
        index = 0;
        for (let i = 0; i < rows.length; i += 1) {
          if (line >= layoutTop(rows[i]) - base) index = i;
        }
      }

      report(index, rows[index]);
    };

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        read();
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!fine.matches || e.pointerType !== 'mouse') return;
      if (pointer) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      } else {
        pointer = { x: e.clientX, y: e.clientY };
      }
      schedule();
    };

    // The pointer has left the page: hand the list back to the reading line.
    const onPointerGone = () => {
      pointer = null;
      schedule();
    };

    read();

    const root = document.documentElement;
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    root.addEventListener('pointerleave', onPointerGone, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    /* The rows change height when the copy does (a change of language) and
       when the list is given a different width, and either can put another
       row on the reading line without a scroll. */
    const sizes = new ResizeObserver(schedule);
    sizes.observe(container);

    // So do the fonts, when they land.
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) schedule();
    });

    return () => {
      live = false;
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerleave', onPointerGone);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [containerRef, selector]);
}
