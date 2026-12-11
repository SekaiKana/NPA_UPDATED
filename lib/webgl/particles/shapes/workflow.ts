import { mulberry32, type Rand } from './prng';
import { curve, line, polyline, rectOutline, soft, type Mark } from './stipple';
import { DUST, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * The work as it runs today, as a process map.
 *
 *   group 0  the steps, their connectors and the detour
 *   group 1  the waiting item nearest the stalled step
 *   group 2  the one behind it
 *   group 3  the last in the queue
 *   group 7  the point, in the step where the work stalls
 *
 * Five steps, all one size, on a path that runs left to right and drops once:
 * three along the top, then two along the bottom. Between steps a short
 * connector with an arrowhead, as on any process map.
 *
 * One hand-over is not a connector. From the third step to the fourth the
 * work should drop straight down; instead it leaves the map, wanders out
 * across the empty half of the sheet, turns and comes back along the bottom.
 * That is the manual transfer, and it is drawn broken, in dashes, so it reads
 * as the one line here that nobody ruled.
 *
 * The step it comes back to is where the work stalls. The point sits in that
 * step, and three small items wait in a row on the line in front of it. They
 * close up toward the step and ease back, slowly, the way a queue shuffles.
 *
 * It is a flat sheet, lying back a little. Only the detour leaves the sheet:
 * it bows toward the viewer at its far end, so that turned it is seen to go
 * out of the way and not merely round.
 */
const BOX_W = 0.25;
const BOX_H = 0.16;
const CORNER = 0.035;
const UPPER = 0.36;
const LOWER = -0.38;
/** A connector stops this far short of a step. */
const CLEAR = 0.025;

const STEPS: readonly Vec3[] = [
  [-0.66, UPPER, 0],
  [-0.22, UPPER, 0],
  [0.22, UPPER, 0],
  [0.22, LOWER, 0],
  [0.66, LOWER, 0],
];
/** The step after the manual transfer: where the work stalls. */
const STALL = 3;
const POINT: Vec3 = STEPS[STALL];
const POINT_RADIUS = 0.035;

/** The waiting items: small squares on the line, nearest the stalled step first. */
const ITEM = 0.062;
const ITEMS: readonly Vec3[] = [
  [-0.06, LOWER, 0],
  [-0.158, LOWER, 0],
  [-0.256, LOWER, 0],
];

/** The detour, by hand: out of the third step's underside, across, round and back along the bottom to the queue. */
const DETOUR: ReadonlyArray<readonly [number, number]> = [
  [0.22, UPPER - BOX_H / 2 - CLEAR],
  [0.2, 0.13],
  [0.07, 0.04],
  [-0.15, 0.07],
  [-0.37, 0.0],
  [-0.57, 0.0],
  [-0.7, -0.11],
  [-0.71, -0.27],
  [-0.59, LOWER],
  [-0.4, LOWER],
  [ITEMS[2][0] - ITEM / 2 - 0.022, LOWER],
];
/** How far the far end of the detour stands off the sheet. */
const BOW = 0.1;
/** One dash and its gap, in body units; the dash is this share of the two. */
const DASH_PITCH = 0.062;
const DASH_SHARE = 0.56;

/** The detour as a smooth curve through its points (Catmull-Rom), tabulated by length. */
function buildDetour(): { at: (s: number) => Vec3; length: number } {
  const p = DETOUR;
  const last = p.length - 1;
  const pts: Array<[number, number]> = [];
  const SUB = 24;
  for (let i = 0; i < last; i += 1) {
    const a = p[Math.max(i - 1, 0)];
    const b = p[i];
    const c = p[i + 1];
    const d = p[Math.min(i + 2, last)];
    for (let k = 0; k < SUB; k += 1) {
      const t = k / SUB;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (j: 0 | 1) =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3);
      pts.push([f(0), f(1)]);
    }
  }
  pts.push([p[last][0], p[last][1]]);
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const length = cum[cum.length - 1];
  const at = (s: number): Vec3 => {
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const span = cum[hi] - cum[lo];
    const t = span > 0 ? Math.min(Math.max((s - cum[lo]) / span, 0), 1) : 0;
    const lift = Math.sin((Math.PI * s) / length);
    return [
      pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t,
      pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t,
      BOW * lift * lift,
    ];
  };
  return { at, length };
}

