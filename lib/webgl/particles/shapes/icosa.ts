import { mulberry32 } from './prng';
import { arc, ball, dust, line, soft } from './stipple';
import { ShapeWriter, type ShapeDef, type ShapeSample, type Vec3 } from './types';

/**
 * A solid on a turntable, for the row about interactive 3D.
 *
 *   group 0  a little dust, for depth
 *   group 1  the solid: an icosahedron, its thirty edges and twelve corners
 *   group 2  the turntable: one ring round it, with an arrowhead
 *   group 7  the point, on one corner of the solid, turning with it
 *
 * The plainest picture of the subject there is: a three-dimensional thing that
 * can be turned. An icosahedron and not a cube, because the cube is already
 * the drawing for prototypes, and because twenty faces keep changing as it
 * turns where six would repeat. It is set a little askew on its axis so no
 * face ever comes round square to the lens. The ring is what a visitor's hand
 * would be on; the arrowhead says which way it is going.
 *
 * (This row first drew the firm's mark, and then the clump of lettered balls
 * the home page used to open on. Neither was a picture of the row.)
 */
const RADIUS = 0.6;
const RING = 0.92;
/** Where on the ring the arrowhead sits, in degrees from +x toward the viewer. */
const ARROW_AT = 52;

const PHI = (1 + Math.sqrt(5)) / 2;
const RAW: Vec3[] = [
  [0, 1, PHI],
  [0, -1, PHI],
  [0, 1, -PHI],
  [0, -1, -PHI],
  [1, PHI, 0],
  [-1, PHI, 0],
  [1, -PHI, 0],
  [-1, -PHI, 0],
  [PHI, 0, 1],
  [-PHI, 0, 1],
  [PHI, 0, -1],
  [-PHI, 0, -1],
];

/* Askew: tipped about x and then about z, so the axis it turns on passes
   through no corner and no face. */
const TIP_X = 0.36;
const TIP_Z = 0.21;

function corner([x, y, z]: Vec3): Vec3 {
  const scale = RADIUS / Math.hypot(1, PHI);
  const y1 = y * Math.cos(TIP_X) - z * Math.sin(TIP_X);
  const z1 = y * Math.sin(TIP_X) + z * Math.cos(TIP_X);
  const x2 = x * Math.cos(TIP_Z) - y1 * Math.sin(TIP_Z);
  const y2 = x * Math.sin(TIP_Z) + y1 * Math.cos(TIP_Z);
  return [x2 * scale, y2 * scale, z1 * scale];
}

const CORNERS = RAW.map(corner);

/* Two corners share an edge when they are the solid's shortest distance
   apart, which in these coordinates is exactly 2. */
const EDGES: Array<[number, number]> = [];
for (let i = 0; i < RAW.length; i += 1) {
  for (let j = i + 1; j < RAW.length; j += 1) {
    const d = Math.hypot(RAW[i][0] - RAW[j][0], RAW[i][1] - RAW[j][1], RAW[i][2] - RAW[j][2]);
    if (Math.abs(d - 2) < 1e-6) EDGES.push([i, j]);
  }
}

/** The corner the point sits on: the one that starts nearest the viewer, upper right. */
const POINT_AT = CORNERS[8];

function sampleIcosa(count: number): ShapeSample {
  const rand = mulberry32(61);
  const w = new ShapeWriter(count);
  w.bead(POINT_AT, 0.035);

  const solid = { group: 1 };
  const table = { group: 2 };

  // Thirty edges of one length, so they share their grains equally.
  const perEdge = Math.floor(w.share(0.6) / EDGES.length);
  const perGlow = Math.floor(w.share(0.14) / EDGES.length);
  for (const [i, j] of EDGES) {
    line(w, rand, perEdge, CORNERS[i], CORNERS[j], solid);
    line(w, rand, perGlow, CORNERS[i], CORNERS[j], soft(solid, 0.018));
  }

  // A dot at every corner but the point's own, so the solid reads as built of joints.
  const perCorner = Math.floor(w.share(0.06) / (CORNERS.length - 1));
  CORNERS.forEach((at, i) => {
    if (i !== 8) ball(w, rand, perCorner, at, 0.02, solid);
  });

  // The turntable: a ring lying flat under the lens' eye line, and its arrowhead.
  arc(w, rand, w.share(0.1), { radius: RING, u: [1, 0, 0], v: [0, 0, 1], ...table });
  arc(w, rand, w.share(0.03), { radius: RING, u: [1, 0, 0], v: [0, 0, 1], ...soft(table, 0.018) });
  const a = (ARROW_AT * Math.PI) / 180;
  const tip: Vec3 = [Math.cos(a) * RING, 0, Math.sin(a) * RING];
  /* The solid turns the way that takes +x toward the viewer's side of the
     ring and round, which along the ring is toward smaller angles. The barbs
     trail behind the tip. */
  const back: Vec3 = [-Math.sin(a) * 0.085, 0, Math.cos(a) * 0.085];
  const out: Vec3 = [Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04];
  const barb = Math.floor(w.share(0.012));
  line(w, rand, barb, tip, [tip[0] + back[0] + out[0], 0, tip[2] + back[2] + out[2]], table);
  line(w, rand, barb, tip, [tip[0] + back[0] - out[0], 0, tip[2] + back[2] - out[2]], table);

  dust(w, rand, w.remaining, { radius: 1.05, inner: 0.3, flatten: 0.6 });
  return w.finish();
}

export const icosa: ShapeDef = {
  key: 'icosa',
  sample: sampleIcosa,
  bead: POINT_AT,
  paper: 0.026,
  aperture: 0.6,
  animate(groups, time) {
    /* One steady turn about the upright axis, once in about twenty seconds,
       always the same way. The point is on a corner, so it gets the same turn. */
    const turn = time * 0.31;
    groups[1].makeRotationY(turn);
    groups[7].makeRotationY(turn);
  },
  tilt(_time, out, energy = 0) {
    // Seen from a little above, so the ring is an ellipse and the solid has a top.
    // Stirred, it leans a little further toward the lens.
    out.set(0.36 + 0.1 * energy, -0.18, 0);
  },
};
