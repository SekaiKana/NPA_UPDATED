import { mulberry32, type Rand } from './prng';
import { curve, polyline, rectOutline, soft, type Mark } from './stipple';
import { DUST, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * The agreed structure, as a block diagram with its scope marked.
 *
 *   group 0  everything; the sheet lies still
 *   group 7  the point, in the module the others depend on
 *
 * One large rectangle is the scope of the first version. Inside it stand four
 * modules of two sizes: a large one in the middle, and three round it, each
 * joined to the middle one by a dependency line that ends in an arrowhead.
 * The point sits in the middle module: it is the one the rest need.
 *
 * Two further modules stand outside the rectangle, to the right. They are the
 * items out of scope, and they are drawn differently on purpose: not ruled
 * but dotted, one dot and then a space, and so is the line that joins each to
 * a module inside. That line runs straight through the boundary, so the eye
 * reads the boundary as cutting it: this is in, that is out.
 *
 * Everything inside is a hairline and differs only in how closely its grains
 * are set: the dependency lines lightest, the boundary a step heavier, the
 * modules heavier again, the middle one heaviest. Nothing outside the
 * boundary glows on ink.
 *
 * It is a flat sheet lying back, like a drawing on a table, and it does not
 * move.
 */
const SCOPE = { centre: [-0.25, 0, 0] as Vec3, width: 1.2, height: 0.92 };

interface Box {
  centre: Vec3;
  width: number;
  height: number;
}

const SMALL = { width: 0.24, height: 0.14 };
const LARGE = { width: 0.34, height: 0.22 };
const CORNER = 0.02;

/** The module the others depend on. */
const CORE: Box = { centre: [-0.27, -0.02, 0], ...LARGE };
const UPPER_LEFT: Box = { centre: [-0.62, 0.27, 0], ...SMALL };
const UPPER_RIGHT: Box = { centre: [0.09, 0.27, 0], ...SMALL };
const BELOW: Box = { centre: [-0.27, -0.32, 0], width: LARGE.width, height: 0.13 };
const INSIDE: readonly Box[] = [CORE, UPPER_LEFT, UPPER_RIGHT, BELOW];

/** Out of scope: two modules beyond the boundary, level with the modules they would have joined. */
const OUTSIDE: readonly Box[] = [
  { centre: [0.71, 0.27, 0], ...SMALL },
  { centre: [0.71, -0.32, 0], ...SMALL },
];

const POINT: Vec3 = CORE.centre;
const POINT_RADIUS = 0.035;

/** A dependency line stops this far short of a module. */
const CLEAR = 0.018;
const ARROW = 0.04;
const ARROW_ANGLE = (32 * Math.PI) / 180;
/** Dots along a dotted line are this far apart, and each is scattered this much: a dot, not a dash. */
const DOT_PITCH = 0.034;
const DOT_SIZE = 0.0045;

const left = (b: Box) => b.centre[0] - b.width / 2;
const right = (b: Box) => b.centre[0] + b.width / 2;
const top = (b: Box) => b.centre[1] + b.height / 2;
const bottom = (b: Box) => b.centre[1] - b.height / 2;

const pathLength = (points: readonly Vec3[]) => {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
};

/** One drawn thing: how long it is, how closely it is set, how much it glows on ink, and how to set `n` grains along it. */
interface Feature {
  length: number;
  /** Grains per unit of length, relative to the lightest ruled line. */
  weight: number;
  /** Halo grains per unit of length, relative to the other features; 0 for none. */
  glow: number;
  /** How far its halo lies from the line. */
  spread: number;
  draw(w: ShapeWriter, rand: Rand, n: number, mark: Mark): void;
}

const outline = (b: Box, weight: number, glow: number, spread: number): Feature => ({
  length: 2 * (b.width + b.height) - 8 * CORNER + 2 * Math.PI * CORNER,
  weight,
  glow,
  spread,
  draw: (w, rand, n, mark) =>
    rectOutline(w, rand, n, { centre: b.centre, width: b.width, height: b.height, radius: CORNER, ...mark }),
});

/** A ruled line through `points`, ending in an open arrowhead at the last. */
function dependency(points: readonly Vec3[]): Feature[] {
  const tip = points[points.length - 1];
  const before = points[points.length - 2];
  const span = Math.hypot(tip[0] - before[0], tip[1] - before[1]);
  const dx = (tip[0] - before[0]) / span;
  const dy = (tip[1] - before[1]) / span;
  const c = Math.cos(ARROW_ANGLE) * ARROW;
  const s = Math.sin(ARROW_ANGLE) * ARROW;
  const head: Vec3[] = [
    [tip[0] - dx * c - dy * s, tip[1] - dy * c + dx * s, 0],
    tip,
    [tip[0] - dx * c + dy * s, tip[1] - dy * c - dx * s, 0],
  ];
  return [
    {
      length: pathLength(points),
      weight: 1,
      glow: 0.45,
      spread: 0.016,
      draw: (w, rand, n, mark) => polyline(w, rand, n, points, mark),
    },
    {
      length: 2 * ARROW,
      weight: 2.2,
      glow: 0,
      spread: 0,
      draw: (w, rand, n, mark) => polyline(w, rand, n, head, mark),
    },
  ];
}

/** A dotted line through `points` (closed if asked): evenly spaced dots, each a small close cluster of grains. */
function dotted(points: readonly Vec3[], closed = false): Feature {
  const pts = closed ? [...points, points[0]] : points;
  const length = pathLength(pts);
  const dots = Math.max(2, Math.round(length / DOT_PITCH));
  const at = (t: number): Vec3 => {
    // An open line has a dot on each end; a closed one shares its first and last.
    const k = Math.min(Math.floor(t * (closed ? dots : dots + 1)), dots);
    let pick = (k / dots) * length;
    let i = 1;
    for (; i < pts.length - 1; i += 1) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (pick <= d) break;
      pick -= d;
    }
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const f = d > 0 ? Math.min(pick / d, 1) : 0;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0];
  };
  return {
    length,
    // Fewer grains to a unit of length than anything ruled: on ink the dots are dimmer, on the page sparser.
    weight: 0.6,
    glow: 0,
    spread: 0,
    draw: (w, rand, n, mark) => curve(w, rand, n, at, { ...mark, jitter: DOT_SIZE }),
  };
}

