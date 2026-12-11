import { mulberry32, type Rand } from './prng';
import { arc, curve, line, rectOutline, soft } from './stipple';
import { DUST, POINT_GROUP, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * Three application windows, stacked in depth and seen from a little above.
 *
 *   group 0  a little loose dust behind the stack
 *   group 1  back sheet
 *   group 2  middle sheet
 *   group 3  front sheet and everything drawn on it
 *   group 7  the point: the cursor, at the end of the last row of the front sheet
 *
 * Each sheet is a window reduced to what makes it one: an outline, a header
 * rule and three window dots. Only the front one is furnished: a sidebar with
 * a few short items, and two paragraphs of rows of different lengths. The
 * last row is short, and the point stands where it stops, as a cursor does.
 *
 * The sheets are drawn as an engineer would draw them, with the hidden lines
 * left out: of a sheet behind, only what shows past the one in front of it is
 * there (its top and left edges, its header), and an edge that passes behind
 * thins out and stops as it gets there. Drawn whole, the edges of the two
 * sheets behind ran across the rows of the front one, and three windows read
 * as one tangle.
 *
 * The stack steps up and to the left as it goes back and is turned so that
 * its left edge is the near one. A slot on the right of a page is seen from
 * its left, which turns the body about a third of a radian further the same
 * way: stepped and turned like this, the page opens the stack a little more
 * instead of closing it.
 *
 * Every line is a hairline. What differs is how closely the grains are set:
 * the front sheet firmest, its rows a little heavier than its frame, the two
 * sheets behind lighter in turn.
 */
const WIDTH = 1.5;
const HEIGHT = 0.95;
const CORNER = 0.06;
const HW = WIDTH / 2;
const HH = HEIGHT / 2;
/** The header rule sits this far below a sheet's top edge. */
const HEADER = 0.1;
/** The sidebar rule sits this far in from the front sheet's left edge. */
const SIDEBAR = 0.36;

interface Sheet {
  group: number;
  centre: Vec3;
}

/**
 * From one sheet to the one behind it: left, up and back. Seen at the resting
 * tilt the step up comes to more than a header is tall, so each header shows
 * whole above the sheet in front.
 */
const STEP: Vec3 = [-0.12, 0.11, -0.2];
/** Set a little back, which keeps the furnished sheet close to the focal plane. */
const MIDDLE: Sheet = { group: 2, centre: [0, 0, -0.12] };
const BACK: Sheet = {
  group: 1,
  centre: [MIDDLE.centre[0] + STEP[0], MIDDLE.centre[1] + STEP[1], MIDDLE.centre[2] + STEP[2]],
};
const FRONT: Sheet = {
  group: 3,
  centre: [MIDDLE.centre[0] - STEP[0], MIDDLE.centre[1] - STEP[1], MIDDLE.centre[2] - STEP[2]],
};

/** A point on a sheet, measured from the sheet's centre. */
const on = (sheet: Sheet, u: number, v: number): Vec3 => [sheet.centre[0] + u, sheet.centre[1] + v, sheet.centre[2]];

/** The front sheet's rows, as [from, to, height] on the sheet: two paragraphs, the last row cut short. */
const ROWS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.29, 0.2, 0.27],
  [-0.29, 0.58, 0.195],
  [-0.29, 0.42, 0.12],
  [-0.29, 0.5, -0.01],
  [-0.29, 0.3, -0.085],
  [-0.29, 0.02, -0.16],
];
/** The sidebar's items. */
const MENU: ReadonlyArray<readonly [number, number, number]> = [
  [-0.66, -0.5, 0.27],
  [-0.66, -0.54, 0.195],
  [-0.66, -0.48, 0.12],
  [-0.66, -0.56, 0.045],
  [-0.66, -0.51, -0.03],
];

const POINT_RADIUS = 0.03;
/** The cursor: on the last row's line, a little past where the row stops, clear of the faint ring round the point. */
const CURSOR = on(FRONT, 0.105, -0.16);

/**
 * How closely each kind of line is set, per unit of its length, relative to
 * the front sheet's frame. Front, middle, back is also the order of importance.
 */
const WEIGHT = { frame: 1, divider: 0.8, text: 1.35, middle: 0.8, back: 0.62 } as const;

/** Shares of the budget: the drawing, its close halo (front, middle, back outline), and what is left is dust. */
const LINE_SHARE = 0.79;
const GLOW_SHARE = [0.08, 0.04, 0.035] as const;
/** How far the halo lies from its outline. Tighter than the house halo: these are fine lines close together. */
const GLOW = 0.02;

