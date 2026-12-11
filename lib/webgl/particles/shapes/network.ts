import { mulberry32, type Rand } from './prng';
import { arc, line, soft } from './stipple';
import { DUST, pointCount, ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * A small network, seen three-quarters on.
 *
 *   group 0  everything; the drawing turns as one piece
 *   group 7  the point: the last node, where it all arrives
 *
 * Three planes of nodes, five, then seven, then three, standing side by side
 * along the body like the layers of a small network. In each plane the nodes
 * go down in a column that steps alternately toward the viewer and away, so
 * that turned a little a layer opens into a plane instead of closing into a
 * line. Wires run between neighbouring planes only, and the middle node of
 * the last plane is the point.
 *
 * A node is an open ring, not a dot: the point is then the one solid thing in
 * the drawing, and the eye goes to it first. Each ring is set to face the
 * viewer in the view the drawing is weighed for, the way circles are drawn on
 * an axonometric diagram.
 *
 * Not every node is wired to every node of the next plane. Drawn in full the
 * fifty-six wires close into a mesh, so a node reaches only the nodes at
 * about its own height (the table below). That leaves out the long
 * diagonals and keeps thirty-four wires; the point alone is reached by all
 * seven nodes before it.
 *
 * The nodes are placed by hand, a little off a regular spacing: enough that,
 * in the views the body is shown in, a wire does not run through a ring it
 * does not belong to and two wires rarely fall on one line.
 */
const PLANES = [-0.62, 0, 0.62] as const;

/** Each plane's nodes from the top down, as [height, depth]. */
const NODES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0.6, 0.14], [0.22, -0.14], [0.04, 0.15], [-0.26, -0.15], [-0.6, 0.16]],
  [[0.77, -0.14], [0.5, 0.14], [0.19, -0.15], [0.04, 0.15], [-0.19, -0.15], [-0.44, 0.15], [-0.77, -0.14]],
  [[0.39, -0.18], [0, 0.21], [-0.41, -0.15]],
];

/** For each node of the first two planes, the first and last node of the next plane it is wired to: 34 wires. */
const REACH: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0, 2], [0, 3], [1, 5], [3, 6], [4, 6]],
  [[0, 1], [0, 1], [0, 1], [0, 2], [1, 2], [1, 2], [1, 2]],
];

const NODE_RADIUS = 0.04;
const POINT_RADIUS = 0.03;
/** A wire stops this far short of a ring, and of the faint ring round the point. */
const CLEAR = 0.012;

const at = (plane: number, node: number): Vec3 => [PLANES[plane], NODES[plane][node][0], NODES[plane][node][1]];
/** The output: the middle node of the last plane. */
const isOutput = (plane: number, node: number) => plane === 2 && node === 1;
const POINT = at(2, 1);

/** The resting tilt: from a little above, the first plane nearest. */
const PITCH = 0.12;
const YAW = 0.26;
/**
 * The view the drawing is weighed for. A slot on the right of a page is seen
 * from its left, which turns the body about a third of a radian further than
 * its own tilt; this is halfway between that and the view along the lens.
 */
const VIEW = YAW + 0.16;
/** The screen's right and up in that view, in body space: the plane a ring is drawn in. */
const RIGHT: Vec3 = [Math.cos(VIEW), 0, Math.sin(VIEW)];
const UP: Vec3 = [Math.sin(PITCH) * Math.sin(VIEW), Math.cos(PITCH), -Math.sin(PITCH) * Math.cos(VIEW)];

/** A bell of the given spread with no tails: dust should thin out, not send a grain across the page. */
const loose = (rand: Rand, spread: number) => (rand() + rand() - 1) * 2.45 * spread;

interface Wire {
  a: Vec3;
  b: Vec3;
  /** Its length as that view sees it. */
  length: number;
}

const along = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * The wiring is worked out once, apart from the sampling, so it is the same
 * network at every population. A wire is weighed by its length on screen, not
 * in space: one that runs mostly into the depth is short on the page, and
 * given grains for its full length it would print as the darkest line there.
 */
