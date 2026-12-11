import type { Euler, Matrix4 } from 'three';

/**
 * A shape the particle body can hold.
 *
 * One vec4 per particle:
 *
 *   xyz  position in body space. Every shape is authored to fit a unit sphere,
 *        so the director can place any of them in a slot with one scale.
 *   w    group + 0.25 * stratum + 0.125 * accent
 *
 * Groups (0..7) are rigid sub-assemblies. Each gets its own matrix every
 * frame, which is how a ring turns or a sheet breathes without the shape being
 * re-sampled. Group 7 is the point and nothing else.
 *
 * The stratum says what a grain is for. The line is the drawing itself; the
 * close halo gives a line a body when it is drawn in light; the dust is depth.
 * On an ink ground all three are drawn. On the bone page only the line is (and
 * a fifth of the halo), which is what makes it an engraving and not a fog.
 *
 * Particles are laid out in a fixed order, the same in every shape:
 *
 *   [0, P)        the point, P = pointCount(count). The same particles in every
 *                 shape, so between two drawings the point travels as one dot.
 *   [P, P + L)    the line, in rank order: any leading share of these grains
 *                 covers the whole drawing evenly. The page draws a leading
 *                 share (a few per cent), so a line there is evenly spaced
 *                 stippling at any size, never a random spray.
 *   then          the close halo, then the dust.
 */
export type ShapeArray = Float32Array;

/** How many rigid groups a shape may use. Mirrors the uniform array in the simulation. */
export const GROUPS = 8;

/** The group the point lives in. No other grain may use it. */
export const POINT_GROUP = 7;

/** The share of every population that is the point. */
export const POINT_SHARE = 0.03;

/** How many particles the point is made of, for a population of `count`. */
export function pointCount(count: number): number {
  return Math.floor(count * POINT_SHARE);
}

export const LINE = 0;
export const HALO = 1;
export const DUST = 2;
export type Stratum = typeof LINE | typeof HALO | typeof DUST;

export const SHAPE_KEYS = [
  'armillary',
  'mark',
  'hollow',
  'halo',
  'point',
  'planes',
  'network',
  'ledger',
  'streams',
  'surface',
  'cube',
  'plate',
  'plateWhole',
  'target',
  'icosa',
  'workflow',
  'blueprint',
  'cycles',
  'files',
  'dust',
] as const;

export type ShapeKey = (typeof SHAPE_KEYS)[number];

export type Vec3 = readonly [number, number, number];

/** A sampled shape: the particles, and how many of them are line grains. */
export interface ShapeSample {
  array: ShapeArray;
  /** Number of line grains. They follow the point's grains, in rank order. */
  line: number;
}

export interface ShapeDef {
  key: ShapeKey;

  /**
   * The drawing. Must be deterministic (seed a `mulberry32`), must stay inside
   * the unit sphere apart from a little dust, must call `writer.bead()` first
   * and return `writer.finish()`.
   *
   * Sampler modules import nothing from three at run time (`import type`
   * only): they are also loaded in a worker, which should not have to carry
   * the renderer.
   */
  sample(count: number): ShapeSample;

  /**
   * Per-frame matrices for the shape's groups. `groups` has `GROUPS` entries
   * and every one is the identity on entry, so a shape only writes the ones it
   * moves. `time` is seconds since the body arrived at this drawing's page;
   * `energy` is 0 at rest and rises to 1 while the visitor stirs or scrolls.
   */
  animate?(groups: Matrix4[], time: number, energy: number): void;

  /** Whole-body orientation. Left at zero if omitted (the shape faces the lens). */
  tilt?(time: number, out: Euler, energy: number): void;

  /** Multiplier on the lens aperture, for shapes that want more or less depth of field. */
  aperture?: number;

  /**
   * Where the point rests, in body space, before its group's matrix. `null`
   * means this drawing has no point (its grains are still written, and the
   * body draws them at zero strength). Defaults to the centre.
   */
  bead?: Vec3 | null;

  /**
   * The drawing's lines pass in front of its point. The point is drawn last
   * and so over everything, which is right for a drawing that never puts a
   * line between the point and the lens. Where a part swings round in front
   * of it (the armillary's rings), set this: the line grains that are nearer
   * the lens than the point are then drawn after it, and cover it as a solid
   * thing would.
   */
  overPoint?: boolean;

  /**
   * The share of line grains drawn on the bone page when the body's radius is
   * 300 CSS px and the population is 262,144. The body scales it with the
   * drawing's area on screen and with the population, so the stippling keeps
   * the same density of ink at any size. Defaults to 0.08.
   */
  paper?: number;
}