const DETOUR_PATH = buildDetour();
const DASHES = Math.round(DETOUR_PATH.length / DASH_PITCH);
/** Where a share `t` of the dashes' drawn length falls: the gaps are skipped. */
const alongDashes = (t: number): Vec3 => {
  const u = Math.min(t, 0.999999) * DASHES;
  const k = Math.floor(u);
  return DETOUR_PATH.at(((k + (u - k) * DASH_SHARE) / DASHES) * DETOUR_PATH.length);
};

/** One drawn thing: how long it is, how closely it is set, how much it glows on ink, and how to set `n` grains along it. */
interface Feature {
  length: number;
  /** Grains per unit of length, relative to the lightest line. */
  weight: number;
  /** Halo grains per unit of length, relative to the other features; 0 for none. */
  glow: number;
  /** How far its halo lies from the line. */
  spread: number;
  group: number;
  draw(w: ShapeWriter, rand: Rand, n: number, mark: Mark): void;
}

const BOX_LENGTH = 2 * (BOX_W + BOX_H) - 8 * CORNER + 2 * Math.PI * CORNER;
const ARROW = 0.042;
const ARROW_ANGLE = (32 * Math.PI) / 180;

/** An open arrowhead: two short arms back from the tip, for a line running along +x. */
function arrowhead(tip: Vec3): Feature {
  const dx = Math.cos(ARROW_ANGLE) * ARROW;
  const dy = Math.sin(ARROW_ANGLE) * ARROW;
  const points: Vec3[] = [
    [tip[0] - dx, tip[1] + dy, tip[2]],
    tip,
    [tip[0] - dx, tip[1] - dy, tip[2]],
  ];
  return {
    length: 2 * ARROW,
    weight: 2.4,
    glow: 0,
    spread: 0,
    group: 0,
    draw: (w, rand, n, mark) => polyline(w, rand, n, points, mark),
  };
}

function buildFeatures(): Feature[] {
  const features: Feature[] = [];

  // The steps. The stalled one is set a little more closely and glows more: it is where the eye should land.
  STEPS.forEach((centre, i) => {
    const stalled = i === STALL;
    features.push({
      length: BOX_LENGTH,
      weight: stalled ? 2.7 : 2,
      glow: stalled ? 2.6 : 1,
      spread: stalled ? 0.028 : 0.02,
      group: 0,
      draw: (w, rand, n, mark) =>
        rectOutline(w, rand, n, { centre, width: BOX_W, height: BOX_H, radius: CORNER, ...mark }),
    });
  });

  // The ruled connectors: first to second, second to third, fourth to fifth.
  for (const [from, to] of [[0, 1], [1, 2], [3, 4]] as const) {
    const a: Vec3 = [STEPS[from][0] + BOX_W / 2 + CLEAR, STEPS[from][1], 0];
    const b: Vec3 = [STEPS[to][0] - BOX_W / 2 - CLEAR * 0.6, STEPS[to][1], 0];
    features.push({
      length: b[0] - a[0],
      weight: 1.7,
      glow: 0.5,
      spread: 0.018,
      group: 0,
      draw: (w, rand, n, mark) => line(w, rand, n, a, b, mark),
    });
    features.push(arrowhead(b));
  }

  // The manual transfer, in dashes.
  features.push({
    length: DETOUR_PATH.length * DASH_SHARE,
    weight: 2,
    glow: 0.55,
    spread: 0.016,
    group: 0,
    draw: (w, rand, n, mark) => curve(w, rand, n, alongDashes, mark),
  });

  // The queue: three items waiting on the line, then the last short run into the stalled step.
  ITEMS.forEach((centre, i) => {
    features.push({
      length: 4 * ITEM,
      weight: 3,
      // Hardly any halo: three small squares this close together glow into one bar.
      glow: 0.5,
      spread: 0.007,
      group: i + 1,
      draw: (w, rand, n, mark) =>
        rectOutline(w, rand, n, { centre, width: ITEM, height: ITEM, radius: 0.012, ...mark }),
    });
  });
  const tip: Vec3 = [STEPS[STALL][0] - BOX_W / 2 - CLEAR * 0.6, LOWER, 0];
  const tail: Vec3 = [ITEMS[0][0] + ITEM / 2 + 0.016, LOWER, 0];
  features.push({
    length: tip[0] - tail[0],
    weight: 1.7,
    glow: 0,
    spread: 0,
    group: 0,
    draw: (w, rand, n, mark) => line(w, rand, n, tail, tip, mark),
  });
  features.push(arrowhead(tip));

  return features;
}

