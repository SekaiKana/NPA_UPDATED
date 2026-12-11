import { mulberry32, type Rand } from './prng';
import { arc, curve, line, soft } from './stipple';
import { DUST, POINT_GROUP, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * Short cycles that advance: a coil on an axis.
 *
 *   group 0  the axis and its arrowhead, which stand still
 *   group 1  the coil and the collars on it, which turn about the axis
 *   group 7  the point: the end of the coil, where the work now is
 *
 * The step this is drawn for says the software is built in short cycles and
 * tested before each release. So the drawing is one wire wound four times
 * round a straight axis and partway into a fifth turn. Every turn is the same
 * size, because the cycles are short and even. Where each turn closes there is
 * a small collar threaded on the wire, at the same place on every turn: a
 * release. The wire stops at the point, partway round the turn in hand, and
 * the axis runs on past it to an arrowhead, which is where the work is going.
 *
 * The body lies along a diagonal and is turned so the forward end is the far
 * one. Seen that way the turns are overlapping loops going into the depth,
 * not a wave on a line.
 *
 * Only the coil moves. It turns slowly about its own axis, always the same
 * way, and a turning coil reads as a thread running forward. The point rides
 * round with it.
 */
const RADIUS = 0.38;
/** How far one turn advances along the axis. */
const PITCH = 0.28;
const TURNS = 4.4;
/** Where the coil starts on the axis. The axis is the body's x. */
const START = -0.8;
/** The angle the coil starts at, which is the angle every collar sits at. */
const PHASE = -0.3;

const AXIS_FROM = -0.98;
const AXIS_TO = 0.99;
/** The arrowhead: four barbs, so it is a head from any side. */
const BARB = 0.13;
const BARB_SPREAD = 0.055;

const COLLAR_RADIUS = 0.05;
/** One collar where each full turn closes. */
const COLLARS = [1, 2, 3, 4] as const;

const TAU = Math.PI * 2;

/** How many turns the wire takes to come out from the axis to its full radius. */
const LEAD = 0.75;

/** The coil at `turn` turns from its start. It leaves the axis there, so the first thing drawn is a beginning, not a cut end. */
function coil(turn: number): Vec3 {
  const a = PHASE + turn * TAU;
  const k = Math.min(1, turn / LEAD);
  const r = RADIUS * k * k * (3 - 2 * k);
  return [START + PITCH * turn, Math.cos(a) * r, Math.sin(a) * r];
}

const POINT = coil(TURNS);

/** The length of wire in one turn. */
const TURN_LENGTH = Math.hypot(TAU * RADIUS, PITCH);
const COIL_LENGTH = TURN_LENGTH * TURNS;
const AXIS_LENGTH = AXIS_TO - AXIS_FROM;
const HEAD_LENGTH = 4 * Math.hypot(BARB, BARB_SPREAD);
const COLLAR_LENGTH = TAU * COLLAR_RADIUS;

/** How closely each part is set, relative to the coil: the axis is the lightest line, a collar a small dense mark. */
const AXIS_WEIGHT = 0.55;
const HEAD_WEIGHT = 1.6;
const COLLAR_WEIGHT = 2.6;

const WEIGHTED =
  COIL_LENGTH +
  AXIS_LENGTH * AXIS_WEIGHT +
  HEAD_LENGTH * HEAD_WEIGHT +
  COLLARS.length * COLLAR_LENGTH * COLLAR_WEIGHT;
const DRAWN = COIL_LENGTH + AXIS_LENGTH + HEAD_LENGTH + COLLARS.length * COLLAR_LENGTH;

/** Shares of the budget: the drawing, its glow on ink, and what is left as dust. */
const LINE_SHARE = 0.76;
const COIL_GLOW = 0.13;
const COLLAR_GLOW = 0.04;
const AXIS_GLOW = 0.03;

/** A bell with no tails, for the dust. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

/** The ring a collar is: round the wire, in the plane the wire passes through squarely. */
function collar(turn: number): { centre: Vec3; u: Vec3; v: Vec3 } {
  const a = PHASE + turn * TAU;
  const u: Vec3 = [0, Math.cos(a), Math.sin(a)];
  // The wire's direction here, then the third axis square to both.
  const rise = PITCH / TAU;
  const span = Math.hypot(rise, RADIUS);
  const t: Vec3 = [rise / span, (-Math.sin(a) * RADIUS) / span, (Math.cos(a) * RADIUS) / span];
  const v: Vec3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
  return { centre: coil(turn), u, v };
}

function barbs(): Array<[Vec3, Vec3]> {
  const tip: Vec3 = [AXIS_TO, 0, 0];
  const back = AXIS_TO - BARB;
  return [
    [tip, [back, BARB_SPREAD, 0]],
    [tip, [back, -BARB_SPREAD, 0]],
    [tip, [back, 0, BARB_SPREAD]],
    [tip, [back, 0, -BARB_SPREAD]],
  ];
}

function sampleCycles(count: number): ShapeSample {
  const rand = mulberry32(204);
  const w = new ShapeWriter(count);
  w.bead(POINT, 0.035);

  // The drawing, each part by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  curve(w, rand, Math.floor(perUnit * COIL_LENGTH), (t) => coil(t * TURNS), { group: 1 });
  for (const turn of COLLARS) {
    arc(w, rand, Math.floor(perUnit * COLLAR_LENGTH * COLLAR_WEIGHT), {
      ...collar(turn),
      radius: COLLAR_RADIUS,
      group: 1,
    });
  }
  line(w, rand, Math.floor(perUnit * AXIS_LENGTH * AXIS_WEIGHT), [AXIS_FROM, 0, 0], [AXIS_TO, 0, 0]);
  const barb = Math.floor((perUnit * HEAD_LENGTH * HEAD_WEIGHT) / 4);
  for (const [a, b] of barbs()) line(w, rand, barb, a, b);

  // The same again, soft, for the light: the wire glows, the collars a little more, the axis hardly.
  curve(w, rand, w.share(COIL_GLOW), (t) => coil(t * TURNS), soft({ group: 1 }, 0.022));
  const collarGlow = Math.floor(w.share(COLLAR_GLOW) / COLLARS.length);
  for (const turn of COLLARS) {
    arc(w, rand, collarGlow, { ...collar(turn), radius: COLLAR_RADIUS, ...soft({ group: 1 }, 0.016) });
  }
  const axisGlow = w.share(AXIS_GLOW);
  line(w, rand, Math.floor(axisGlow * 0.7), [AXIS_FROM, 0, 0], [AXIS_TO, 0, 0], soft({}, 0.02));
  for (const [a, b] of barbs()) line(w, rand, Math.floor((axisGlow * 0.3) / 4), a, b, soft({}, 0.014));

  // What is left hangs loose along the axis, thinning outward with no edge to it.
  while (w.remaining > 0) {
    w.put(loose(rand, 0.6), loose(rand, 0.34), loose(rand, 0.34), 0, false, DUST);
  }

  return w.finish();
}

/** Radians a second the coil turns: a full turn in a little under a minute. */
const TURNING = 0.12;

export const cycles: ShapeDef = {
  key: 'cycles',
  sample: sampleCycles,
  bead: POINT,
  // House rule: the hairline's length at 300 px over 2.4 px a dot, against the line grains at the full population.
  // Then a fifth more by eye: the turns cross one another, and set any lighter the wire is lost at the crossings.
  paper: ((DRAWN * 300) / 2.4 / (LINE_SHARE * (262144 - pointCount(262144)))) * 1.2,
  animate(groups, time) {
    // Turned this way the thread runs toward the arrowhead. It never turns back.
    groups[1].makeRotationX(-time * TURNING);
    groups[POINT_GROUP].copy(groups[1]);
  },
  tilt(time, out, energy = 0) {
    // Along a rising diagonal, the forward end the far one, with a slow sway that is a little wider when stirred.
    out.set(0.16, 0.45 + Math.sin(time * 0.13) * (0.04 + 0.05 * energy), 0.4);
  },
  // Fine wire at several depths: enough depth of field to tell the near turns from the far, no more.
  aperture: 0.55,
};
