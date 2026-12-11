import { mulberry32, type Rand } from './prng';
import { line, soft } from './stipple';
import { DUST, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * What is handed over: three source files, stacked.
 *
 *   group 0  the front sheet, which stands still
 *   group 1  the middle sheet
 *   group 2  the back sheet
 *   group 7  the point: the sign-off at the foot of the front sheet
 *
 * The step this is drawn for says the client gets a working system and its
 * source code, to keep. So the drawing is a short stack of three sheets, each
 * with one corner folded the way a file is drawn, stepped up and to the left
 * as they go back so that all three read. On each sheet are a few rows of
 * dashes of different lengths, set in from the left by different amounts:
 * code with the characters taken out.
 *
 * The front sheet is drawn whole and is the finished one. Of the two behind
 * it only what shows past the sheet in front is drawn, as a draughtsman would
 * draw a stack: their left edges with the starts of their rows, their tops
 * and their folded corners. The body is made of light, and a sheet drawn
 * whole behind another would print its rows through the one in front.
 *
 * At the foot of the front sheet is a short rule with the point at its right
 * end: where a handover is signed.
 *
 * It is still. Stirred, the sheets part a little further along the stack.
 */
const WIDTH = 0.84;
const HEIGHT = 1.12;
/** The folded corner, top right. */
const FOLD = 0.16;
/** The front sheet's centre, and the step from each sheet to the one behind it. */
const FRONT: Vec3 = [0.17, -0.15, 0.12];
const STEP: Vec3 = [-0.2, 0.17, -0.12];
const SHEETS = 3;

/** The resting tilt: from a little above, the left edge nearest. Both slide the far sheets further out. */
const PITCH = 0.1;
const YAW = 0.22;
/** The view the hidden parts are worked out for: halfway to the view a slot on the right of a page gives (see network.ts). */
const VIEW = YAW + 0.16;
/** How far a sheet slides out from behind the one in front in that view, beyond its step. */
const SLIDE_X = -STEP[2] * Math.tan(VIEW);
const SLIDE_Y = -STEP[2] * Math.tan(PITCH);

/** Rows of code: the margin, the row spacing, the first row below the top edge. */
const MARGIN = 0.09;
const ROW = 0.105;
const FIRST = 0.2;
/** Each sheet's rows from the top, each a list of dashes as [from, to] from the left margin. An indent is 0.08. */
const ROWS: ReadonlyArray<ReadonlyArray<ReadonlyArray<readonly [number, number]>>> = [
  [
    [[0, 0.22], [0.26, 0.44]],
    [[0.08, 0.38]],
    [[0.16, 0.3], [0.34, 0.56]],
    [[0.16, 0.46]],
    [[0.08, 0.14]],
    [[0, 0.26]],
    [[0.08, 0.34], [0.38, 0.5]],
  ],
  [[[0, 0.3]], [[0, 0.4]], [[0.08, 0.36]], [[0.08, 0.3]], [[0, 0.2]], [], [[0, 0.34]], [[0.08, 0.4]]],
  [[[0, 0.36]], [[0.08, 0.3]], [[0.08, 0.42]], [[0, 0.12]], [], [[0, 0.3]], [[0.08, 0.26]], [[0, 0.3]]],
];

/** The sign-off: a short rule at the foot of the front sheet, and the point at its right end. */
const SIGN_INSET = 0.11;
const SIGN_RULE = 0.26;
const SIGN_GAP = 0.085;

interface Stroke {
  a: Vec3;
  b: Vec3;
  group: number;
  /** How closely it is set, relative to an outline. */
  weight: number;
  length: number;
}

const centreOf = (sheet: number): Vec3 => [
  FRONT[0] + STEP[0] * sheet,
  FRONT[1] + STEP[1] * sheet,
  FRONT[2] + STEP[2] * sheet,
];

const POINT: Vec3 = [
  FRONT[0] + WIDTH / 2 - SIGN_INSET,
  FRONT[1] - HEIGHT / 2 + SIGN_INSET,
  FRONT[2],
];

/**
 * The parts of a flat segment that lie outside a rectangle, as spans of its
 * own parameter. Both ends are at one depth, so only x and y matter.
 */
function outside(a: Vec3, b: Vec3, x0: number, x1: number, y0: number, y1: number): Array<[number, number]> {
  let enter = 0;
  let leave = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  const lo = [x0, y0];
  const hi = [x1, y1];
  for (let k = 0; k < 2; k += 1) {
    if (Math.abs(d[k]) < 1e-9) {
      if (a[k] <= lo[k] || a[k] >= hi[k]) return [[0, 1]];
      continue;
    }
    const t0 = (lo[k] - a[k]) / d[k];
    const t1 = (hi[k] - a[k]) / d[k];
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
  }
  if (enter >= leave) return [[0, 1]];
  const spans: Array<[number, number]> = [];
  if (enter > 1e-6) spans.push([0, enter]);
  if (leave < 1 - 1e-6) spans.push([leave, 1]);
  return spans;
}

/** Every stroke of the drawing, worked out once so it is the same stack at every population. */
function buildStrokes(): Stroke[] {
  const strokes: Stroke[] = [];
  for (let sheet = 0; sheet < SHEETS; sheet += 1) {
    const [cx, cy, cz] = centreOf(sheet);
    const left = cx - WIDTH / 2;
    const right = cx + WIDTH / 2;
    const bottom = cy - HEIGHT / 2;
    const top = cy + HEIGHT / 2;
    // The sheet in front hides everything inside its own outline, slid by what the view adds.
    const hide = sheet > 0;
    const [fx, fy] = centreOf(sheet - 1);
    const hx0 = fx - WIDTH / 2 + SLIDE_X;
    const hx1 = fx + WIDTH / 2 + 1;
    const hy0 = fy - HEIGHT / 2 - 1;
    const hy1 = fy + HEIGHT / 2 - SLIDE_Y;

    const add = (ax: number, ay: number, bx: number, by: number, weight: number) => {
      const a: Vec3 = [ax, ay, cz];
      const b: Vec3 = [bx, by, cz];
      const spans: Array<[number, number]> = hide ? outside(a, b, hx0, hx1, hy0, hy1) : [[0, 1]];
      for (const [s, e] of spans) {
        const p: Vec3 = [ax + (bx - ax) * s, ay + (by - ay) * s, cz];
        const q: Vec3 = [ax + (bx - ax) * e, ay + (by - ay) * e, cz];
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (length > 0.012) strokes.push({ a: p, b: q, group: sheet, weight, length });
      }
    };

    // The outline, with the corner cut, then the fold itself.
    const edge = sheet === 0 ? 1.25 : 1;
    add(left, bottom, right, bottom, edge);
    add(right, bottom, right, top - FOLD, edge);
    add(right, top - FOLD, right - FOLD, top, edge);
    add(right - FOLD, top, left, top, edge);
    add(left, top, left, bottom, edge);
    add(right - FOLD, top, right - FOLD, top - FOLD, edge);
    add(right - FOLD, top - FOLD, right, top - FOLD, edge);

    // The rows of code.
    ROWS[sheet].forEach((dashes, row) => {
      const y = top - FIRST - ROW * row;
      for (const [from, to] of dashes) add(left + MARGIN + from, y, left + MARGIN + to, y, 1.5);
    });

    // The rule the point signs, on the front sheet only.
    if (sheet === 0) add(POINT[0] - SIGN_GAP - SIGN_RULE, POINT[1], POINT[0] - SIGN_GAP, POINT[1], 1.5);
  }
  return strokes;
}

const STROKES = buildStrokes();
const DRAWN = STROKES.reduce((sum, s) => sum + s.length, 0);
const WEIGHTED = STROKES.reduce((sum, s) => sum + s.length * s.weight, 0);

/** Shares of the budget: the drawing, its glow on ink, and what is left as dust. */
const LINE_SHARE = 0.76;
const GLOW_SHARE = 0.19;
const GLOW_SOFT = 0.016;

/** A bell with no tails, for the dust. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

function sampleFiles(count: number): ShapeSample {
  const rand = mulberry32(205);
  const w = new ShapeWriter(count);
  w.bead(POINT, 0.035);

  // The drawing, each stroke by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  for (const s of STROKES) line(w, rand, Math.floor(perUnit * s.length * s.weight), s.a, s.b, { group: s.group });

  // The same again, soft and close, for the light.
  const glow = w.share(GLOW_SHARE) / WEIGHTED;
  for (const s of STROKES) {
    line(w, rand, Math.floor(glow * s.length * s.weight), s.a, s.b, soft({ group: s.group }, GLOW_SOFT));
  }

  // What is left hangs loose behind the stack, thinning outward with no edge to it.
  while (w.remaining > 0) {
    w.put(loose(rand, 0.5), loose(rand, 0.55), -0.2 + loose(rand, 0.25), 0, false, DUST);
  }

  return w.finish();
}

/** How much further the sheets part when stirred, in steps. */
const OPEN = 0.14;

export const files: ShapeDef = {
  key: 'files',
  sample: sampleFiles,
  bead: POINT,
  // House rule: the hairline's length at 300 px over 2.4 px a dot, against the line grains at the full population.
  paper: (DRAWN * 300) / 2.4 / (LINE_SHARE * (262144 - pointCount(262144))),
  animate(groups, _time, energy = 0) {
    // The front sheet and the point on it stay put; the two behind slide back along the stack.
    const gap = OPEN * energy;
    groups[1].makeTranslation(STEP[0] * gap, STEP[1] * gap, STEP[2] * gap);
    groups[2].makeTranslation(STEP[0] * gap * 2, STEP[1] * gap * 2, STEP[2] * gap * 2);
  },
  tilt(time, out, energy = 0) {
    // Nothing turns. A sway of a degree or two, so the stack is seen to have depth, and a little more when stirred.
    out.set(PITCH, YAW + Math.sin(time * 0.12) * (0.025 + 0.04 * energy), 0);
  },
  // Flat, fine and close together in depth: a little depth of field softens the sheets behind, more dissolves them.
  aperture: 0.6,
};