/** A window dot is tiny, so it is budgeted by hand: grains at the full population, the same for all nine. */
const DOT_GRAINS = 2000;
const DOT_RADIUS = 0.016;
const DOTS = 9;

/**
 * Of a sheet behind, how far along its bottom edge (from the left) and down
 * its right edge (from the top) the line still runs, thinning all the way.
 * Where the sheet in front begins depends on the view, by about a tenth of a
 * unit between facing the lens and standing in a slot on the right of a page;
 * a line that has thinned to almost nothing by then has no end to land in the
 * wrong place, and at most a few grains of it are seen through the sheet in
 * front.
 */
const TAIL = { bottom: 0.15, right: 0.1 } as const;
const QUARTER = (Math.PI / 2) * CORNER;
/** The part of that outline drawn at full strength: the left and top edges and the three corners they join. */
const SHOWN = QUARTER + (HEIGHT - 2 * CORNER) + QUARTER + (WIDTH - 2 * CORNER) + QUARTER;
/** Its length counted at full strength: a tail thins evenly to nothing, so it counts for half of itself. */
const OPEN_LENGTH = TAIL.bottom / 2 + SHOWN + TAIL.right / 2;

/** A place on that outline, by distance from the far end of the bottom tail: left along the bottom, up, across the top, down. */
function along(distance: number): [number, number] {
  let d = distance;
  if (d < TAIL.bottom) return [-HW + CORNER + TAIL.bottom - d, -HH];
  d -= TAIL.bottom;
  if (d < QUARTER) {
    const a = -Math.PI / 2 - d / CORNER;
    return [-HW + CORNER + Math.cos(a) * CORNER, -HH + CORNER + Math.sin(a) * CORNER];
  }
  d -= QUARTER;
  if (d < HEIGHT - 2 * CORNER) return [-HW, -HH + CORNER + d];
  d -= HEIGHT - 2 * CORNER;
  if (d < QUARTER) {
    const a = Math.PI - d / CORNER;
    return [-HW + CORNER + Math.cos(a) * CORNER, HH - CORNER + Math.sin(a) * CORNER];
  }
  d -= QUARTER;
  if (d < WIDTH - 2 * CORNER) return [-HW + CORNER + d, HH];
  d -= WIDTH - 2 * CORNER;
  if (d < QUARTER) {
    const a = Math.PI / 2 - d / CORNER;
    return [HW - CORNER + Math.cos(a) * CORNER, HH - CORNER + Math.sin(a) * CORNER];
  }
  d -= QUARTER;
  return [HW, HH - CORNER - Math.min(d, TAIL.right)];
}

/**
 * The same outline by share of its grains, 0..1. Evenly spaced shares are
 * evenly spaced grains where the line is at full strength and fewer and fewer
 * of them along a tail.
 */
function openOutline(t: number): [number, number] {
  const m = t * OPEN_LENGTH;
  if (m < TAIL.bottom / 2) return along(Math.sqrt(2 * TAIL.bottom * m));
  if (m < TAIL.bottom / 2 + SHOWN) return along(TAIL.bottom / 2 + m);
  const left = Math.max(0, 1 - (2 * (m - TAIL.bottom / 2 - SHOWN)) / TAIL.right);
  return along(TAIL.bottom + SHOWN + TAIL.right * (1 - Math.sqrt(left)));
}

/** A bell of the given spread with no tails: dust should thin out, not send a grain across the page. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

/** A line waiting for its share of the budget. */
interface Stroke {
  /** Body units, counted at full strength. */
  length: number;
  weight: number;
  draw(w: ShapeWriter, rand: Rand, n: number): void;
}

const rule = (sheet: Sheet, weight: number, a: Vec3, b: Vec3): Stroke => ({
  length: Math.hypot(b[0] - a[0], b[1] - a[1]),
  weight,
  draw: (w, rand, n) => line(w, rand, n, a, b, { group: sheet.group }),
});

const header = (sheet: Sheet, weight: number): Stroke =>
  rule(sheet, weight, on(sheet, -HW, HH - HEADER), on(sheet, HW, HH - HEADER));

/** A sheet behind: what shows of its outline. */
const behind = (sheet: Sheet, weight: number): Stroke => ({
  length: OPEN_LENGTH,
  weight,
  draw: (w, rand, n) => curve(w, rand, n, (t) => on(sheet, ...openOutline(t)), { group: sheet.group }),
});

