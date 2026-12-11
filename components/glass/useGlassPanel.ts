'use client';

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import {
  isGlassEnabled,
  registerGlassSurface,
  subscribeGlassEnabled,
  type GlassShape,
} from '@/lib/webgl/glassStore';
import { WEBGL_GLASS_TINT } from '@/lib/webgl/glass/refraction';

export interface GlassPanelOptions {
  shape?: GlassShape;
  /** Corner radius in px. Ignored for pills, which are always half-height. */
  radius?: number;
  /**
   * 0–1. Opacity of the white plate the copy sits on. This is the legibility
   * control: body text measures against this, never against refraction alone.
   */
  tint?: number;
}

/**
 * Shared behaviour for every glass panel.
 *
 * Returns props to spread onto the element. When the WebGL Stage is live the
 * element also registers itself so GlassLayer can draw real refraction behind
 * it; otherwise it falls back to `backdrop-filter`, which refracts nothing but
 * still reads as glass.
 *
 * `frost` asks for the `backdrop-filter` treatment whether or not the Stage is
 * live, and keeps the panel out of the WebGL layer altogether. The refraction
 * is drawn from the field alone: the grains of the particle body stop dead at
 * a refracted panel's edge, and a ball of the spray crosses it as a hard disc
 * under the milk. A frosted panel blurs everything that is really behind it,
 * so both pass under it as soft shapes and the copy on it keeps its contrast.
 * It is for a plate that lies in their path, with the heavier milk (`tint`)
 * such a plate takes: at that strength the refraction would hardly show
 * anyway.
 */
export function useGlassPanel<T extends HTMLElement>({
  shape = 'rounded',
  radius = 20,
  tint = 0.62,
  frost = false,
}: GlassPanelOptions & { frost?: boolean } = {}) {
  const ref = useRef<T>(null);

  const webglGlass = useSyncExternalStore(
    subscribeGlassEnabled,
    isGlassEnabled,
    () => false
  );
  const refracted = webglGlass && !frost;

  useEffect(() => {
    if (!refracted || !ref.current) return;
    /* The WebGL quad stays near-clear and contributes refraction, dispersion
       and rim light only; the white plate above it does all the milking.
       Tinting in both places would compound into opacity. */
    return registerGlassSurface(ref.current, {
      radius,
      shape,
      tint: WEBGL_GLASS_TINT,
    });
  }, [refracted, radius, shape]);

  return {
    ref,
    'data-glass': refracted ? 'webgl' : 'css',
    style: {
      borderRadius: shape === 'pill' ? 999 : radius,
      /* The plate's milk follows `tint` in both treatments: the stylesheet
         reads it for the plate whichever one draws what is behind it. */
      '--glass-milk': tint,
    } as CSSProperties,
  };
}
