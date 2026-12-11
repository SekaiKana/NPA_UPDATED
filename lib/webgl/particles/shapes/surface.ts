import { gaussian, mulberry32 } from './prng';
import { ball, curve, polyline, soft } from './stipple';
import { DUST, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * Analysis and reporting: a surface plot.
 *
 *   group 0  the surface, its base frame, the drop line and the loose grains
 *   group 7  the point, above the higher of the two hills
 *
 * A measured quantity over a square of ground: two hills of different heights
 * and a shallow ripple across everything, so that no stretch of it is flat and
 * every line has something to follow. It is drawn the way a plotter draws one,
 * as two families of lines that cross, each keeping one coordinate fixed and
 * riding the surface in the other. There are no axes, ticks or figures: the
 * square frame underneath is the only datum, and the dotted line dropped from
 * the point to that frame is the only reading taken. The point is the finding.
 */

/** Half the side of the square of ground. */
const HALF = 0.72;
/**
 * The level the hills stand on. Above the body's centre, because the plot is
 * looked down on: its near edge drops toward the viewer, and set any lower the
 * whole picture hangs low in its slot.
 */
const GROUND = -0.1;
/** The frame lies a little under the lowest part of the surface. */
const BASE = GROUND - 0.04;
/**
 * Lines in each family. More, and at the size the drawing is shown the far
 * side of a hill closes up into a mesh.
 */
const LINES = 13;
/**
 * How far the close halo strays from a line. Tighter than the house halo: the
 * lines of a plot lie close enough together for a wide one to fill the gaps
 * between them with fog.
 */
const GLOW = 0.016;

/** Height above the ground at (u, v): u runs along x, v along z, and height is y. */
function height(u: number, v: number): number {
  return (
    0.42 * Math.exp(-((u - 0.22) ** 2 + (v + 0.15) ** 2) / 0.09) +
    0.26 * Math.exp(-((u + 0.35) ** 2 + (v - 0.3) ** 2) / 0.06) +
    0.03 * Math.sin(7 * u) * Math.cos(6 * v) +
    GROUND
  );
}

/** The top of the higher hill: a short climb from the middle of its bell, which the ripple shifts a little. */
function summit(): readonly [number, number] {
  let u = 0.22;
  let v = -0.15;
  for (let step = 0.02; step > 1e-5; step /= 2) {
    for (let moved = true; moved; ) {
      moved = false;
      for (const [du, dv] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        if (height(u + du, v + dv) > height(u, v)) {
          u += du;
          v += dv;
          moved = true;
        }
      }
    }
  }
  return [u, v];
}

const [PEAK_U, PEAK_V] = summit();
const POINT_RADIUS = 0.03;
/** The point floats this far above the summit, so its faint ring just clears the surface. */
const LIFT = 0.062;
const POINT: Vec3 = [PEAK_U, height(PEAK_U, PEAK_V) + LIFT, PEAK_V];

interface Path {
  length: number;
  /** Where a share `t` of the path's length falls. */
  at(t: number): Vec3;
}

const STEPS = 200;

/** One line of the plot: `fixed` held, the other coordinate run from edge to edge, riding the surface. */
function isoline(fixed: number, alongV: boolean): Path {
  const place = (s: number): Vec3 => (alongV ? [fixed, height(fixed, s), s] : [s, height(s, fixed), fixed]);
  // Distance walked along the line at each step, so grains are set evenly
  // along the line itself: a slope is longer than the ground under it.
  const walked = new Float64Array(STEPS + 1);
  let last = place(-HALF);
  for (let i = 1; i <= STEPS; i += 1) {
    const next = place(-HALF + (2 * HALF * i) / STEPS);
    walked[i] = walked[i - 1] + Math.hypot(next[0] - last[0], next[1] - last[1], next[2] - last[2]);
    last = next;
  }
  const length = walked[STEPS];
  return {
    length,
    at(t) {
      const d = Math.min(Math.max(t, 0), 1) * length;
      let lo = 0;
      let hi = STEPS;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (walked[mid] <= d) lo = mid;
        else hi = mid;
      }
      const span = walked[hi] - walked[lo];
      const f = span > 0 ? (d - walked[lo]) / span : 0;
      return place(-HALF + (2 * HALF * (lo + f)) / STEPS);
    },
  };
}

function sampleSurface(count: number): ShapeSample {
  const rand = mulberry32(103);
  const w = new ShapeWriter(count);
  w.bead(POINT, POINT_RADIUS);

  const paths: Path[] = [];
  for (let i = 0; i < LINES; i += 1) {
    const fixed = -HALF + (2 * HALF * i) / (LINES - 1);
    paths.push(isoline(fixed, true), isoline(fixed, false));
  }
  const frame: Vec3[] = [
    [-HALF, BASE, -HALF],
    [HALF, BASE, -HALF],
    [HALF, BASE, HALF],
    [-HALF, BASE, HALF],
  ];
  const frameLength = 8 * HALF;
  const total = paths.reduce((sum, path) => sum + path.length, 0) + frameLength;

  // Shared out by length, so the frame and every line of the plot have one weight.
  const drawn = w.share(0.72);
  const glow = w.share(0.2);
  for (const path of paths) {
    const part = path.length / total;
    curve(w, rand, Math.floor(drawn * part), path.at);
    curve(w, rand, Math.floor(glow * part), path.at, soft({}, GLOW));
  }
  polyline(w, rand, Math.floor((drawn * frameLength) / total), frame, { closed: true });
  polyline(w, rand, Math.floor((glow * frameLength) / total), frame, { ...soft({}, GLOW), closed: true });

  // The drop line: separate dots from the frame up to just under the point.
  const top = POINT[1] - POINT_RADIUS * 1.8 - 0.012;
  const dots = Math.max(2, Math.round((top - BASE) / 0.042));
  const each = Math.floor(w.share(0.008) / dots);
  for (let k = 0; k < dots; k += 1) {
    ball(w, rand, each, [POINT[0], BASE + ((top - BASE) * k) / (dots - 1), POINT[2]], 0.005);
  }

  // What is left lies just over the surface like a thin mist, a little past
  // the edges of the ground, so that in light the plot has air above it.
  while (w.remaining > 0) {
    const u = (rand() * 2 - 1) * HALF * 1.1;
    const v = (rand() * 2 - 1) * HALF * 1.1;
    w.put(u, height(u, v) + Math.abs(gaussian(rand)) * 0.09, v, 0, false, DUST);
  }
  return w.finish();
}

/** Looked down on from this far above the horizon, in radians. */
const ELEVATION = (24 * Math.PI) / 180;
/** Where the turn starts, and its rate in radians per second. */
const START = -0.6;
const TURN = 0.05;

export const surface: ShapeDef = {
  key: 'surface',
  sample: sampleSurface,
  bead: POINT,
  paper: 0.05,
  tilt(time, out, energy = 0) {
    // Round and round, slowly: a surface is understood by seeing it from every
    // side. Stirred, it tips a few degrees further toward the viewer.
    out.set(ELEVATION + 0.06 * energy, START + time * TURN, 0);
  },
  aperture: 0.7,
};