/** Every line of the drawing. Listed once, apart from the sampling, so each can be given its share by length. */
const STROKES: readonly Stroke[] = [
  {
    length: 2 * (WIDTH - 2 * CORNER) + 2 * (HEIGHT - 2 * CORNER) + 4 * QUARTER,
    weight: WEIGHT.frame,
    draw: (w, rand, n) =>
      rectOutline(w, rand, n, { centre: FRONT.centre, width: WIDTH, height: HEIGHT, radius: CORNER, group: FRONT.group }),
  },
  header(FRONT, WEIGHT.frame),
  rule(FRONT, WEIGHT.divider, on(FRONT, -HW + SIDEBAR, HH - HEADER), on(FRONT, -HW + SIDEBAR, -HH)),
  ...[...ROWS, ...MENU].map(([from, to, v]) => rule(FRONT, WEIGHT.text, on(FRONT, from, v), on(FRONT, to, v))),
  behind(MIDDLE, WEIGHT.middle),
  header(MIDDLE, WEIGHT.middle),
  behind(BACK, WEIGHT.back),
  header(BACK, WEIGHT.back),
];

/** The length of everything drawn, each line counted at its weight. */
const WEIGHTED = STROKES.reduce((sum, stroke) => sum + stroke.length * stroke.weight, 0);
/** The budget (everything but the point) at the full population, which paper shares are quoted for. */
const FULL = 262144 - pointCount(262144);
/** Line grains along one unit of the front sheet's frame at that population. */
const FRAME_GRAINS = (LINE_SHARE * FULL - DOTS * DOT_GRAINS) / WEIGHTED;
/** Dots the page sets along one unit of that frame when the body's radius is 300 px: one about every 2 px. */
const FRAME_DOTS = 155;

function samplePlanes(count: number): ShapeSample {
  const rand = mulberry32(41);
  const w = new ShapeWriter(count);
  w.bead(CURSOR, POINT_RADIUS);

  /* The window dots: a rim and a middle, each set evenly, so the few grains
     the page keeps of a dot still make a round one. */
  const dot = Math.floor((DOT_GRAINS * w.budget) / FULL);
  for (const sheet of [FRONT, MIDDLE, BACK]) {
    for (let k = 0; k < 3; k += 1) {
      const centre = on(sheet, -HW + 0.085 + k * 0.058, HH - HEADER / 2);
      arc(w, rand, Math.floor(dot * 0.68), { centre, radius: DOT_RADIUS * 0.8, group: sheet.group });
      arc(w, rand, dot - Math.floor(dot * 0.68), { centre, radius: DOT_RADIUS * 0.36, group: sheet.group });
    }
  }

  const perUnit = (w.share(LINE_SHARE) - w.written) / WEIGHTED;
  for (const stroke of STROKES) stroke.draw(w, rand, Math.floor(perUnit * stroke.length * stroke.weight));

  // The close halo, for the light: round each outline as far as it is drawn, the front one most.
  rectOutline(w, rand, w.share(GLOW_SHARE[0]), {
    centre: FRONT.centre,
    width: WIDTH,
    height: HEIGHT,
    radius: CORNER,
    ...soft({ group: FRONT.group }, GLOW),
  });
  [MIDDLE, BACK].forEach((sheet, i) => {
    curve(w, rand, w.share(GLOW_SHARE[i + 1]), (t) => on(sheet, ...openOutline(t)), soft({ group: sheet.group }, GLOW));
  });

  // What is left hangs loose behind the stack, wide and thin, with no edge to it.
  while (w.remaining > 0) {
    w.put(loose(rand, 0.62), loose(rand, 0.5), -0.4 + loose(rand, 0.3), 0, false, DUST);
  }

  return w.finish();
}

/** How far the stack opens and closes as it breathes, and how much further when stirred, in steps. */
const BREATHE = 0.1;
const OPEN = 0.16;

export const planes: ShapeDef = {
  key: 'planes',
  sample: samplePlanes,
  bead: CURSOR,
  paper: FRAME_DOTS / FRAME_GRAINS,
  animate(groups, time, energy = 0) {
    /* The outer sheets breathe apart and together along the line of the
       stack; the middle one is the still point. The cursor rides on the front
       sheet. Stirred, the stack opens a little further. */
    const gap = BREATHE * Math.sin(time * 0.45) + OPEN * energy;
    groups[BACK.group].makeTranslation(STEP[0] * gap, STEP[1] * gap, STEP[2] * gap);
    groups[FRONT.group].makeTranslation(-STEP[0] * gap, -STEP[1] * gap, -STEP[2] * gap);
    groups[POINT_GROUP].copy(groups[FRONT.group]);
  },
  tilt(time, out) {
    // From above, left edge nearest, with a slow sway that slides the sheets across one another.
    out.set(0.2, 0.25 + Math.sin(time * 0.13) * 0.1, 0);
  },
  // Flat, fine and close together in depth: a little depth of field softens the sheets behind, more dissolves them.
  aperture: 0.6,
};