const FEATURES = buildFeatures();

/** Shares of the budget: the drawing and its close halo; what is left is dust. */
const LINE_SHARE = 0.76;
const HALO_SHARE = 0.19;

/** The length of everything drawn, each line counted at its weight. */
const WEIGHTED = FEATURES.reduce((sum, f) => sum + f.length * f.weight, 0);
const GLOWING = FEATURES.reduce((sum, f) => sum + f.length * f.glow, 0);
/** Line grains along one unit of the lightest line at the full population, which paper shares are quoted for. */
const UNIT_GRAINS = (LINE_SHARE * (262144 - pointCount(262144))) / WEIGHTED;
/** Dots the page sets along one unit of the lightest line when the body's radius is 300 px. A step's outline gets twice that: one about every 1.9 px. */
const UNIT_DOTS = 80;

/** A bell of the given spread with no tails: dust should thin out, not send a grain across the page. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

function sampleWorkflow(count: number): ShapeSample {
  const rand = mulberry32(202);
  const w = new ShapeWriter(count);
  w.bead(POINT, POINT_RADIUS);

  // The drawing: every line by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  for (const f of FEATURES) f.draw(w, rand, Math.floor(perUnit * f.length * f.weight), { group: f.group });

  // The close halo, for the light: the same lines again, the stalled step and its queue the brightest.
  const perGlow = w.share(HALO_SHARE) / GLOWING;
  for (const f of FEATURES) {
    if (f.glow > 0) f.draw(w, rand, Math.floor(perGlow * f.length * f.glow), soft({ group: f.group }, f.spread));
  }

  // What is left hangs loose behind the sheet, wide and thin, with no edge to it.
  while (w.remaining > 0) {
    w.put(loose(rand, 0.6), loose(rand, 0.42), -0.3 + loose(rand, 0.22), 0, false, DUST);
  }

  return w.finish();
}

/** How far each waiting item closes up toward the stalled step, nearest first. */
const SHUFFLE = [0.006, 0.015, 0.024] as const;

export const workflow: ShapeDef = {
  key: 'workflow',
  sample: sampleWorkflow,
  bead: POINT,
  paper: UNIT_DOTS / UNIT_GRAINS,
  animate(groups, time, energy = 0) {
    // The queue closes up toward the step and eases back, the last item the furthest, each a beat behind the one in front.
    const reach = 1 + 0.6 * energy;
    for (let i = 0; i < SHUFFLE.length; i += 1) {
      const go = 0.5 - 0.5 * Math.cos(time * 0.5 - i * 0.7);
      groups[i + 1].makeTranslation(SHUFFLE[i] * reach * go, 0, 0);
    }
  },
  tilt(time, out, energy = 0) {
    // A sheet lying back a little and turned a little. It is read, not watched: it barely sways.
    out.set(-0.18, -0.14 + Math.sin(time * 0.12) * (0.02 + 0.03 * energy), 0);
  },
  // Flat and fine: almost no depth of field, or the dashes and the small items go soft.
  aperture: 0.5,
};
