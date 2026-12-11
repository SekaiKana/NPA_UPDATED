import { mulberry32 } from './prng';
import { dust as scatter } from './stipple';
import { ShapeWriter, type ShapeDef, type ShapeSample } from './types';

/**
 * No drawing at all: a loose cloud, with no point.
 *
 * A fallback only. Nothing on the site asks for it by design; it is what the
 * body holds if a page names a drawing that failed to load.
 */
function sampleDust(count: number): ShapeSample {
  const rand = mulberry32(29);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], 0.035);
  scatter(w, rand, w.remaining, { radius: 1.2, inner: 0.15, flatten: 0.55 });
  return w.finish();
}

export const dust: ShapeDef = {
  key: 'dust',
  sample: sampleDust,
  bead: null,
  tilt(time, out) {
    out.set(0, time * 0.03, 0);
  },
  aperture: 1.3,
};
