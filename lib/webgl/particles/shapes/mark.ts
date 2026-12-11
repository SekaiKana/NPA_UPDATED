import type { Vector3 } from 'three';
import { gaussian, mulberry32, type Rand } from './prng';
import { DUST, HALO, LINE, ShapeWriter, type ShapeDef, type ShapeSample } from './types';

/**
 * The NPA mark, as three shapes.
 *
 * Measured off the artwork (public/NPA-transparent.png, centre at 686.8, 709.2
 * px) in units of the outer ring's outer radius (582 px): two concentric
 * broken rings of one stroke weight, a diagonal stroke through the centre with
 * a gap in it, and the point the gap is left for. Nothing here is traced from
 * the bitmap at run time, so the drawing needs no image to load and its two
 * tones are exact rather than thresholded.
 *
 * Arcs are [from, to, accent] in degrees, counter-clockwise from +x. `w` is a
 * ribbon's half-width.
 */
const DEG = Math.PI / 180;

export const MARK = {
  /** The stroke runs at exactly 45 degrees; both rings break where it crosses. */
  axis: 45 * DEG,
  outer: { r: 0.949, w: 0.051, arcs: [[53.25, 217.25, 0], [-125.75, 36.5, 0]] },
  inner: { r: 0.689, w: 0.051, arcs: [[56.25, 187.75, 1], [196.25, 214.25, 0], [-122.5, 33, 0]] },
  /** Along the axis, each way from the centre. Its inner ends are concave, on the circle `from`. */
  slash: { from: 0.155, to: 1.417, w: 0.051, cutY: 1.002 },
  dot: 0.075,
} as const;

/** Shapes fit a unit sphere; the mark's stroke runs a little way past its rings. */
const FIT = 1 / 1.3;

/** Roberts' R2 sequence: fills a ribbon evenly in both directions at once. */
const R2A = 0.7548776662466927;
const R2B = 0.5698402909980532;
const frac = (x: number) => x - Math.floor(x);

type Ring = (typeof MARK)['outer'] | (typeof MARK)['inner'];

const arcDegrees = (ring: Ring) => ring.arcs.reduce((sum, [a, b]) => sum + Math.abs(b - a), 0);
const arcLength = (ring: Ring) => arcDegrees(ring) * DEG * ring.r;

/** Where a share `f` (0..1) of a broken ring's drawn length falls: its angle in radians, and whether that arc is the accent. */
function alongRing(ring: Ring, f: number): [number, boolean] {
  let pick = f * arcDegrees(ring);
  for (const arc of ring.arcs) {
    const span = Math.abs(arc[1] - arc[0]);
    if (pick <= span) return [(arc[0] + (pick / span) * (arc[1] - arc[0])) * DEG, arc[2] === 1];
    pick -= span;
  }
  const last = ring.arcs[ring.arcs.length - 1];
  return [last[1] * DEG, last[2] === 1];
}

const AX = Math.cos(MARK.axis);
const AY = Math.sin(MARK.axis);

/** How a feature's grains are shared between the drawing itself, its close halo and loose dust. */
interface Strata {
  line: number;
  halo: number;
  /** Radial and depth spread of the halo, and of the dust, in mark units. */
  haloSpread: [number, number];
  dustSpread: [number, number];
}

interface Style {
  strata: Strata;
  /** Keep the artwork's two tones. Off, everything is one tone and only the point is the accent. */
  tones: boolean;
  /** The stroke thins out past the rings instead of ending in the artwork's level cuts. */
  taper: boolean;
  /**
   * The parts are solid and not paper-thin. The stroke is a round rod, its
   * grains filling a cylinder as deep as the ribbon is wide, and each ring is
   * a hoop with a thickness of its own. Face on they print exactly as the flat
   * ribbons do. Turned, a ring seen edge on is still a ring and not a hair,
   * and the rod has a near end and a far end, with the perspective and the
   * focus that go with them.
   */
  solid: boolean;
}

