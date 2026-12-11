import { gaussian, mulberry32, type Rand } from './prng';
import { line, soft } from './stipple';
import { DUST, HALO, LINE, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * A prototype: a first working version inside the outline of the larger thing.
 *
 *   group 0  the outline, a wireframe cube
 *   group 1  the prototype, a smaller cube built into one corner
 *   group 2  a haze of dust, which hangs back as the cubes turn
 *   group 7  the point, on the prototype's inner corner
 *
 * The two cubes are drawn with different pens on purpose. The outline is only
 * a promise, the size of the thing that was asked for, so it gets twelve
 * hairlines and no surfaces. The prototype is the part that already exists, so
 * its edges are heavier and its six faces are stippled in, sparsely: enough
 * tone to read as solid beside a frame that reads as air. Most of that
 * stippling is close halo, which glows where the drawing is made of light and
 * which the page does not print; a thin, even tint of it is line, so that the
 * page keeps a whisper of the faces too.
 *
 * The point sits on the prototype's inner corner, the one that points into the
 * room still to be filled. The prototype reaches from its corner of the
 * outline to the middle, so the point is also the centre of the whole drawing:
 * where the lens is focused, and on the axis the body turns about. Everything
 * else goes round it. The point stays where it is.
 */

/** Half the side of the outline. Its corners come well inside the unit sphere. */
const HALF = 0.525;
/** The prototype runs from the centre this far toward its corner, which leaves a gap inside the outline's faces. */
const BUILT = 0.48;
/**
 * The corner the prototype is built into. One on the floor, because that is
 * where building starts; which of the four decides the view, which is set
 * below so that this corner is the one nearest the lens.
 */
const CORNER: Vec3 = [1, -1, 1];

/** Half the width of the prototype's edges: a bar where the outline has a hairline. */
const BAR = 0.007;
/** How many times the grains of a hairline a bar gets for the same length, so it prints as heavy as it is wide. */
const HEAVY = 2.6;

/** The golden ratio's fractional part, and Roberts' pair for two dimensions: see `stipple.ts`. */
const PHI = 0.6180339887498949;
const R2A = 0.7548776662466927;
const R2B = 0.5698402909980532;
const frac = (x: number) => x - Math.floor(x);

type Edge = readonly [Vec3, Vec3];

/** The twelve edges of an axis-aligned box. */
function boxEdges(lo: Vec3, hi: Vec3): Edge[] {
  const edges: Edge[] = [];
  for (let axis = 0; axis < 3; axis += 1) {
    const b = (axis + 1) % 3;
    const c = (axis + 2) % 3;
    for (const sideB of [lo, hi]) {
      for (const sideC of [lo, hi]) {
        const from: [number, number, number] = [0, 0, 0];
        const to: [number, number, number] = [0, 0, 0];
        from[axis] = lo[axis];
        to[axis] = hi[axis];
        from[b] = sideB[b];
        to[b] = sideB[b];
        from[c] = sideC[c];
        to[c] = sideC[c];
        edges.push([from, to]);
      }
    }
  }
  return edges;
}

/**
 * The heavier pen. Its stroke is square in section instead of a soft scatter,
 * so it is wider than the hairline without being any less sharp at its edge.
 * Along the edge the grains are set evenly and ranked, like any line; across
 * the section they fall where they like, because a section filled in a
 * pattern shows that pattern as stripes when the bar is seen end on.
 */
function bar(w: ShapeWriter, rand: Rand, n: number, [a, b]: Edge, half: number, group: number): void {
  const phase = rand();
  for (let k = 0; k < n; k += 1) {
    const t = frac(phase + (k + 1) * PHI);
    // An edge of a box runs along one axis; the section is spread on the other two.
    w.put(
      a[0] === b[0] ? a[0] + (rand() * 2 - 1) * half : a[0] + (b[0] - a[0]) * t,
      a[1] === b[1] ? a[1] + (rand() * 2 - 1) * half : a[1] + (b[1] - a[1]) * t,
      a[2] === b[2] ? a[2] + (rand() * 2 - 1) * half : a[2] + (b[2] - a[2]) * t,
      group,
      false,
      LINE,
      (k + rand()) / n
    );
  }
}

/**
 * The six faces of a box, stippled, the same weight on each: `tint` grains of
 * line, spread evenly so that the few the page prints are a tone and not a
 * scatter of specks, and `body` grains of close halo.
 */
function faces(w: ShapeWriter, rand: Rand, tint: number, body: number, lo: Vec3, hi: Vec3, group: number): void {
  const eachTint = Math.floor(tint / 6);
  const eachBody = Math.floor(body / 6);
  for (let axis = 0; axis < 3; axis += 1) {
    const b = (axis + 1) % 3;
    const c = (axis + 2) % 3;
    for (const side of [lo, hi]) {
      const p: [number, number, number] = [0, 0, 0];
      p[axis] = side[axis];
      const b0 = rand();
      const c0 = rand();
      for (let i = 0; i < eachTint; i += 1) {
        p[b] = lo[b] + (hi[b] - lo[b]) * frac(b0 + (i + 1) * R2A);
        p[c] = lo[c] + (hi[c] - lo[c]) * frac(c0 + (i + 1) * R2B);
        w.put(p[0], p[1], p[2], group, false, LINE, (i + rand()) / eachTint);
      }
      for (let i = 0; i < eachBody; i += 1) {
        p[b] = lo[b] + (hi[b] - lo[b]) * rand();
        p[c] = lo[c] + (hi[c] - lo[c]) * rand();
        w.put(p[0], p[1], p[2], group, false, HALO);
      }
    }
  }
}

/** The prototype's two opposite corners: the centre of the drawing, and the one tucked into the outline's corner. */
const LO: Vec3 = [Math.min(0, CORNER[0] * BUILT), Math.min(0, CORNER[1] * BUILT), Math.min(0, CORNER[2] * BUILT)];
const HI: Vec3 = [Math.max(0, CORNER[0] * BUILT), Math.max(0, CORNER[1] * BUILT), Math.max(0, CORNER[2] * BUILT)];

function sampleCube(count: number): ShapeSample {
  const rand = mulberry32(53);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], 0.03);

  const outline = boxEdges([-HALF, -HALF, -HALF], [HALF, HALF, HALF]);
  const built = boxEdges(LO, HI);

  // The line is shared out by length, a bar counting for as many hairlines as
  // it is heavy. Every edge of a cube is the same length, so within either
  // cube an even split is an even weight.
  const drawn = w.share(0.68);
  const outlineLength = outline.length * 2 * HALF;
  const builtLength = built.length * BUILT * HEAVY;
  const fine = Math.floor((drawn * outlineLength) / (outlineLength + builtLength) / outline.length);
  const heavy = Math.floor((drawn * builtLength) / (outlineLength + builtLength) / built.length);

  const glow = Math.floor(w.share(0.06) / outline.length);
  for (const [a, b] of outline) {
    line(w, rand, fine, a, b, { group: 0 });
    line(w, rand, glow, a, b, soft({ group: 0 }));
  }

  const warm = Math.floor(w.share(0.03) / built.length);
  for (const edge of built) {
    bar(w, rand, heavy, edge, BAR, 1);
    line(w, rand, warm, edge[0], edge[1], soft({ group: 1 }, 0.02));
  }
  faces(w, rand, w.share(0.06), w.share(0.1), LO, HI, 1);

  // What is left hangs in the air round both cubes. It thins with distance
  // instead of filling a ball, because a cloud with an edge would read as a
  // third shape.
  while (w.remaining > 0) {
    const x = gaussian(rand) * 0.55;
    const y = gaussian(rand) * 0.55;
    const z = gaussian(rand) * 0.55;
    if (Math.hypot(x, y, z) > 1.35) continue;
    w.put(x, y, z, 2, false, DUST);
  }
  return w.finish();
}

