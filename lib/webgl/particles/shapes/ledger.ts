import { mulberry32, type Rand } from './prng';
import { line, rectOutline, soft } from './stipple';
import { DUST, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * A ruled sheet: one page of a ledger, with one row marked.
 *
 *   group 0  the sheet and everything ruled or entered on it
 *   group 7  the point, in the left margin beside the fifth row
 *
 * Six columns by nine rows of hairline rules inside a plain, square-cornered
 * outline. The first row is the heading, and the rule under it is doubled,
 * the way a ledger closes its heading. Most cells carry a short dash where an
 * entry would be, set left in its column, its length taken from a fixed seed;
 * a few are left empty. There is no text and there are no figures: it is the
 * ruling that says what this is.
 *
 * Every line is a hairline. What differs is how closely the grains are set:
 * the rules lightest, the outline and the heading rule a step heavier, the
 * entries heaviest, as ink written on a ruled page is darker than its ruling.
 * The marked row is entered a little more heavily again. On an ink ground the
 * whole of that row is also lit from end to end, so the point is seen to mark
 * a row and not merely to stand beside the sheet.
 */
const WIDTH = 1.5;
const HEIGHT = 0.95;
/** The sheet sits a little right of centre, which leaves the margin the point stands in. */
const LEFT = -0.69;
const RIGHT = LEFT + WIDTH;
const TOP = HEIGHT / 2;
const BOTTOM = -HEIGHT / 2;
const CENTRE: Vec3 = [LEFT + WIDTH / 2, 0, 0];
const ROWS = 9;
const ROW = HEIGHT / ROWS;
/** Column widths, left to right: a narrow first column, a wide second, four alike. */
const COLUMNS = [0.17, 0.39, 0.235, 0.235, 0.235, 0.235] as const;
/** The row the point marks, counted from the top with the heading as the first. */
const MARKED = 5;
/** The second hairline of the heading rule sits this far under the first. */
const DOUBLE = 0.016;
/** An entry starts this far in from its column's rule. */
const INSET = 0.032;

const MARKED_HEIGHT = TOP - (MARKED - 0.5) * ROW;
const POINT_RADIUS = 0.03;
const POINT: Vec3 = [LEFT - 0.105, MARKED_HEIGHT, 0];

/** How closely each kind of line is set, per unit of its length, relative to a rule. */
const WEIGHT = { rule: 1, frame: 1.75, heading: 1.6, entry: 2.8, marked: 3.7 } as const;

/** A bell of the given spread with no tails: dust should thin out, not send a grain across the page. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

interface Stroke {
  a: Vec3;
  b: Vec3;
  weight: number;
}

const at = (x: number, y: number): Vec3 => [x, y, 0];
const span = (stroke: Stroke) => Math.hypot(stroke.b[0] - stroke.a[0], stroke.b[1] - stroke.a[1]);

/**
 * The ruling and the entries are laid out once, apart from the sampling, so
 * the same cells are empty and the same dashes are long at every population.
 */
function buildStrokes(): Stroke[] {
  const rand = mulberry32(31);
  const strokes: Stroke[] = [];

  // Row rules. The first closes the heading, and is doubled.
  for (let row = 1; row < ROWS; row += 1) {
    const y = TOP - row * ROW;
    if (row === 1) {
      strokes.push({ a: at(LEFT, y), b: at(RIGHT, y), weight: WEIGHT.heading });
      strokes.push({ a: at(LEFT, y - DOUBLE), b: at(RIGHT, y - DOUBLE), weight: WEIGHT.heading });
    } else {
      strokes.push({ a: at(LEFT, y), b: at(RIGHT, y), weight: WEIGHT.rule });
    }
  }

  // Column rules, and each column's entries.
  let x = LEFT;
  COLUMNS.forEach((width, column) => {
    if (column > 0) strokes.push({ a: at(x, TOP), b: at(x, BOTTOM), weight: WEIGHT.rule });
    for (let row = 1; row <= ROWS; row += 1) {
      const pick = rand();
      const share = rand();
      const heading = row === 1;
      const marked = row === MARKED;
      // The heading and the marked row are complete; elsewhere about one cell in six is empty.
      if (!heading && !marked && pick < 0.17) continue;
      const room = width - 2 * INSET;
      const length = room * (heading ? 0.4 + 0.25 * share : 0.3 + 0.62 * share);
      const y = TOP - (row - 0.5) * ROW;
      strokes.push({
        a: at(x + INSET, y),
        b: at(x + INSET + length, y),
        weight: marked ? WEIGHT.marked : WEIGHT.entry,
      });
    }
    x += width;
  });

  return strokes;
}

const STROKES = buildStrokes();
const FRAME = 2 * (WIDTH + HEIGHT);

/** Shares of the budget: the drawing, a close halo along the marked row and round the outline; what is left is dust. */
const LINE_SHARE = 0.75;
const ROW_GLOW = 0.12;
const FRAME_GLOW = 0.06;
/** How far the halo lies from its line: about a third of a row, so the lit row is a band and not a thread. */
const GLOW = 0.03;

/** The length of everything drawn, each line counted at its weight. */
const WEIGHTED = STROKES.reduce((sum, stroke) => sum + span(stroke) * stroke.weight, FRAME * WEIGHT.frame);
/** Line grains along one unit of a rule at the full population, which paper shares are quoted for. */
const RULE_GRAINS = (LINE_SHARE * (262144 - pointCount(262144))) / WEIGHTED;
/** Dots the page sets along one unit of a rule when the body's radius is 300 px: one about every 3.1 px. */
const RULE_DOTS = 96;

function sampleLedger(count: number): ShapeSample {
  const rand = mulberry32(37);
  const w = new ShapeWriter(count);
  w.bead(POINT, POINT_RADIUS);

  // The drawing: every line by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  rectOutline(w, rand, Math.floor(perUnit * FRAME * WEIGHT.frame), { centre: CENTRE, width: WIDTH, height: HEIGHT });
  for (const stroke of STROKES) line(w, rand, Math.floor(perUnit * span(stroke) * stroke.weight), stroke.a, stroke.b);

  // The close halo, for the light: the marked row lit from end to end, and the outline a little.
  line(w, rand, w.share(ROW_GLOW), at(LEFT, MARKED_HEIGHT), at(RIGHT, MARKED_HEIGHT), soft({}, GLOW));
  rectOutline(w, rand, w.share(FRAME_GLOW), { centre: CENTRE, width: WIDTH, height: HEIGHT, ...soft({}, GLOW) });

  // What is left hangs loose behind the sheet, wide and thin, with no edge to it.
  while (w.remaining > 0) {
    w.put(CENTRE[0] + loose(rand, 0.6), loose(rand, 0.45), -0.35 + loose(rand, 0.25), 0, false, DUST);
  }

  return w.finish();
}

export const ledger: ShapeDef = {
  key: 'ledger',
  sample: sampleLedger,
  bead: POINT,
  paper: RULE_DOTS / RULE_GRAINS,
  tilt(_time, out) {
    // Lying back a little and turned a little, and still: this one is read, not watched.
    out.set(-0.14, -0.16, 0);
  },
  // Flat and fine: almost no depth of field, or the far edge of the sheet goes soft.
  aperture: 0.5,
};