function buildWires(): Wire[] {
  const wires: Wire[] = [];
  for (let plane = 0; plane < REACH.length; plane += 1) {
    REACH[plane].forEach(([first, last], node) => {
      for (let next = first; next <= last; next += 1) {
        const from = at(plane, node);
        const to = at(plane + 1, next);
        const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
        // The point is drawn with a faint ring at 1.8 of its radius: a wire stops at that, as it does at a node's.
        const reach = isOutput(plane + 1, next) ? POINT_RADIUS * 1.8 : NODE_RADIUS;
        const a = along(from, to, (NODE_RADIUS + CLEAR) / span);
        const b = along(from, to, 1 - (reach + CLEAR) / span);
        const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const across = d[0] * RIGHT[0] + d[1] * RIGHT[1] + d[2] * RIGHT[2];
        const up = d[0] * UP[0] + d[1] * UP[1] + d[2] * UP[2];
        wires.push({ a, b, length: Math.hypot(across, up) });
      }
    });
  }
  return wires;
}

const WIRES = buildWires();
/** Every node but the point: those are drawn as rings. */
const RINGS: Vec3[] = NODES.flatMap((nodes, plane) =>
  nodes.flatMap((_, node) => (isOutput(plane, node) ? [] : [at(plane, node)]))
);
const RING_LENGTH = 2 * Math.PI * NODE_RADIUS;

/** How closely a ring is set, relative to a wire: a node is a small dense mark, a wire a light one. */
const RING_WEIGHT = 3;

/** Shares of the budget: the drawing, a close halo at the nodes and a fainter one along the wires; what is left is dust. */
const LINE_SHARE = 0.78;
const NODE_GLOW = 0.08;
const WIRE_GLOW = 0.07;
/** How far each halo lies from its line: close round a ring, a loose mist along a wire. */
const NODE_SOFT = 0.02;
const WIRE_SOFT = 0.035;

const WIRE_LENGTH = WIRES.reduce((sum, wire) => sum + wire.length, 0);
/** The length of everything drawn, each line counted at its weight. */
const WEIGHTED = WIRE_LENGTH + RINGS.length * RING_LENGTH * RING_WEIGHT;
/** Line grains along one unit of wire at the full population, which paper shares are quoted for. */
const WIRE_GRAINS = (LINE_SHARE * (262144 - pointCount(262144))) / WEIGHTED;
/** Dots the page sets along one unit of wire when the body's radius is 300 px: one about every 2.3 px. */
const WIRE_DOTS = 130;

function sampleNetwork(count: number): ShapeSample {
  const rand = mulberry32(53);
  const w = new ShapeWriter(count);
  w.bead(POINT, POINT_RADIUS);

  // The drawing: rings and wires, each by its length and its weight.
  const perUnit = w.share(LINE_SHARE) / WEIGHTED;
  for (const centre of RINGS) {
    arc(w, rand, Math.floor(perUnit * RING_LENGTH * RING_WEIGHT), { centre, radius: NODE_RADIUS, u: RIGHT, v: UP });
  }
  for (const wire of WIRES) line(w, rand, Math.floor(perUnit * wire.length), wire.a, wire.b);

  // The close halo, for the light: each node glows a little, the wires hardly at all.
  const nodeGlow = Math.floor(w.share(NODE_GLOW) / RINGS.length);
  for (const centre of RINGS) {
    arc(w, rand, nodeGlow, { centre, radius: NODE_RADIUS, u: RIGHT, v: UP, ...soft({}, NODE_SOFT) });
  }
  const wireGlow = w.share(WIRE_GLOW) / WIRE_LENGTH;
  for (const wire of WIRES) line(w, rand, Math.floor(wireGlow * wire.length), wire.a, wire.b, soft({}, WIRE_SOFT));

  // What is left hangs loose about the middle, a little behind, thinning outward with no edge to it.
  while (w.remaining > 0) {
    w.put(loose(rand, 0.55), loose(rand, 0.55), -0.1 + loose(rand, 0.3), 0, false, DUST);
  }

  return w.finish();
}

export const network: ShapeDef = {
  key: 'network',
  sample: sampleNetwork,
  bead: POINT,
  paper: WIRE_DOTS / WIRE_GRAINS,
  tilt(time, out, energy = 0) {
    // Nothing spins. The drawing sways a few degrees about its upright, slowly, and a little further when stirred.
    out.set(PITCH, YAW + Math.sin(time * 0.14) * (0.06 + 0.05 * energy), 0);
  },
  // Shallow and fine: enough depth of field to tell the near plane from the far one, not enough to fatten the wires.
  aperture: 0.5,
};