const corners = (b: Box): Vec3[] => [
  [left(b), bottom(b), 0],
  [right(b), bottom(b), 0],
  [right(b), top(b), 0],
  [left(b), top(b), 0],
];

function buildFeatures(): Feature[] {
  const features: Feature[] = [];

  // The scope of the first version: a plain, square-cornered boundary.
  features.push({
    length: 2 * (SCOPE.width + SCOPE.height),
    weight: 1.45,
    glow: 0.8,
    spread: 0.026,
    draw: (w, rand, n, mark) => rectOutline(w, rand, n, { ...SCOPE, ...mark }),
  });

  // The modules in scope. The middle one is set the most closely and glows the most.
  for (const box of INSIDE) {
    const core = box === CORE;
    features.push(outline(box, core ? 2.8 : 2.1, core ? 2.4 : 1, core ? 0.028 : 0.02));
  }

  // What depends on the middle module: the two above come down and in from the sides, the one below straight up.
  const mid = CORE.centre[1];
  features.push(
    ...dependency([
      [UPPER_LEFT.centre[0], bottom(UPPER_LEFT) - CLEAR, 0],
      [UPPER_LEFT.centre[0], mid, 0],
      [left(CORE) - CLEAR * 0.6, mid, 0],
    ]),
    ...dependency([
      [UPPER_RIGHT.centre[0], bottom(UPPER_RIGHT) - CLEAR, 0],
      [UPPER_RIGHT.centre[0], mid, 0],
      [right(CORE) + CLEAR * 0.6, mid, 0],
    ]),
    ...dependency([
      [BELOW.centre[0], top(BELOW) + CLEAR, 0],
      [BELOW.centre[0], bottom(CORE) - CLEAR * 0.6, 0],
    ])
  );

  // Out of scope: dotted modules beyond the boundary, each joined by a dotted line the boundary cuts.
  OUTSIDE.forEach((box, i) => {
    const inner = i === 0 ? UPPER_RIGHT : BELOW;
    features.push(dotted(corners(box), true));
    features.push(
      dotted([
        [right(inner) + CLEAR + 0.01, box.centre[1], 0],
        [left(box) - CLEAR - 0.01, box.centre[1], 0],
      ])
    );
  });

  return features;
}

const FEATURES = buildFeatures();

/** Shares of the budget: the drawing and its close halo; what is left is dust. */
const LINE_SHARE = 0.76;
const HALO_SHARE = 0.19;

/** The length of everything drawn, each line counted at its weight. */
const WEIGHTED = FEATURES.reduce((sum, f) => sum + f.length * f.weight, 0);
const GLOWING = FEATURES.reduce((sum, f) => sum + f.length * f.glow, 0);
/** Line grains along one unit of a dependency line at the full population, which paper shares are quoted for. */
const UNIT_GRAINS = (LINE_SHARE * (262144 - pointCount(262144))) / WEIGHTED;
/** Dots the page sets along one unit of a dependency line when the body's radius is 300 px: one about every 2.6 px, a module's outline twice as close. */
const UNIT_DOTS = 96;

/** A bell of the given spread with no tails: dust should thin out, not send a grain across the page. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

function sampleBlueprint(count: number): ShapeSample {
  const rand = mulberry32(203);
  const w = new ShapeWriter(count);
  w.bead(POINT, POINT_RADIUS);

  // The drawing: every line by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  for (const f of FEATURES) f.draw(w, rand, Math.floor(perUnit * f.length * f.weight), {});

  // The close halo, for the light: what is in scope only, the middle module the brightest.
  const perGlow = w.share(HALO_SHARE) / GLOWING;
  for (const f of FEATURES) {
    if (f.glow > 0) f.draw(w, rand, Math.floor(perGlow * f.length * f.glow), soft({}, f.spread));
  }

  // What is left hangs loose behind the sheet, inside the boundary, with no edge to it.
  while (w.remaining > 0) {
    w.put(SCOPE.centre[0] + loose(rand, 0.5), loose(rand, 0.38), -0.3 + loose(rand, 0.2), 0, false, DUST);
  }

  return w.finish();
}

export const blueprint: ShapeDef = {
  key: 'blueprint',
  sample: sampleBlueprint,
  bead: POINT,
  paper: UNIT_DOTS / UNIT_GRAINS,
  tilt(_time, out) {
    // A sheet lying back on a table and turned a little, and still: this one is read, not watched.
    out.set(-0.34, -0.16, 0);
  },
  // Flat and fine: almost no depth of field, or the far edge of the boundary goes soft.
  aperture: 0.5,
};
