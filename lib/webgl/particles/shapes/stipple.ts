import { gaussian, type Rand } from './prng';
import { DUST, HALO, LINE, type ShapeWriter, type Stratum, type Vec3 } from './types';

/**
 * The marks every shape is drawn with.
 *
 * The body is rendered as stippling, so a "line" here is never a solid stroke:
 * it is grains set along a path. Keeping these in one place is what makes a
 * dozen drawings by different hands read as one draughtsman's: the same grain,
 * the same spacing, the same softness at an edge.
 *
 * Three strata (see `types.ts`):
 *
 *   LINE  the drawing itself. Placed by a low-discrepancy sequence and ranked,
 *         so that the few per cent of these grains the bone page draws are
 *         evenly spaced along every line, the way an engraver sets dots. The
 *         default.
 *   HALO  a close scatter round a line, drawn in light on ink to give the line
 *         a body. Ask for it with `{ stratum: HALO }` (jitter defaults to SOFT).
 *   DUST  depth. Never drawn on the page.
 *
 * Every helper writes `n` grains (or fewer, if the writer fills up) and takes
 * the shape's deterministic `rand`.
 */

export interface Mark {
  /** Rigid group the grains belong to (0..6; 7 is the point's). */
  group?: number;
  /** Draw in the accent. Only genuinely two-tone artwork uses this; the one point is written by `writer.bead()`. */
  accent?: boolean;
  /** What the grains are for. Defaults to LINE. */
  stratum?: Stratum;
  /** Gaussian scatter about the ideal position, in body units. Defaults to HAIR for a line, SOFT for a halo. */
  jitter?: number;
}

const TAU = Math.PI * 2;
/** The golden ratio's fractional part: successive multiples fill 0..1 as evenly as any sequence can. */
const PHI = 0.6180339887498949;
/** The same idea in two dimensions (Roberts' R2 sequence). */
const R2A = 0.7548776662466927;
const R2B = 0.5698402909980532;

/** A drawn line on the page is one grain wide: scatter well under a pixel at any size the body is shown. */
export const HAIR = 0.0015;
/** A slightly soft line, for marks that should not look ruled. */
export const FINE = 0.006;
/** A close halo around a structure. */
export const SOFT = 0.03;

const frac = (x: number) => x - Math.floor(x);

function scatter(rand: Rand, jitter: number): number {
  return jitter > 0 ? gaussian(rand) * jitter : 0;
}

interface Resolved {
  group: number;
  accent: boolean;
  stratum: Stratum;
  jitter: number;
  ordered: boolean;
}

function resolve(mark: Mark): Resolved {
  const stratum = mark.stratum ?? LINE;
  return {
    group: mark.group ?? 0,
    accent: mark.accent ?? false,
    stratum,
    jitter: mark.jitter ?? (stratum === LINE ? HAIR : SOFT),
    ordered: stratum === LINE,
  };
}

/**
 * A parameter sequence for one primitive: evenly spreading for a line, random
 * for a halo or dust. Each primitive starts at its own phase so two lines
 * never share a dot pattern.
 */
function sequence(rand: Rand, ordered: boolean, step = PHI): (i: number) => number {
  if (!ordered) return () => rand();
  const phase = rand();
  return (i) => frac(phase + (i + 1) * step);
}

