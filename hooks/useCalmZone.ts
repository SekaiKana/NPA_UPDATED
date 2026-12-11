'use client';

import { useEffect, type RefObject } from 'react';
import { useLang } from '@/components/LangContext';
import { registerCalm } from '@/lib/webgl/particles/director';

/**
 * Marks a block of type as a calm zone for the particle body.
 *
 * The body's loose grains are free to drift across the whole screen, and
 * behind a registered block they are drawn at a fraction of their strength,
 * so none of them ever sits between a reader and a word. It is for stray
 * grains only. The drawing itself is kept off type by where its slot is put,
 * never by this.
 *
 * Register the box of the type itself: one line of a headline, a standfirst.
 * A layout box such as a `.shell` covers half the screen and would dim the
 * drawing it was meant to protect the words from.
 */
export function useCalmZone(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return registerCalm(el);
  }, [ref]);
}

/**
 * The same for several blocks at once: every element inside `containerRef`
 * that matches `selector`. For a headline whose lines are separate elements.
 *
 * The matches are collected again when the language changes. A headline that
 * is revealed line by line is rebuilt for the new language, and Japanese may
 * not run to the same number of lines, so the elements registered for one
 * language are not the ones on the page in the other.
 */
export function useCalmZones(
  containerRef: RefObject<HTMLElement | null>,
  selector: string
): void {
  const { lang } = useLang();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const release = Array.from(container.querySelectorAll<HTMLElement>(selector), (el) =>
      registerCalm(el)
    );
    return () => {
      for (const undo of release) undo();
    };
  }, [containerRef, selector, lang]);
}
