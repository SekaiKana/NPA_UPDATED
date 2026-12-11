'use client';

import { useEffect, type RefObject } from 'react';
import { registerGround } from '@/lib/webgl/particles/grounds';

/**
 * Declares that a section is an ink ground.
 *
 * Every `.invert` section paints its own ink, and that is all a visitor
 * without the canvas ever needs. Registering it here is what lets the canvas
 * draw on it: `GroundPlates` lays a plate of the same ink under the canvas
 * for each registered section, the section steps aside for it once the Stage
 * is running (the rule is with INVERTED SECTIONS in globals.css), and the
 * particle body learns where the ink is, so a grain can be light over the
 * band and ink over the page with the split exactly on the band's edge.
 *
 * Pass the ref of the section itself, the element that carries `invert`.
 */
export function useStageGround(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return registerGround(el);
  }, [ref]);
}