/** Grains along a straight segment. */
export function line(w: ShapeWriter, rand: Rand, n: number, a: Vec3, b: Vec3, mark: Mark = {}): void {
  const m = resolve(mark);
  const at = sequence(rand, m.ordered);
  for (let i = 0; i < n; i += 1) {
    const t = at(i);
    w.put(
      a[0] + (b[0] - a[0]) * t + scatter(rand, m.jitter),
      a[1] + (b[1] - a[1]) * t + scatter(rand, m.jitter),
      a[2] + (b[2] - a[2]) * t + scatter(rand, m.jitter),
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

/** Grains along a chain of segments, shared out by length. `closed` joins the last point to the first. */
export function polyline(
  w: ShapeWriter,
  rand: Rand,
  n: number,
  points: readonly Vec3[],
  mark: Mark & { closed?: boolean } = {}
): void {
  const pts = mark.closed ? [...points, points[0]] : points;
  if (pts.length < 2) return;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
    lengths.push(d);
    total += d;
  }
  if (total === 0) return;
  const m = resolve(mark);
  const at = sequence(rand, m.ordered);
  for (let i = 0; i < n; i += 1) {
    let pick = at(i) * total;
    let s = 0;
    while (s < lengths.length - 1 && pick > lengths[s]) {
      pick -= lengths[s];
      s += 1;
    }
    const t = lengths[s] > 0 ? pick / lengths[s] : 0;
    const a = pts[s];
    const b = pts[s + 1];
    w.put(
      a[0] + (b[0] - a[0]) * t + scatter(rand, m.jitter),
      a[1] + (b[1] - a[1]) * t + scatter(rand, m.jitter),
      a[2] + (b[2] - a[2]) * t + scatter(rand, m.jitter),
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

/**
 * Grains along any parametric curve, `t` uniform in 0..1. Pre-warp `t` in `at`
 * to change the density (for even stippling `at` should be close to
 * arc-length parametrised).
 */
export function curve(w: ShapeWriter, rand: Rand, n: number, at: (t: number) => Vec3, mark: Mark = {}): void {
  const m = resolve(mark);
  const seq = sequence(rand, m.ordered);
  for (let i = 0; i < n; i += 1) {
    const p = at(seq(i));
    w.put(
      p[0] + scatter(rand, m.jitter),
      p[1] + scatter(rand, m.jitter),
      p[2] + scatter(rand, m.jitter),
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

export interface ArcOptions extends Mark {
  centre?: Vec3;
  radius: number;
  /** Degrees, counter-clockwise from the `u` axis. A full ring is 0..360. */
  from?: number;
  to?: number;
  /** The plane the arc lies in. Defaults to the xy plane. */
  u?: Vec3;
  v?: Vec3;
  /** Half-width of a flat ribbon in the plane of the arc; 0 draws a hairline. A ribbon has hard edges. */
  band?: number;
}

/** Grains along a circular arc, optionally as a flat ribbon. */
export function arc(w: ShapeWriter, rand: Rand, n: number, options: ArcOptions): void {
  const { centre = [0, 0, 0], radius, from = 0, to = 360, u = [1, 0, 0], v = [0, 1, 0], band = 0 } = options;
  const m = resolve(options);
  // Along and across are two coordinates of one 2D sequence, so a ribbon is
  // filled evenly rather than in stripes.
  const along = sequence(rand, m.ordered, band > 0 ? R2A : PHI);
  const across = sequence(rand, m.ordered, R2B);
  for (let i = 0; i < n; i += 1) {
    const theta = ((from + along(i) * (to - from)) * Math.PI) / 180;
    const r = radius + (band > 0 ? (across(i) * 2 - 1) * band : 0);
    const c = Math.cos(theta) * r;
    const s = Math.sin(theta) * r;
    w.put(
      centre[0] + u[0] * c + v[0] * s + scatter(rand, m.jitter),
      centre[1] + u[1] * c + v[1] * s + scatter(rand, m.jitter),
      centre[2] + u[2] * c + v[2] * s + scatter(rand, m.jitter),
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

/** Grains filling a ball uniformly: a node, a joint. (The one accent point is `writer.bead()`, not this.) */
export function ball(w: ShapeWriter, rand: Rand, n: number, centre: Vec3, radius: number, mark: Mark = {}): void {
  const m = resolve(mark);
  for (let i = 0; i < n; i += 1) {
    const z = rand() * 2 - 1;
    const phi = rand() * TAU;
    const r = radius * Math.cbrt(rand());
    const s = Math.sqrt(1 - z * z);
    w.put(
      centre[0] + Math.cos(phi) * s * r,
      centre[1] + Math.sin(phi) * s * r,
      centre[2] + z * r,
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

/** Grains on a sphere's surface, with an optional gaussian thickness (`jitter`, default none). */
export function shell(
  w: ShapeWriter,
  rand: Rand,
  n: number,
  centre: Vec3,
  radius: number,
  mark: Mark = {}
): void {
  const m = resolve(mark);
  const thickness = mark.jitter ?? 0;
  for (let i = 0; i < n; i += 1) {
    const z = rand() * 2 - 1;
    const phi = rand() * TAU;
    const r = radius + scatter(rand, thickness);
    const s = Math.sqrt(1 - z * z);
    w.put(
      centre[0] + Math.cos(phi) * s * r,
      centre[1] + Math.sin(phi) * s * r,
      centre[2] + z * r,
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

export interface RectOptions extends Mark {
  centre?: Vec3;
  /** Unit vectors along the rectangle's width and height. Default: x and y. */
  u?: Vec3;
  v?: Vec3;
  width: number;
  height: number;
  /** Corner radius. */
  radius?: number;
}

/** Grains along the outline of a rectangle, with rounded corners if asked. */
export function rectOutline(w: ShapeWriter, rand: Rand, n: number, options: RectOptions): void {
  const { centre = [0, 0, 0], u = [1, 0, 0], v = [0, 1, 0], width, height, radius = 0 } = options;
  const m = resolve(options);
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const straightW = 2 * (hw - r);
  const straightH = 2 * (hh - r);
  const corner = (Math.PI / 2) * r;
  const perimeter = 2 * straightW + 2 * straightH + 4 * corner;
  const at = sequence(rand, m.ordered);
  let x = 0;
  let y = 0;
  // The outline, walked counter-clockwise from the bottom-left: each edge is
  // its length and where a distance `t` along it lands.
  const edges: Array<[number, (t: number) => void]> = [
    [straightW, (t) => { x = -hw + r + t; y = -hh; }],
    [corner, (t) => { const a = -Math.PI / 2 + t / Math.max(r, 1e-9); x = hw - r + Math.cos(a) * r; y = -hh + r + Math.sin(a) * r; }],
    [straightH, (t) => { x = hw; y = -hh + r + t; }],
    [corner, (t) => { const a = t / Math.max(r, 1e-9); x = hw - r + Math.cos(a) * r; y = hh - r + Math.sin(a) * r; }],
    [straightW, (t) => { x = hw - r - t; y = hh; }],
    [corner, (t) => { const a = Math.PI / 2 + t / Math.max(r, 1e-9); x = -hw + r + Math.cos(a) * r; y = hh - r + Math.sin(a) * r; }],
    [straightH, (t) => { x = -hw; y = hh - r - t; }],
    [corner, (t) => { const a = Math.PI + t / Math.max(r, 1e-9); x = -hw + r + Math.cos(a) * r; y = -hh + r + Math.sin(a) * r; }],
  ];
  for (let i = 0; i < n; i += 1) {
    let d = at(i) * perimeter;
    for (let e = 0; e < edges.length; e += 1) {
      const [length, place] = edges[e];
      // The last edge also catches whatever rounding left over.
      if (d <= length || e === edges.length - 1) {
        place(Math.min(d, length));
        break;
      }
      d -= length;
    }
    w.put(
      centre[0] + u[0] * x + v[0] * y + scatter(rand, m.jitter),
      centre[1] + u[1] * x + v[1] * y + scatter(rand, m.jitter),
      centre[2] + u[2] * x + v[2] * y + scatter(rand, m.jitter),
      m.group,
      m.accent,
      m.stratum,
      m.ordered ? (i + rand()) / n : -1
    );
  }
}

export interface DustOptions extends Omit<Mark, 'stratum' | 'jitter'> {
  centre?: Vec3;
  /** Outer radius of the cloud. */
  radius: number;
  /** Nothing closer to the centre than this. */
  inner?: number;
  /** Squash along z, 0..1; 1 is a ball. */
  flatten?: number;
}

/** A loose cloud, in the dust stratum. Keep it to a few per cent of a drawing: it is depth, not the picture. */
export function dust(w: ShapeWriter, rand: Rand, n: number, options: DustOptions): void {
  const { centre = [0, 0, 0], radius, inner = 0, flatten = 0.7, group = 0, accent = false } = options;
  for (let i = 0; i < n; i += 1) {
    const z = rand() * 2 - 1;
    const phi = rand() * TAU;
    const r = inner + (radius - inner) * Math.sqrt(rand());
    const s = Math.sqrt(1 - z * z);
    w.put(
      centre[0] + Math.cos(phi) * s * r,
      centre[1] + Math.sin(phi) * s * r,
      centre[2] + z * r * flatten,
      group,
      accent,
      DUST
    );
  }
}

/** A mark's close halo: the same mark, in the halo stratum, scattered by SOFT unless told otherwise. */
export function soft(mark: Mark = {}, jitter: number = SOFT): Mark {
  return { ...mark, stratum: HALO, jitter };
}
