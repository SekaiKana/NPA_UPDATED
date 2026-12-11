'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { PHONE_BODY } from '@/lib/site/flags';
import {
  registerAnchor,
  setAnchorPresence,
  setAnchorShape,
} from '@/lib/webgl/particles/director';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import styles from './ParticleAnchor.module.css';

/**
 * The width at and below which no anchor registers while `PHONE_BODY` is off.
 * A width and not a pointer test, as it was for the cluster this replaces:
 * the question is how much room a page has, and a narrow desktop window is in
 * the same position as a phone.
 */
const PHONE = '(max-width: 720px)';

interface ParticleAnchorProps {
  /** Unique on the page. */
  id: string;
  /** The drawing the body holds here. May change while mounted. */
  shape: ShapeKey;
  /** 0..1, default 1. May change while mounted. */
  presence?: number;
  /**
   * Body radius = fit * the slot's shorter side / 2. This is only the
   * default: a `--fit` custom property on the slot wins, so a media query can
   * change it along with the slot's box.
   */
  fit?: number;
  /**
   * The box that decides WHEN the body is in place, for a slot that cannot
   * say so itself: a sticky slot stops moving while it is stuck, so the list
   * it rides beside has to speak for it.
   */
  rangeRef?: RefObject<HTMLElement | null>;
  /**
   * For a slot without a range: the body is in place while the slot's centre
   * is between these two shares of the viewport's height, the lower one first.
   */
  span?: [number, number];
  /**
   * The slot takes space in the flow of the page. It is then removed wherever
   * no body will be drawn, so that a page without the canvas never carries an
   * empty block (the rule is with PARTICLE SLOTS in globals.css).
   */
  inflow?: boolean;
  /** The slot's geometry belongs to the caller. */
  className?: string;
}

/**
 * Marks a place for the particle body, and says what it draws there.
 *
 * A page opts in by rendering one of these: the body on the shared canvas
 * goes wherever the registered slots are, and a page with none has no body.
 * The element is empty and draws nothing. Where the canvas never runs there
 * is deliberately no stand-in picture either. A still image in the markup is
 * what every visitor would see first, canvas or not, and one that is wrong
 * far more often than it is right is worse than none.
 *
 * Layout stays in CSS. The caller's class decides where the slot sits and
 * how large it is at each breakpoint, and may set `--fit` there too. A slot
 * that is `display: none` at some width measures as nothing and simply drops
 * out, so no breakpoint is repeated in script.
 */
export default function ParticleAnchor({
  id,
  shape,
  presence,
  fit,
  rangeRef,
  span,
  inflow = false,
  className = '',
}: ParticleAnchorProps) {
  const ref = useRef<HTMLDivElement>(null);
  /* What the anchor should be showing now. The registration below reads it
     when it has to register again, so it always registers the current drawing
     and not the one this component first mounted with. */
  const live = useRef({ shape, presence });

  /* A change of drawing or of presence goes to the anchor that is already
     registered. `setAnchorShape` is how the director learns that a drawing
     was swapped in place, which is what lets the body turn into the new one
     where it stands. A fresh registration says only that the set of anchors
     changed. */
  useEffect(() => {
    live.current.shape = shape;
    setAnchorShape(id, shape);
  }, [id, shape]);

  useEffect(() => {
    live.current.presence = presence;
    setAnchorPresence(id, presence ?? 1);
  }, [id, presence]);

  // Two numbers and not the array, which a caller may build afresh each render.
  const spanEnter = span?.[0];
  const spanLeave = span?.[1];

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    /* Read here and not through `useMediaQuery`, which reports false for the
       server and for the hydrating render: on a phone the anchor would
       register, the body would form, and a render later it would be taken
       away again. Inside an effect the first answer is already the true one. */
    const phone = PHONE_BODY ? null : window.matchMedia(PHONE);
    let registered: { fit: number; undo: () => void } | null = null;

    const readFit = () => {
      const styled = parseFloat(getComputedStyle(el).getPropertyValue('--fit'));
      if (Number.isFinite(styled) && styled > 0) return styled;
      return fit !== undefined && Number.isFinite(fit) && fit > 0 ? fit : 1;
    };

    const sync = () => {
      if (phone?.matches) {
        registered?.undo();
        registered = null;
        return;
      }
      /* A slot that is not laid out at this width has no box for a fit to
         apply to, and usually no `--fit` either. What is registered stands
         until the slot is back; the director passes over it meanwhile. */
      if (registered && el.offsetWidth === 0 && el.offsetHeight === 0) return;
      const next = readFit();
      if (registered?.fit === next) return;
      /* The new registration is made before the old one is undone, so the
         set of anchors never lacks this one. Listeners hear each change as
         it happens, and the Stage lets go of any shape that no anchor asks
         for. */
      const before = registered;
      registered = {
        fit: next,
        undo: registerAnchor(el, {
          id,
          shape: live.current.shape,
          presence: live.current.presence,
          fit: next,
          range: rangeRef?.current ?? null,
          span:
            spanEnter !== undefined && spanLeave !== undefined
              ? [spanEnter, spanLeave]
              : undefined,
        }),
      };
      before?.undo();
    };

    sync();

    /* `--fit` belongs to the stylesheet, and a media query may change it
       with or without changing the slot's box. Both are watched, and the
       anchor is registered again only when the number really is different. */
    const sizes = new ResizeObserver(sync);
    sizes.observe(el);
    window.addEventListener('resize', sync);
    phone?.addEventListener('change', sync);

    return () => {
      phone?.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
      sizes.disconnect();
      registered?.undo();
    };
  }, [id, fit, rangeRef, spanEnter, spanLeave]);

  return (
    <div
      ref={ref}
      className={`${styles.slot} ${className}`}
      aria-hidden="true"
      data-particle-slot={id}
      data-inflow={inflow ? '' : undefined}
    />
  );
}