/** The isometric elevation: the angle at which a cube's three axes foreshorten alike. */
const ISOMETRIC = Math.atan(Math.SQRT1_2);
/**
 * The turn is a slow swing either side of the true isometric view, the one
 * with the prototype's corner of the outline nearest. It never goes on round
 * to where a face is square to the lens: seen that way the near and far faces
 * of a wireframe lie on top of each other and neither cube reads as a solid.
 *
 * Dead on the isometric view the outline's nearest and farthest corners both
 * land on the point, which is a fine thing to pass through and a poor place to
 * begin, so the swing starts from one of its ends, at rest. Its middle is set
 * a fifth of a radian past the true view because the drawing is shown in a
 * slot on the right of the page, where the lens sees the body from its left
 * and about a quarter of a radian of the turn is already made. Most of that
 * is allowed for here, not all, so that a view from straight ahead stays
 * clear of a square-on face as well.
 */
const MIDDLE = -Math.PI / 4 - 0.2;
const SWING = 0.36;
/** Radians per second of the swing's own clock: there and back in a minute and a half. */
const RATE = (Math.PI * 2) / 90;

const yaw = (time: number) => MIDDLE + SWING * Math.cos(time * RATE);

export const cube: ShapeDef = {
  key: 'cube',
  sample: sampleCube,
  bead: [0, 0, 0],
  paper: 0.036,
  animate(groups, time) {
    // Half the body's turn, the other way: the dust is left behind like still air.
    groups[2].makeRotationY(-0.5 * (yaw(time) - yaw(0)));
  },
  tilt(time, out, energy = 0) {
    // Looked down on at the isometric angle and turned about its own upright,
    // slowly enough to read beside, and enough for the eye to tell the near
    // edges of a wireframe from the far ones. Stirred, it is a few degrees
    // further round.
    out.set(ISOMETRIC, yaw(time) - 0.1 * energy, 0);
  },
  // The lines are fine and the cube fills the body's whole depth, so the lens
  // is stopped well down: wide open, the corner nearest it dissolves.
  aperture: 0.5,
};