/** A small deterministic generator, private to the writer, so the point is grain-for-grain the same in every shape. */
function pointRand(): () => number {
  let a = 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How finely the line grains are sorted by rank. */
const BUCKETS = 4096;

/**
 * Writes particles into a shape and keeps count, so a sampler can spend a
 * budget feature by feature and hand whatever is left to the dust.
 *
 * Grains may be written in any order; `finish()` puts them in the fixed layout
 * described at the top of this file.
 */
export class ShapeWriter {
  private readonly data: Float32Array;
  private readonly ranks: Float32Array;
  private readonly strata: Uint8Array;
  private readonly out: Float32Array;
  private readonly points: number;
  private cursor = 0;
  private beadDone = false;

  constructor(readonly count: number) {
    this.points = pointCount(count);
    const budget = count - this.points;
    this.data = new Float32Array(budget * 4);
    this.ranks = new Float32Array(budget);
    this.strata = new Uint8Array(budget);
    this.out = new Float32Array(count * 4);
  }

  /** Grains the drawing has to spend: everything but the point. */
  get budget(): number {
    return this.count - this.points;
  }

  /** Grains of the budget not yet written. */
  get remaining(): number {
    return this.budget - this.cursor;
  }

  get written(): number {
    return this.cursor;
  }

  /** A share of the budget, as a whole number of grains. */
  share(fraction: number): number {
    return Math.max(0, Math.floor(this.budget * fraction));
  }

  /**
   * The point. Call once, before anything else.
   *
   * A solid ball. Grain k sits at the same offset (times the radius) in every
   * shape, so the point crosses from one drawing to the next without
   * shuffling.
   *
   * `bold` (the default) draws it at 1.6 times `radius`: in a drawing of
   * hairlines the point has to be the heaviest thing on the page. The mark
   * passes false, because there the point is part of the artwork and keeps
   * the artwork's size. (It used to be a ball with a thin shell round it. On
   * the page the shell printed as a solid disc at the larger size, and with
   * few grains as ragged specks, so the larger size is now simply the ball.)
   */
  bead(centre: Vec3, radius: number, bold = true): void {
    const rand = pointRand();
    const n = this.points;
    const size = bold ? radius * 1.6 : radius;
    for (let k = 0; k < n; k += 1) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      // Drawn and not used, so every grain keeps the offset it has always had.
      rand();
      const depth = rand();
      const r = size * Math.cbrt(depth);
      const s = Math.sqrt(1 - u * u);
      const o = k * 4;
      this.out[o] = centre[0] + Math.cos(phi) * s * r;
      this.out[o + 1] = centre[1] + Math.sin(phi) * s * r;
      this.out[o + 2] = centre[2] + u * r;
      this.out[o + 3] = POINT_GROUP + 0.125;
    }
    this.beadDone = true;
  }

  /**
   * One grain. Returns false once the budget is spent; further writes are
   * dropped.
   *
   * `rank` (0..1) orders line grains for the page: within one primitive pass
   * `(i + rand()) / n` for grain i of n, placed by a low-discrepancy sequence,
   * so that any leading share of the primitive is evenly spread along it. The
   * helpers in `stipple.ts` do this. Left out, the grain gets a scattered rank
   * (it is thinned at random).
   */
  put(x: number, y: number, z: number, group = 0, accent = false, stratum: Stratum = LINE, rank = -1): boolean {
    if (this.cursor >= this.budget) return false;
    const i = this.cursor;
    const o = i * 4;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = z;
    this.data[o + 3] = Math.min(group, POINT_GROUP - 1) + 0.25 * stratum + (accent ? 0.125 : 0);
    this.strata[i] = stratum;
    // 0.618...: the golden ratio's fractional part, the most evenly scattering multiplier there is.
    this.ranks[i] = rank >= 0 ? Math.min(rank, 0.999999) : (i * 0.6180339887498949) % 1;
    this.cursor += 1;
    return true;
  }

  /** Lay the grains out in their fixed order and hand the shape over. */
  finish(): ShapeSample {
    if (!this.beadDone) this.bead([0, 0, 0], 0.035);

    // Whatever a sampler failed to spend becomes dust on a wide shell, so the
    // population is always exactly `count`.
    const pad = pointRand();
    while (this.cursor < this.budget) {
      const u = pad() * 2 - 1;
      const phi = pad() * Math.PI * 2;
      const r = 0.9 + pad() * 0.4;
      const s = Math.sqrt(1 - u * u);
      this.put(Math.cos(phi) * s * r, Math.sin(phi) * s * r, u * r * 0.6, 0, false, DUST);
    }

    const n = this.cursor;
    const { data, ranks, strata, out } = this;

    // Counting sort of the line grains by rank; the halo and the dust follow
    // in the order they were written.
    const starts = new Uint32Array(BUCKETS + 1);
    let line = 0;
    for (let i = 0; i < n; i += 1) {
      if (strata[i] === LINE) {
        starts[Math.floor(ranks[i] * BUCKETS) + 1] += 1;
        line += 1;
      }
    }
    for (let b = 0; b < BUCKETS; b += 1) starts[b + 1] += starts[b];

    let halo = this.points + line;
    let dust = halo;
    for (let i = 0; i < n; i += 1) if (strata[i] === HALO) dust += 1;

    for (let i = 0; i < n; i += 1) {
      let slot: number;
      if (strata[i] === LINE) {
        const b = Math.floor(ranks[i] * BUCKETS);
        slot = this.points + starts[b];
        starts[b] += 1;
      } else if (strata[i] === HALO) {
        slot = halo;
        halo += 1;
      } else {
        slot = dust;
        dust += 1;
      }
      const from = i * 4;
      const to = slot * 4;
      out[to] = data[from];
      out[to + 1] = data[from + 1];
      out[to + 2] = data[from + 2];
      out[to + 3] = data[from + 3];
    }

    return { array: out, line };
  }
}