function ring(w: ShapeWriter, rand: Rand, n: number, def: Ring, group: number, style: Style): void {
  const { strata, tones, solid } = style;
  const nLine = Math.floor(n * strata.line);
  const nHalo = Math.floor(n * strata.halo);
  const nDust = n - nLine - nHalo;

  // The ribbon: hard-edged and evenly filled. Flat, or a hoop a little under
  // half as thick as it is wide.
  const a0 = rand();
  const b0 = rand();
  for (let k = 0; k < nLine; k += 1) {
    const [theta, accent] = alongRing(def, frac(a0 + (k + 1) * R2A));
    const r = def.r + (frac(b0 + (k + 1) * R2B) * 2 - 1) * def.w;
    w.put(
      Math.cos(theta) * r * FIT,
      Math.sin(theta) * r * FIT,
      (solid ? (rand() * 2 - 1) * def.w * 0.45 : gaussian(rand) * 0.003) * FIT,
      group,
      tones && accent,
      LINE,
      (k + rand()) / nLine
    );
  }
  for (let k = 0; k < nHalo + nDust; k += 1) {
    const loose = k >= nHalo;
    const [radial, depth] = loose ? strata.dustSpread : strata.haloSpread;
    const [theta, accent] = alongRing(def, rand());
    const r = def.r + gaussian(rand) * radial;
    w.put(
      Math.cos(theta) * r * FIT,
      Math.sin(theta) * r * FIT,
      gaussian(rand) * depth * FIT,
      group,
      tones && accent && !loose,
      loose ? DUST : HALO
    );
  }
}

function stroke(w: ShapeWriter, rand: Rand, n: number, style: Style): void {
  const { strata, tones, taper, solid } = style;
  const { slash } = MARK;
  const nLine = Math.floor(n * strata.line);
  const nHalo = Math.floor(n * strata.halo);
  const nDust = n - nLine - nHalo;

  const tMin = taper ? slash.from : slash.from * 0.6;
  const tMax = taper ? 1.5 : slash.to;
  const a0 = rand();
  const b0 = rand();
  let placed = 0;
  for (let k = 1; placed < nLine && k < nLine * 40; k += 1) {
    const u = frac(a0 + k * R2A);
    const lower = u < 0.5;
    const t = tMin + (lower ? u * 2 : (u - 0.5) * 2) * (tMax - tMin);
    const off = (frac(b0 + k * R2B) * 2 - 1) * slash.w;
    if (taper) {
      /* Opened into three dimensions the stroke thins out past the rings
         instead of stopping square, so it reads as an axis and not as a bar. */
      const fade = Math.min(1, Math.max(0, (t - 1.02) / 0.48));
      if (rand() < fade * fade * (3 - 2 * fade)) continue;
    }
    const s = lower ? -t : t;
    const x = AX * s - AY * off;
    const y = AY * s + AX * off;
    if (!taper) {
      // The artwork's ends: concave on the circle round the point, cut level outside.
      if (Math.hypot(x, y) < slash.from) continue;
      if (Math.abs(y) > slash.cutY) continue;
    }
    /* A rod is as deep at each point of its width as a circle is: full depth
       along the middle, none at the edges. */
    const z = solid
      ? (rand() * 2 - 1) * Math.sqrt(Math.max(0, slash.w * slash.w - off * off))
      : gaussian(rand) * 0.003;
    w.put(x * FIT, y * FIT, z * FIT, 0, tones && lower, LINE, (placed + rand()) / nLine);
    placed += 1;
  }
  for (let k = 0; k < nHalo + nDust; k += 1) {
    const loose = k >= nHalo;
    const [radial, depth] = loose ? strata.dustSpread : strata.haloSpread;
    const lower = rand() < 0.5;
    const t = slash.from + rand() * ((taper ? 1.25 : slash.to) - slash.from);
    const s = lower ? -t : t;
    const off = gaussian(rand) * radial;
    w.put(
      (AX * s - AY * off) * FIT,
      (AY * s + AX * off) * FIT,
      gaussian(rand) * depth * FIT,
      0,
      tones && lower && !loose,
      loose ? DUST : HALO
    );
  }
}

/* ---------------------------------------------------------------------------
 * The armillary: the mark, with depth.
 *
 *   group 0  the diagonal stroke, a round rod
 *   group 1  outer ring
 *   group 2  inner ring
 *   group 3  a sparse shell of dust, for depth
 *   group 7  the point
 *
 * With every group at identity this is the flat mark, which is how it
 * arrives. Then it is a gyroscope. The stroke is the axle. The outer ring
 * turns on the axle, the inner ring turns on the line across it and is
 * carried round by the outer ring, as gimbals are, and the whole instrument
 * precesses slowly, its axle tracing a small cone. Every turn is in one
 * direction. Each cycle ends on the logo, square to the lens, and holds it
 * for a moment before the gimbals go round again.
 *
 * The artwork's two tones, as in the flat mark below: the longer arc of the
 * inner ring, the lower-left half of the stroke and the point are the accent.
 * For a while only the point was, and the hero's logo read as a logo with its
 * colour taken out; the owner asked for the original colours back (Dec 2026).
 * ------------------------------------------------------------------------ */

