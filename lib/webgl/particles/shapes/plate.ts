import { gaussian, mulberry32, type Rand } from './prng';
import { SOFT, dust, line, soft } from './stipple';
import { HALO, LINE, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * A drawing sheet that is only partly drawn: work in preparation.
 *
 *   group 0  the sheet: its border, two rules of a title block, a little dust
 *   group 7  the point, on the corner the sheet is drawn from
 *
 * The whole drawing is the difference between two states, drawn and not yet.
 * What is drawn is drawn hard: the border's lower-left corner as a flat
 * stroke, along the bottom to x = +0.35 and up the left side to y = +0.2, and
 * two rules of a title block in a finer pen. What is not drawn is the same
 * border in the same place, and it is not a haze. It is dots set on the line
 * itself: close together beside the two drawn ends, further and further apart
 * along it, and none at all by the far corner. The eye closes the rectangle by
 * itself and reads a sheet half made.
 *
 * The point is on the drawn corner because that is where a sheet is started.
 *
 * `plateWhole` is the same sheet with its border closed. The two are one
 * population laid out once: the same grains, the same seed, the same order.
 * Every grain of the border has a place somewhere on the whole outline, and in
 * `plateWhole` every grain is at its place. In `plate` the grains whose places
 * are on the unassembled part, other than the dots themselves, wait on those
 * dots: exactly on them, each dot holding an equal share, in order along the
 * line. A grain always waits on a dot that ranks before it, so wherever the
 * page prints the grain it has already printed the dot under it, and a pile
 * never shows as more than its one dot. In light a pile is one bright grain.
 * Swapping one sheet for the other therefore moves nothing but those piles,
 * which run out along the line or draw back into dots. The page that shows
 * the sheet makes the swap as the visitor approaches.
 */
const HALF_W = 0.75;
const HALF_H = 0.5;
/**
 * How far behind the body's centre the sheet lies. The lens focuses on the
 * centre and the tilt swings the drawn corner forward of it. Set back by this
 * much, the drawn corner is the part in focus and the far corner is the part
 * that goes soft, which is the right way round.
 */
const DEPTH = -0.14;

const CORNER: Vec3 = [-HALF_W, -HALF_H, DEPTH];

/** Half the width of the border's stroke. */
const STROKE = 0.009;
/** Past its end a stroke frays over this length, from its full width down to the line of dots. */
const FRAY = 0.06;
/** The line of dots begins at this share of the stroke's width, and so of its weight. */
const DOTTED = 0.4;
/** How the dots thin toward the far corner: a higher power runs out sooner. */
const THINNING = 1.5;
/**
 * Only the first so many places in an arm's sequence may be dots of the
 * unassembled border. The page prints no further into the sequence than this
 * up to a body radius of about 300 px, so on the page it changes nothing. In
 * light, where every grain shows, it is what keeps the unassembled border a
 * row of separate dots and not a second line.
 */
const DOTS = 1200;
/** How much of the border's close halo the unassembled part has beside the drawn ends. It thins as the dots do. */
const GHOST = 0.3;

/**
 * Shares of the budget. Nearly all of it is line. These are a few short
 * strokes, and at the usual fifth of the grains their halo is a fog that
 * buries them.
 */
const LINE_SHARE = 0.92;
const HALO_SHARE = 0.07;
/** A rule's grains to the length, and its halo's, against the border's: the finer pen. */
const RULE_WEIGHT = 0.58;
const RULE_GLOW = 0.5;

/**
 * Where a grain falls along its arm and across the stroke: the fractional
 * parts of the golden ratio and of the silver ratio, two sequences whose
 * leading runs are each evenly spread. The golden one goes along the arm. It
 * is the most even there is, and past the drawn ends the border is a single
 * file of dots, where the spacing along the line is all that shows. Together
 * the two fill the stroke's width without stripes at the sizes the sheet is
 * shown.
 */
const ALONG = 0.6180339887498949;
const ACROSS = 0.41421356237309515;
const frac = (x: number) => x - Math.floor(x);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The border as two arms that leave the drawn corner and meet at the far one.
 * Each has two legs: `first` and `second` are their directions in the plane of
 * the sheet, `lengths` how long they are, and `drawn` how far along the arm
 * the stroke is assembled.
 */
interface Arm {
  first: readonly [number, number];
  second: readonly [number, number];
  lengths: readonly [number, number];
  drawn: number;
}

const ARMS: readonly Arm[] = [
  // Along the bottom, then up the right-hand side.
  { first: [1, 0], second: [0, 1], lengths: [2 * HALF_W, 2 * HALF_H], drawn: HALF_W + 0.35 },
  // Up the left-hand side, then along the top.
  { first: [0, 1], second: [1, 0], lengths: [2 * HALF_H, 2 * HALF_W], drawn: HALF_H + 0.2 },
];

/** Two rules of a title block, inside the drawn corner and clear of the point. */
const RULES: ReadonlyArray<readonly [Vec3, Vec3]> = [
  [[-0.68, -0.38, DEPTH], [-0.25, -0.38, DEPTH]],
  [[-0.68, -0.3, DEPTH], [-0.25, -0.3, DEPTH]],
];

const lengthOf = (arm: Arm) => arm.lengths[0] + arm.lengths[1];

/**
 * A place on an arm: a share `a` of the way along it, and `out` outward of the
 * outline. Returns x, y and the distance along the outline from the drawn
 * corner. The path is mitred, so the two arms tile both corners they share.
 */
function onArm(arm: Arm, a: number, out: number): [number, number, number] {
  const [fx, fy] = arm.first;
  const [sx, sy] = arm.second;
  const [l1, l2] = arm.lengths;
  // Outward of the first leg is back along the second, and outward of the second is on along the first.
  const x0 = CORNER[0] - out * (fx + sx);
  const y0 = CORNER[1] - out * (fy + sy);
  const turn = l1 + 2 * out;
  const t = a * (l1 + l2 + 4 * out);
  if (t <= turn) return [x0 + fx * t, y0 + fy * t, Math.min(l1, Math.max(0, t - out))];
  const t2 = t - turn;
  return [x0 + fx * turn + sx * t2, y0 + fy * turn + sy * t2, l1 + Math.min(l2, Math.max(0, t2 - out))];
}

/**
 * How wide the border is past a drawn end, as a share of the stroke's width:
 * `u` runs from 0 at the end to 1 at the far corner, and `run` is that
 * distance in body units.
 */
function widthAt(u: number, run: number): number {
  return DOTTED * Math.pow(1 - u, THINNING) + (1 - DOTTED) * (1 - smooth(0, FRAY, u * run));
}

/** How finely the unassembled border is measured out. */
const STEPS = 512;

/**
 * Where along the unassembled border a grain waits, for each stretch its own
 * place may be in. The dots share the waiting grains equally and in order: a
 * grain with a given share of the waiting behind it goes where the same share
 * of the dots is behind it.
 */
function gathering(run: number): Float32Array {
  const dots = new Float64Array(STEPS + 1);
  const waiting = new Float64Array(STEPS + 1);
  for (let k = 0; k < STEPS; k += 1) {
    const share = Math.min(1, widthAt((k + 0.5) / STEPS, run));
    dots[k + 1] = dots[k] + share;
    waiting[k + 1] = waiting[k] + (1 - share);
  }
  const table = new Float32Array(STEPS);
  let j = 0;
  for (let k = 0; k < STEPS; k += 1) {
    const want = waiting[STEPS] > 0 ? (waiting[k] / waiting[STEPS]) * dots[STEPS] : 0;
    while (j < STEPS - 1 && dots[j + 1] < want) j += 1;
    table[k] = (j + 0.5) / STEPS;
  }
  return table;
}

/** One arm of the border, as a flat hard-edged stroke. `whole` puts every grain at its place. */
function border(w: ShapeWriter, rand: Rand, n: number, arm: Arm, whole: boolean): void {
  const total = lengthOf(arm);
  const run = total - arm.drawn;
  const waitAt = gathering(run);
  // The latest dot in each stretch of the unassembled border: what a waiting grain hides behind.
  const dot = new Float32Array(STEPS * 3);
  const dotted = new Uint8Array(STEPS);
  // Until there is a dot to hide behind, a grain waits in the end of the drawn stroke.
  const [endX, endY] = onArm(arm, arm.drawn / total, 0);
  const a0 = rand();
  const c0 = rand();
  for (let i = 0; i < n; i += 1) {
    const across = frac(c0 + (i + 1) * ACROSS) * 2 - 1;
    const [x, y, s] = onArm(arm, frac(a0 + (i + 1) * ALONG), across * STROKE);
    const z = DEPTH + gaussian(rand) * 0.003;
    const rank = (i + rand()) / n;
    if (s <= arm.drawn) {
      w.put(x, y, z, 0, false, LINE, rank);
      continue;
    }
    const u = Math.min(0.999999, (s - arm.drawn) / run);
    const isDot = i < DOTS && Math.abs(across) < widthAt(u, run);
    if (isDot) {
      const cell = Math.floor(u * STEPS);
      dot[cell * 3] = x;
      dot[cell * 3 + 1] = y;
      dot[cell * 3 + 2] = z;
      dotted[cell] = 1;
    }
    if (whole || isDot) {
      w.put(x, y, z, 0, false, LINE, rank);
      continue;
    }
    /* Waiting: exactly on the nearest dot to where this grain is due. Ranks
       rise along the sequence, so every dot set down so far ranks before it. */
    const due = Math.floor(waitAt[Math.floor(u * STEPS)] * STEPS);
    let found = -1;
    for (let d = 0; d < STEPS && found < 0; d += 1) {
      if (due - d >= 0 && dotted[due - d]) found = due - d;
      else if (due + d < STEPS && dotted[due + d]) found = due + d;
    }
    if (found < 0) w.put(endX, endY, DEPTH, 0, false, LINE, rank);
    else w.put(dot[found * 3], dot[found * 3 + 1], dot[found * 3 + 2], 0, false, LINE, rank);
  }
}

/** The share of an arm's length that carries the border's halo at full strength. */
const glowLength = (arm: Arm) => arm.drawn + (GHOST * (lengthOf(arm) - arm.drawn)) / (THINNING + 1);

/**
 * The border's close halo: all of it round the drawn stroke, a ghost of it
 * along the rest, gone by the far corner. The same in both sheets, so closing
 * the border moves none of it.
 */
function glow(w: ShapeWriter, rand: Rand, n: number, arm: Arm): void {
  const total = lengthOf(arm);
  const run = total - arm.drawn;
  let placed = 0;
  while (placed < n) {
    const s = rand() * total;
    if (s > arm.drawn && rand() > GHOST * Math.pow(1 - (s - arm.drawn) / run, THINNING)) continue;
    const [x, y] = onArm(arm, s / total, 0);
    w.put(x + gaussian(rand) * SOFT, y + gaussian(rand) * SOFT, DEPTH + gaussian(rand) * SOFT, 0, false, HALO);
    placed += 1;
  }
}

function sampleSheet(whole: boolean): (count: number) => ShapeSample {
  return (count) => {
    const rand = mulberry32(71);
    const w = new ShapeWriter(count);
    w.bead(CORNER, 0.03);

    const ruleLength = RULES.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);

    // The line, shared out by length: the border at one weight all the way round, the rules a little lighter.
    const nLine = w.share(LINE_SHARE);
    const lineLength = ARMS.reduce((sum, arm) => sum + lengthOf(arm), 0) + RULE_WEIGHT * ruleLength;
    for (const arm of ARMS) border(w, rand, Math.floor((nLine * lengthOf(arm)) / lineLength), arm, whole);
    for (const [a, b] of RULES) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      line(w, rand, Math.floor((nLine * RULE_WEIGHT * length) / lineLength), a, b);
    }

    // The close halo, shared out the same way.
    const nHalo = w.share(HALO_SHARE);
    const haloLength = ARMS.reduce((sum, arm) => sum + glowLength(arm), 0) + RULE_GLOW * ruleLength;
    for (const arm of ARMS) glow(w, rand, Math.floor((nHalo * glowLength(arm)) / haloLength), arm);
    for (const [a, b] of RULES) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      line(w, rand, Math.floor((nHalo * RULE_GLOW * length) / haloLength), a, b, soft());
    }

    // What is left is a little dust about the sheet, kept close to its plane.
    dust(w, rand, w.remaining, { centre: [0, 0, DEPTH], radius: 1, inner: 0.2, flatten: 0.25 });
    return w.finish();
  };
}

/* What the two sheets share besides their grains. Nothing here depends on the
   clock: a swap from one sheet to the other must not find the sheet somewhere
   else. */
const SHEET: Pick<ShapeDef, 'bead' | 'paper' | 'tilt' | 'aperture'> = {
  bead: CORNER,
  paper: 0.011,
  tilt(time, out, energy = 0) {
    // Turned a little away, like a sheet on a board, so its drawn corner is the nearest thing. Stirred, it turns a few degrees more.
    out.set(-0.12, 0.3 + 0.05 * energy, -0.03);
  },
  aperture: 0.8,
};

export const plate: ShapeDef = { key: 'plate', sample: sampleSheet(false), ...SHEET };

/** The same sheet with its border closed. */
export const plateWhole: ShapeDef = { key: 'plateWhole', sample: sampleSheet(true), ...SHEET };
