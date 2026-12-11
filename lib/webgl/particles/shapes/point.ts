import { mulberry32 } from './prng';
import { dust as scatter } from './stipple';
import { ShapeWriter, type ShapeDef, type ShapeSample } from './types';

/**
 * The point alone.
 *
 * Every other grain is dust, which the bone page never draws: so on the page
 * this is one walnut dot and nothing else, and when the body moves on, the
 * next drawing gathers out of a cloud round it.
 */
function samplePoint(count: number): ShapeSample {
  const rand = mulberry32(23);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], 0.05);
  scatter(w, rand, w.remaining, { radius: 0.9, inner: 0.2, flatten: 0.55 });
  return w.finish();
}

export const point: ShapeDef = {
  key: 'point',
  sample: samplePoint,
  bead: [0, 0, 0],
  paper: 0.08,
  aperture: 1.2,
};