const ARMILLARY: Style = {
  strata: { line: 0.72, halo: 0.22, haloSpread: [0.055, 0.045], dustSpread: [0.15, 0.13] },
  tones: true,
  taper: true,
  solid: true,
};

function sampleArmillary(count: number): ShapeSample {
  const rand = mulberry32(7);
  const w = new ShapeWriter(count);
  w.bead([0, 0, 0], MARK.dot * FIT, false);

  const lenOuter = arcLength(MARK.outer);
  const lenInner = arcLength(MARK.inner);
  const lenSlash = 2 * (MARK.slash.to - MARK.slash.from);
  const total = lenOuter + lenInner + lenSlash;
  // All three are ribbons of one weight, so sharing by length is sharing by area.
  // The last fiftieth is the shell of dust below.
  const drawn = w.budget * 0.98;

  ring(w, rand, Math.floor((drawn * lenOuter) / total), MARK.outer, 1, ARMILLARY);
  ring(w, rand, Math.floor((drawn * lenInner) / total), MARK.inner, 2, ARMILLARY);
  stroke(w, rand, Math.floor((drawn * lenSlash) / total), ARMILLARY);

  while (w.remaining > 0) {
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const r = (1.1 + rand() * 0.7) * FIT;
    const s = Math.sqrt(1 - u * u);
    w.put(Math.cos(phi) * s * r, Math.sin(phi) * s * r, u * r * 0.7, 3, false, DUST);
  }

  return w.finish();
}

/* `Matrix4.makeRotationAxis` only reads x, y and z. Plain objects keep this
   module free of three at run time, which matters because samplers are also
   loaded in a worker. */
const STROKE_AXIS = { x: AX, y: AY, z: 0 } as unknown as Vector3;
const CROSS_AXIS = { x: -AY, y: AX, z: 0 } as unknown as Vector3;
const UP = { x: 0, y: 1, z: 0 } as unknown as Vector3;

/* The gyroscope's cycle. The gimbals go round and come back to the logo in
   CYCLE seconds, the logo is held still for HOLD, and they go again. FIRST is
   how long the logo is held when the drawing first arrives.

   On a phone that first hold is a second and a half shorter (the owner's
   call, Dec 2026): the drawing is the first thing on the screen there and a
   thumb is already on its way, so the logo that stood still for two and a
   half seconds was often scrolled past before it had moved. A phone is what
   the rest of the site takes it to be: 720px wide or less, or a touch screen
   no more than 500px high. */
const CYCLE = 18;
const HOLD = 1.2;
const FIRST = 2.5;
const FIRST_ON_PHONE = 1;
const PHONE = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';

/* Asked once and then read, which costs nothing: the list keeps itself up to
   date. There is no window where a sampler runs in a worker or under Node. */
let phone: MediaQueryList | null | undefined;

function first(): number {
  if (phone === undefined) {
    phone = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null;
  }
  return phone?.matches ? FIRST_ON_PHONE : FIRST;
}

/**
 * How far through its turning the instrument is, 0 to 1. It leaves the logo
 * with no speed and settles back into it with none, so the pause is a rest and
 * not a stop, and it stays at 1 (which is the logo again) through the hold.
 */
function progress(time: number): number {
  const t = time - first();
  if (t <= 0) return 0;
  const p = t % (CYCLE + HOLD);
  if (p >= CYCLE) return 1;
  const u = p / CYCLE;
  return u - Math.sin(Math.PI * 2 * u) / (Math.PI * 2);
}

/**
 * 1 while the instrument is the logo (held, or just arrived), falling to 0
 * over the two and a half seconds either side. The precession is scaled by
 * what is left, so at each pause the logo is also square to the lens.
 */
