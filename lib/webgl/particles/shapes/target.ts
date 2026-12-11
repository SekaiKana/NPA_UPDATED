import type { Vector3 } from 'three';
import { gaussian, mulberry32, type Rand } from './prng';
import { arc, dust, soft } from './stipple';
import { LINE, ShapeWriter, type ShapeDef, type ShapeSample } from './types';

/**
 * The point, and rings round it: somewhere to aim a message.
 *
 *   group 0  a little dust
 *   group 1  inner ring
 *   group 2  middle ring
 *   group 3  outer ring
 *   group 7  the point, at the centre
 *
 * It is the idea of the mark and nothing else: no stroke through it, no breaks
 * in the rings. It has no cross-hairs, ticks or numbers either. Those would
 * make it a gunsight, and it sits beside a contact form. Three rings of one
 * weight, evenly spaced, and the point they are all about.
 *
 * Each ring is its own group so that each can tip on its own axis, a few
 * degrees either way on its own slow sine. Facing the lens, a tip that small
 * hardly changes a ring's outline. What it does is bring one side of the ring
 * nearer, and the lens's perspective then slides the ring a few pixels toward
 * that side, so the three drift a little out of true with one another and
 * back: an instrument at rest rather than a printed target.
 */

/**
 * The rings. `tip` is how far each leans either side of flat, in radians;
 * `about` is the direction, in degrees, of the line it leans about; `rate`
 * and `phase` are its own slow sine; `give` is how much further it leans
 * while the visitor stirs or scrolls.
 */
const RINGS = [
  { radius: 0.32, tip: 0.1, about: 20, rate: 0.37, phase: 0, give: 0.14 },
  { radius: 0.6, tip: 0.12, about: 80, rate: 0.29, phase: 1.9, give: -0.12 },
  { radius: 0.88, tip: 0.08, about: 140, rate: 0.23, phase: 4.1, give: 0.1 },
] as const;

/** Half the width of a ring's ribbon: at the size this is shown, a line one or two dots wide. */
const BAND = 0.006;
/**
 * The point. It carries no ring of its own, because the drawing is its rings.
 * It is as large as rings this fine allow: the accent is kept under 6% of a
 * drawing's ink, and a larger point goes over.
 */
const POINT = 0.045;

/**
 * Shares of the budget. More of it is line than in a drawing of broad
 * strokes: three hairline rings have so little length that the usual fifth of
 * the grains, as halo, turns to fog between them.
 */
const LINE_SHARE = 0.85;
const HALO_SHARE = 0.12;

/** The golden ratio's fractional part: successive multiples space any leading run of dots round a ring as evenly as a sequence can. */
const PHI = 0.6180339887498949;
/** The second number of Roberts' R2 sequence, for a grain's place across the ribbon. */
const R2B = 0.5698402909980532;
const frac = (x: number) => x - Math.floor(x);

/**
 * One ring's ribbon: hard-edged and all but flat. Placed by hand and not with
 * the `arc` helper, which fills a ribbon with one two-dimensional sequence.
 * That suits a broad stroke. A ring this fine prints as a single file of dots,
 * a few hundred to a ring, and all that shows is their spacing along it. There
 * the golden ratio is the even one; the two-dimensional sequence leaves short
 * dashes and gaps.
 */
function ribbon(w: ShapeWriter, rand: Rand, n: number, radius: number, group: number): void {
  const a0 = rand();
  const c0 = rand();
  for (let k = 0; k < n; k += 1) {
    const theta = frac(a0 + (k + 1) * PHI) * Math.PI * 2;
    const r = radius + (frac(c0 + (k + 1) * R2B) * 2 - 1) * BAND;
    w.put(Math.cos(theta) * r, Math.sin(theta) * r, gaussian(rand) * 0.003, group, false, LINE, (k + rand()) / n);
  }
}

function sampleTarget(count: number): ShapeSample {
  const rand = mulberry32(61);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], POINT, false);

  // Shared out by circumference, so all three rings are drawn at one weight.
  const total = RINGS.reduce((sum, ring) => sum + ring.radius, 0);
  const nLine = w.share(LINE_SHARE);
  const nHalo = w.share(HALO_SHARE);
  RINGS.forEach((ring, i) => {
    const part = ring.radius / total;
    const group = i + 1;
    ribbon(w, rand, Math.floor(nLine * part), ring.radius, group);
    arc(w, rand, Math.floor(nHalo * part), { radius: ring.radius, ...soft({ group }) });
  });

  // What is left is a little dust close to the plane of the rings. It keeps clear of the middle, so the point has clean ground to stand on.
  dust(w, rand, w.remaining, { radius: 1, inner: 0.3, flatten: 0.25 });
  return w.finish();
}

/* The line each ring tips about: in its own plane, and a different one for
   each. Plain objects: `makeRotationAxis` only reads x, y and z, and samplers
   stay free of three at run time. */
const AXES = RINGS.map((ring) => {
  const angle = (ring.about * Math.PI) / 180;
  return { x: Math.cos(angle), y: Math.sin(angle), z: 0 } as unknown as Vector3;
});

export const target: ShapeDef = {
  key: 'target',
  sample: sampleTarget,
  bead: [0, 0, 0],
  paper: 0.02,
  animate(groups, time, energy = 0) {
    // Three periods with no common beat, so the rings are never all flat at once for long. Stirred, each leans a few degrees further, its own way.
    RINGS.forEach((ring, i) => {
      groups[i + 1].makeRotationAxis(AXES[i], Math.sin(time * ring.rate + ring.phase) * ring.tip + ring.give * energy);
    });
  },
  // A flat drawing of fine lines: only the dust is allowed to go soft.
  aperture: 0.6,
};
