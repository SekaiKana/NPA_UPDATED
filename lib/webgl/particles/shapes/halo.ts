import type { Vector3 } from 'three';
import { gaussian, mulberry32 } from './prng';
import { HALO, LINE, ShapeWriter, type ShapeDef, type ShapeSample } from './types';

/**
 * A single thin ring, for a block of text to sit inside.
 *
 *   group 0  the ring
 *   group 7  the point, which travels the ring
 *
 * Drawn as a ring rather than a disc on purpose: the middle has to stay empty,
 * because the middle is where the statement is set.
 */
const RADIUS = 0.92;
/** Half the ring's width: a line a few pixels wide at the size it is shown. */
const BAND = 0.008;
/** Where on the ring the point starts, in degrees. */
const BEAD_AT = 35;

const R2A = 0.7548776662466927;
const R2B = 0.5698402909980532;
const frac = (x: number) => x - Math.floor(x);

const BEAD_ANGLE = (BEAD_AT * Math.PI) / 180;
const BEAD: [number, number, number] = [Math.cos(BEAD_ANGLE) * RADIUS, Math.sin(BEAD_ANGLE) * RADIUS, 0];

function sampleHalo(count: number): ShapeSample {
  const rand = mulberry32(17);
  const w = new ShapeWriter(count);
  w.bead(BEAD, 0.03);

  // A little of it has come loose; drawn in light only.
  const stray = w.share(0.04);
  for (let k = 0; k < stray; k += 1) {
    const theta = rand() * Math.PI * 2;
    const r = RADIUS + gaussian(rand) * 0.06;
    w.put(Math.cos(theta) * r, Math.sin(theta) * r, gaussian(rand) * 0.11, 0, false, HALO);
  }

  const n = w.remaining;
  const a0 = rand();
  const b0 = rand();
  for (let k = 0; k < n; k += 1) {
    const theta = frac(a0 + (k + 1) * R2A) * Math.PI * 2;
    const r = RADIUS + (frac(b0 + (k + 1) * R2B) * 2 - 1) * BAND;
    w.put(Math.cos(theta) * r, Math.sin(theta) * r, gaussian(rand) * 0.003, 0, false, LINE, (k + rand()) / n);
  }
  return w.finish();
}

/* Plain object: `makeRotationAxis` only reads x, y, z, and samplers stay free of three at run time. */
const AXIS = { x: 0, y: 0, z: 1 } as unknown as Vector3;

export const halo: ShapeDef = {
  key: 'halo',
  sample: sampleHalo,
  bead: BEAD,
  paper: 0.01,
  animate(groups, time) {
    // Once round every forty seconds: slow enough to be noticed only on a second look.
    groups[7].makeRotationAxis(AXIS, (time * Math.PI * 2) / 40);
  },
  aperture: 0.7,
};