function stillness(time: number): number {
  const t = time - first();
  if (t <= 0) return 1;
  const p = t % (CYCLE + HOLD);
  if (p >= CYCLE) return 1;
  const s = Math.min(1, Math.min(p, CYCLE - p) / 2.5);
  return 1 - s * s * (3 - 2 * s);
}

export const armillary: ShapeDef = {
  key: 'armillary',
  sample: sampleArmillary,
  bead: [0, 0, 0],
  /* Each ring swings round in front of the point once a turn, and the point
     used to show through it as if the ring were behind (the owner's note, Dec
     2026). The near half of a ring now covers the point as it passes. */
  overPoint: true,
  paper: 0.1,
  animate(groups, time) {
    /* A gimbal. The outer ring goes once round the stroke in a cycle, and the
       inner ring twice round the line across it, measured from the outer ring,
       which carries it. Both are whole turns, so the cycle ends on exactly the
       logo, which is then held for a moment before they go again (the owner
       asked for the pause: it lets the logo be read). */
    const go = progress(time) * Math.PI * 2;
    groups[1].makeRotationAxis(STROKE_AXIS, go);
    groups[2].makeRotationAxis(CROSS_AXIS, go * 2).premultiply(groups[1]);
    groups[3].makeRotationAxis(UP, time * 0.04);
  },
  tilt(time, out, energy = 0) {
    /* A slow precession: the axle leans a little off the lens and goes round
       once in 28 seconds, so one end of the stroke and then the other comes
       forward. It comes square to the lens for each pause and as the drawing
       arrives. Stirring it, or scrolling, widens the cone for as long as that
       lasts, the way a spinning top wobbles when it is knocked. */
    const loose = 1 - stillness(time);
    const cone = (0.15 + 0.12 * energy) * loose;
    const round = (time * Math.PI * 2) / 28;
    out.set(-0.05 * loose + cone * Math.sin(round), -0.18 * loose + cone * Math.cos(round), 0);
  },
};

/* ---------------------------------------------------------------------------
 * The flat mark: the logo itself, drawn crisply, facing the lens.
 *
 * Tones follow the artwork: the inner arc from 56.25 to 187.75 degrees, the
 * lower-left half of the stroke and the point are the accent; everything else
 * is the ink (or, on an ink ground, the light).
 * ------------------------------------------------------------------------ */

const FLAT: Strata = { line: 0.9, halo: 0.1, haloSpread: [0.02, 0.02], dustSpread: [0.02, 0.02] };

function sampleFlat(tones: boolean, seed: number): (count: number) => ShapeSample {
  return (count) => {
    const rand = mulberry32(seed);
    const w = new ShapeWriter(count);
    const style: Style = { strata: FLAT, tones, taper: false, solid: false };
    w.bead([0, 0, 0], MARK.dot * FIT, false);

    const { outer, inner, slash } = MARK;
    const areaOuter = arcLength(outer) * outer.w * 2;
    const areaInner = arcLength(inner) * inner.w * 2;
    const areaSlash = 2 * (slash.to - slash.from) * slash.w * 2;
    const areaTotal = areaOuter + areaInner + areaSlash;
    // Shared out by area so the stroke weight reads evenly.
    const drawn = w.budget * 0.96;

    ring(w, rand, Math.floor((drawn * areaOuter) / areaTotal), outer, 0, style);
    ring(w, rand, Math.floor((drawn * areaInner) / areaTotal), inner, 0, style);
    stroke(w, rand, Math.floor((drawn * areaSlash) / areaTotal), style);

    // What is left drifts loose around the drawing.
    while (w.remaining > 0) {
      const phi = rand() * Math.PI * 2;
      const r = (0.2 + rand() * 1.1) * FIT;
      w.put(Math.cos(phi) * r, Math.sin(phi) * r, gaussian(rand) * 0.16 * FIT, 0, false, DUST);
    }

    return w.finish();
  };
}

export const mark: ShapeDef = {
  key: 'mark',
  sample: sampleFlat(true, 11),
  bead: [0, 0, 0],
  paper: 0.08,
  aperture: 0.6,
};

/**
 * The mark without its point: what the site draws where a page is missing.
 * One tone, and the point's grains are written but never shown.
 */
export const hollow: ShapeDef = {
  key: 'hollow',
  sample: sampleFlat(false, 13),
  bead: null,
  paper: 0.08,
  aperture: 0.6,
};
