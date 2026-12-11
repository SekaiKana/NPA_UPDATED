import { gaussian, mulberry32 } from './prng';
import { ball, curve, shell, soft } from './stipple';
import { DUST, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * Data engineering: many untidy sources in, one ordered delivery out.
 *
 *   group 0  the delivery: the right half of every line and its end dot
 *   group 1  the sources: the left half of every line, its end dot, loose grains
 *   group 7  the point, at the throat
 *
 * Fourteen lines run left to right along x. Each starts wherever its source
 * happens to be, scattered over a disc that faces down the bundle, is drawn in
 * through one narrow throat at the centre, and leaves for its own place in a
 * column: evenly spaced, in one plane. Nothing else is drawn. The left end is
 * the mess as it is found and the right end is the same data in order, and the
 * point sits at the throat because that is where the work is done.
 *
 * Every line passes through the centre itself, and level, so the two halves
 * of the bundle meet there whichever way either is turned about the long
 * axis. That is what lets the sources go slowly round while the delivery
 * holds still. Were the whole bundle to turn, the column would be edge on to
 * the lens a quarter of a turn later, and a column seen edge on is one line:
 * the order in it, which is the point of the drawing, could not be seen.
 */

const LINES = 14;
/**
 * The bundle runs this far either side of the throat: as far as the column's
 * two outermost end dots can go and stay inside the body's sphere.
 */
const REACH = 0.91;
/** Radius of the disc the sources are scattered on. */
const SCATTER = 0.6;
/** Half the height of the delivered column. */
const COLUMN = 0.5;
/** No two sources start closer together than this: untidy, but each its own line. */
const APART = 0.17;
/** Radius of the dot at each end of a line. */
const DOT = 0.0095;
/** No source lies further from the centre than this. */
const FIT = 1.04;

/*
 * How far a line stands off the axis, as a share of its offset at the end,
 * `s` of the way out from the throat. On both sides it is at nothing, and
 * level, at the throat.
 */

/** A delivered line is level again by this share of the way out, and runs the rest parallel to its neighbours. */
const LEVEL = 0.9;
/** It eases into that: no slope and no curvature left where it lands, so the eye finds no elbow. */
function delivered(s: number): number {
  const u = Math.min(1, s / LEVEL);
  return u * u * (6 - 8 * u + 3 * u * u);
}
/** A source is still on its way out when it stops, each by its own `bend`: nothing has put it in line yet. */
const arriving = (bend: number) => (s: number) => Math.pow(s, bend);

type Offset = readonly [number, number];

interface Path {
  length: number;
  /** Where a share `t` of the path's length falls, from the throat outward. */
  at(t: number): Vec3;
}

const STEPS = 160;

/** Half a flow line: from the throat out to `end`, an offset in y and z, `reach` along x (to the left if negative). */
function half(end: Offset, reach: number, pinch: (s: number) => number): Path {
  const place = (s: number): Vec3 => {
    const p = pinch(s);
    return [reach * s, end[0] * p, end[1] * p];
  };
  // Distance walked along the line at each step, so that grains can be set
  // evenly along the line itself and not evenly along x.
  const walked = new Float64Array(STEPS + 1);
  let last = place(0);
  for (let i = 1; i <= STEPS; i += 1) {
    const next = place(i / STEPS);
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
      return place((lo + (span > 0 ? (d - walked[lo]) / span : 0)) / STEPS);
    },
  };
}

function sampleStreams(count: number): ShapeSample {
  // The seed was picked by eye and by measure: of the first few hundred it
  // is one whose sources keep clear of one another on the page as they go round.
  const rand = mulberry32(171);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], 0.03);

  // The sources: thrown at the disc one at a time, and thrown again if one
  // lands on top of another.
  const sources: Offset[] = [];
  for (let tries = 0; sources.length < LINES && tries < 4000; tries += 1) {
    const r = SCATTER * Math.sqrt(rand());
    const theta = rand() * Math.PI * 2;
    const y = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    if (sources.every((s) => Math.hypot(s[0] - y, s[1] - z) >= APART)) sources.push([y, z]);
  }
  while (sources.length < LINES) sources.push([0, 0]);

  const halves: Array<{ path: Path; group: number }> = [];
  sources.forEach((source, k) => {
    // A source far off the axis starts a little nearer the throat, so that
    // every end stays inside the sphere the body is fitted to. The delivered
    // ends all stop on one line: that is what makes them a column.
    const reach = Math.min(REACH, Math.sqrt(FIT * FIT - source[0] * source[0] - source[1] * source[1]));
    halves.push({ path: half(source, -reach, arriving(1.4 + 0.8 * rand())), group: 1 });
    halves.push({ path: half([-COLUMN + (2 * COLUMN * k) / (LINES - 1), 0], REACH, delivered), group: 0 });
  });
  const total = halves.reduce((sum, h) => sum + h.path.length, 0);

  // Shared out by length, so every line is drawn at one weight. The close
  // halo keeps tighter to the delivered half than to the sources: in light,
  // the ordered end is the crisp one.
  const drawn = w.share(0.63);
  const glow = w.share(0.2);
  const dot = Math.floor(w.share(0.11) / halves.length);
  for (const { path, group } of halves) {
    const part = path.length / total;
    curve(w, rand, Math.floor(drawn * part), path.at, { group });
    curve(w, rand, Math.floor(glow * part), path.at, soft({ group }, group === 1 ? 0.024 : 0.012));
    // The dot at the end: a small ball, more of it skin than filling. The
    // page prints only a few dozen of its grains, and it is the ones on the
    // skin that land on the dot's outline and make it round.
    const fill = Math.floor(dot * 0.4);
    ball(w, rand, fill, path.at(1), DOT, { group });
    shell(w, rand, dot - fill, path.at(1), DOT, { group });
  }

  // What is left hangs round the sources and thins out toward the throat: the
  // untidy end is the one with loose grains about it.
  while (w.remaining > 0) {
    const x = -REACH * (0.25 + 0.85 * Math.sqrt(rand()));
    const out = Math.min(1, Math.abs(x) / REACH);
    const spread = 0.1 + 0.32 * out * out;
    const y = gaussian(rand) * spread;
    const z = gaussian(rand) * spread;
    if (Math.hypot(x, y, z) > 1.3) continue;
    w.put(x, y, z, 1, false, DUST);
  }
  return w.finish();
}

/**
 * The bundle is turned this far off the lens, delivery end nearer, so the
 * throat reads in depth. It is more than it looks: the drawing is shown in a
 * slot on the right of the page, where the lens sees it from the left, and
 * that takes about a quarter of a radian back.
 */
const YAW = -0.6;
/** Radians per second the sources go round the long axis. */
const TURN = 0.03;

export const streams: ShapeDef = {
  key: 'streams',
  sample: sampleStreams,
  bead: [0, 0, 0],
  paper: 0.039,
  animate(groups, time, energy = 0) {
    // The sources never stop arriving from somewhere else; the delivery does
    // not move. Stirred, the sources are a few degrees further round.
    groups[1].makeRotationX(time * TURN + 0.08 * energy);
  },
  tilt(_time, out) {
    out.set(0, YAW, 0);
  },
  aperture: 0.7,
};
