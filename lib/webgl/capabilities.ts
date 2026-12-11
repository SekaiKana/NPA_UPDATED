/**
 * Device capability probing for the WebGL Stage.
 *
 * Everything here is browser-only and must be called from an effect — the
 * server has no answers and guessing produces a hydration mismatch.
 */

export type DeviceTier = 'none' | 'low' | 'high';

export interface DeviceProfile {
  tier: DeviceTier;
  /** WebGL runs on the CPU here (SwiftShader, llvmpipe, WARP). Always tier
      'low', and the particle body starts at its smallest. */
  software: boolean;
}

/* A renderer string that names a CPU rasteriser. Every pixel it draws is paid
   for in processor time, so it gets the low tier whatever the rest of the
   machine reports. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|software|basic render/i;

/* What the WebGL probe found. It cannot change while the page is open, so it
   is asked once. */
let webgl: { supported: boolean; software: boolean } | null = null;

/**
 * One-shot WebGL2 probe. Creates a throwaway context and immediately
 * releases it via WEBGL_lose_context, so probing never counts against the
 * browser's per-page context budget.
 */
function probeWebGL(): { supported: boolean; software: boolean } {
  if (webgl) return webgl;
  let supported = false;
  let software = false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      supported = true;
      /* Chromium and Safari answer RENDERER with a placeholder and keep the
         real name behind the extension. Firefox answers RENDERER truthfully
         and warns in the console when the extension is asked for, so the
         extension is only tried when the plain answer says nothing. */
      let renderer = String(gl.getParameter(gl.RENDERER) ?? '');
      if (renderer === '' || /^(webkit webgl|mozilla)$/i.test(renderer)) {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '');
      }
      software = SOFTWARE_RENDERER.test(renderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    supported = false;
  }
  webgl = { supported, software };
  return webgl;
}

export function supportsWebGL2(): boolean {
  if (typeof window === 'undefined') return false;
  return probeWebGL().supported;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Classify the device.
 *
 *   'none': render nothing but the static CSS backdrop.
 *   'low':  mount the Stage without the spray, with glass falling back to
 *           CSS backdrop-filter and the field drawn smaller.
 *   'high': the full treatment.
 *
 * Reduced motion outranks everything: a user who asked for stillness gets
 * the static plate regardless of how fast their machine is.
 */
export function getDeviceProfile(): DeviceProfile {
  if (typeof window === 'undefined') return { tier: 'none', software: false };
  if (prefersReducedMotion()) return { tier: 'none', software: false };

  const { supported, software } = probeWebGL();
  if (!supported) return { tier: 'none', software: false };
  if (software) return { tier: 'low', software: true };

  const cores = navigator.hardwareConcurrency ?? 4;
  /* Chromium only. Safari and Firefox do not report memory at all, and
     counting their silence as a small machine put every one of them on the
     low tier, a new MacBook included. Unknown is not low: the core count, the
     pointer and the width still catch the devices this was meant for. */
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.innerWidth < 768;

  if (cores <= 4 || memory <= 4) return { tier: 'low', software: false };
  if (coarsePointer || narrow) return { tier: 'low', software: false };

  return { tier: 'high', software: false };
}

export function getDeviceTier(): DeviceTier {
  return getDeviceProfile().tier;
}

/** Renderer settings derived from the tier. */
export function tierSettings(tier: DeviceTier, software = false) {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  switch (tier) {
    case 'high':
      /* A floor of 1.5, not just a ceiling. On a 1x display `min(dpr, 1.75)`
         resolves to exactly 1, so the canvas renders one sample per CSS
         pixel, and MSAA alone cannot keep a hard silhouette from looking
         hard-edged at that density. Rendering above the display and letting
         the browser downsample is supersampling, and it is what actually
         softens the contour: of the spray's balls against the bone, and of
         every grain of the particle body. */
      return {
        pixelDensity: Math.max(1.5, Math.min(dpr, 1.75)),
        glassWebGL: true,
      };
    case 'low': {
      /* Every phone and tablet is on this tier, and so is a Retina laptop
         with few cores. Held to one canvas pixel per CSS pixel, as this once
         was, a grain 1.6px across is stretched two or three times on the way
         to the screen and the drawing reads as fog beside sharp type. A touch
         screen gets up to 2x, since its points are few and its canvas small;
         a desktop up to 1.5x. A CPU rasteriser stays at 1x: there, frame rate
         is worth more than a sharp grain. */
      if (software) return { pixelDensity: Math.min(dpr, 1), glassWebGL: false };
      const coarse =
        typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
      return {
        pixelDensity: coarse ? Math.min(dpr, 2) : Math.min(dpr, 1.5),
        glassWebGL: false,
      };
    }
    default:
      return { pixelDensity: 1, glassWebGL: false };
  }
}
