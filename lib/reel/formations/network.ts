import { label, TRACK, trackedWidth } from '../draw';
import { bezierPoint, clamp, easeInOutSine, progress, rng, smoothstep, TAU } from '../math';
import type { Formation, Layout, Targets } from '../types';
import { sortKey } from './shared';

interface GraphNode {
  x: number;
  y: number;
  layer: number;
  /** Distance along the walnut route at which this node is reached, or -1. */
  onRoute: number;
}

interface GraphEdge {
  a: number;
  b: number;
  p: number[];
  len: number;
  /** Cumulative arc length at 16 samples, for constant-speed travel. */
  arc: Float32Array;
}

interface Path {
  edges: number[];
  len: number;
  phase: number;
}

const ROLE_EDGE = 0;
const ROLE_NODE = 1;
const ROLE_SIGNAL = 2;
const ROLE_DUST = 3;

const SAMPLES = 16;
const scratch = { x: 0, y: 0 };
/** The gap wanted between one point and the next along an edge, px. */
const ALONG = 4.4;
/**
 * How far apart the strands of an edge run, centre to centre, px. Far enough
 * to read as the two walls of a conduit, with the signals and the walnut
 * point's route running down the middle. Closer, the strands knit into a
 * braid, which is heavier and says less.
 */
const ACROSS = 4.6;
/**
 * How far out from a node an edge's strands have closed up into one line, px.
 * Two or three edges arriving at a node as two strands each put half a dozen
 * rows of points within a few px of each other, and they overprinted into a
 * smudge on the node's busy side. One line each, they taper in.
 */
const PINCH = 44;

/**
 * Shot 2: the system that breaks it.
 *
 * Five layers, from the data a business already has to the interfaces its
 * people will use, joined as a signal-flow diagram. The edges are not lines:
 * they are the same points as everything else in the reel, spaced along each
 * curve and travelling it, so the drawing is visibly carrying something. On a
 * full-size frame there are enough points to run each edge as two strands
 * side by side and to fill every node with two counter-turning rings of them,
 * which is where the diagram gets its weight.
 *
 * The walnut point is routed through it by the scroll. Nodes it has passed
 * through take its colour, so by the end of the shot the path a request
 * takes through the architecture is drawn on it.
 */
export class NetworkFormation implements Formation {
  readonly kind = 'shape' as const;
  readonly stiffness = 95;
  readonly damping = 0.74;
  /** The middle of the diagram. */
  readonly focus = { x: 0, y: 0 };

  private L!: Layout;
  private nodes: GraphNode[] = [];
  private edges: GraphEdge[] = [];
  private route: Path = { edges: [], len: 0, phase: 0 };
  private signals: Path[] = [];
  private layerAnchors: { x: number; y: number }[] = [];
  private ringR = 8;
  /** How many strands each edge runs as. */
  private strands = 1;

  private role = new Uint8Array(0);
  private ref = new Int32Array(0);
  private u0 = new Float32Array(0);
  /** Edge points: how far to one side of the curve. Node points: orbit radius, signed by direction. */
  private off = new Float32Array(0);
  private hx = new Float32Array(0);
  private hy = new Float32Array(0);

  layout(L: Layout) {
    this.L = L;
    const { W, H, N, portrait, pad, unit } = L;
    const random = rng(29);

    /* Beside the caption, not above it: the diagram starts just clear of the
       caption's column and runs most of the frame's height. With no caption
       to stand beside, it takes the width. */
    const x0 = portrait ? pad * 1.6 : L.bare ? pad * 2.4 : W * 0.38;
    const x1 = portrait ? W - pad * 1.6 : W - pad * 2.4;
    const y0 = portrait ? H * 0.15 : H * 0.19;
    const y1 = portrait ? L.band.bottom - 12 : H * 0.87;
    const counts = [6, 4, 5, 3, 4];
    this.ringR = clamp(Math.min(W, H) * 0.018, 8 * unit, 15);
    this.focus.x = (x0 + x1) / 2;
    this.focus.y = (y0 + y1) / 2;

    /* ---- Nodes ---- */
    this.nodes = [];
    this.layerAnchors = [];
    counts.forEach((count, k) => {
      const main = portrait ? y0 + ((y1 - y0) * k) / 4 : x0 + ((x1 - x0) * k) / 4;
      const c0 = portrait ? x0 : y0;
      const c1 = portrait ? x1 : y1;
      const gap = (c1 - c0) / count;
      for (let j = 0; j < count; j += 1) {
        const cross = c0 + gap * (j + 0.5) + (random() - 0.5) * gap * 0.24;
        this.nodes.push(
          portrait
            ? { x: cross, y: main, layer: k, onRoute: -1 }
            : { x: main, y: cross, layer: k, onRoute: -1 }
        );
      }
      this.layerAnchors.push(portrait ? { x: x0, y: main } : { x: main, y: y0 });
    });

    /* ---- Edges: each node feeds its nearest one or two in the next layer ---- */
    const cross = (n: GraphNode) => (portrait ? n.x : n.y);
    const inLayer = (k: number) =>
      this.nodes.map((n, i) => ({ n, i })).filter((e) => e.n.layer === k);
    const pairs = new Set<string>();
    const link = (a: number, b: number) => pairs.add(`${a}>${b}`);

    for (let k = 0; k < 4; k += 1) {
      const here = inLayer(k);
      const there = inLayer(k + 1);
      for (const { n, i } of here) {
        const ranked = [...there].sort(
          (p, q) => Math.abs(cross(p.n) - cross(n)) - Math.abs(cross(q.n) - cross(n))
        );
        link(i, ranked[0].i);
        if (ranked[1] && random() < 0.55) link(i, ranked[1].i);
      }
      for (const { n, i } of there) {
        const fed = [...pairs].some((p) => p.endsWith(`>${i}`));
        if (!fed) {
          const nearest = [...here].sort(
            (p, q) => Math.abs(cross(p.n) - cross(n)) - Math.abs(cross(q.n) - cross(n))
          )[0];
          link(nearest.i, i);
        }
      }
    }

    this.edges = [...pairs].map((key) => {
      const [a, b] = key.split('>').map(Number);
      const A = this.nodes[a];
      const B = this.nodes[b];
      const p = portrait
        ? [A.x, A.y, A.x, A.y + (B.y - A.y) * 0.5, B.x, B.y - (B.y - A.y) * 0.5, B.x, B.y]
        : [A.x, A.y, A.x + (B.x - A.x) * 0.5, A.y, B.x - (B.x - A.x) * 0.5, B.y, B.x, B.y];
      const arc = new Float32Array(SAMPLES + 1);
      let len = 0;
      let px = p[0];
      let py = p[1];
      for (let s = 1; s <= SAMPLES; s += 1) {
        bezierPoint(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], s / SAMPLES, scratch);
        len += Math.hypot(scratch.x - px, scratch.y - py);
        arc[s] = len;
        px = scratch.x;
        py = scratch.y;
      }
      return { a, b, p, len, arc };
    });

    /* ---- Routes: the walnut point's, through the middle, and a few signals ---- */
    const centre = portrait ? (x0 + x1) / 2 : (y0 + y1) / 2;
    const walk = (start: number, pick: (options: number[]) => number): Path => {
      const edges: number[] = [];
      let at = start;
      let len = 0;
      for (let guard = 0; guard < 6; guard += 1) {
        const options = this.edges.map((e, i) => (e.a === at ? i : -1)).filter((i) => i >= 0);
        if (options.length === 0) break;
        const e = pick(options);
        edges.push(e);
        len += this.edges[e].len;
        at = this.edges[e].b;
      }
      return { edges, len, phase: random() };
    };

    const firstLayer = inLayer(0);
    const startNode = [...firstLayer].sort(
      (p, q) => Math.abs(cross(p.n) - centre) - Math.abs(cross(q.n) - centre)
    )[0].i;
    this.route = walk(startNode, (options) =>
      options.sort(
        (p, q) =>
          Math.abs(cross(this.nodes[this.edges[p].b]) - centre) -
          Math.abs(cross(this.nodes[this.edges[q].b]) - centre)
      )[0]
    );
    for (const n of this.nodes) n.onRoute = -1;
    this.nodes[startNode].onRoute = 0;
    let acc = 0;
    for (const e of this.route.edges) {
      acc += this.edges[e].len;
      this.nodes[this.edges[e].b].onRoute = acc;
    }

    this.signals = Array.from({ length: 6 }, () => {
      const start = firstLayer[Math.floor(random() * firstLayer.length)].i;
      return walk(start, (options) => options[Math.floor(random() * options.length)]);
    });

    /* ---- Slots ---- */
    type Slot = { role: number; ref: number; u0: number; off: number; x: number; y: number };
    const slots: Slot[] = [];
    /* A node holds about an eighth of the population between them: one ring
       of a few points on a small frame, two rings turning against each other
       once there are enough to fill them. */
    const nodeOrbit = Math.round(clamp(((N - 1) * 0.13) / this.nodes.length, 5, 24));
    const inner = nodeOrbit >= 14 ? Math.round(nodeOrbit * 0.37) : 0;
    const dustCount = Math.floor(N * 0.1);
    const fixed = this.nodes.length * nodeOrbit + this.signals.length + dustCount;
    const edgeBudget = Math.max(0, N - 1 - fixed);
    const totalLen = this.edges.reduce((sum, e) => sum + e.len, 0);
    /* Edges take everything that is left. Rather than crowd one line until
       its points touch, a well-stocked frame runs each edge as two or three
       strands, staggered so the points interleave. */
    const strands = Math.round(clamp((edgeBudget * ALONG) / Math.max(1, totalLen), 1, 3));
    this.strands = strands;
    const spacing = Math.max(3.2, (totalLen * strands) / Math.max(1, edgeBudget));

    this.edges.forEach((e, ei) => {
      const count = Math.max(2, Math.floor(e.len / spacing));
      for (let k = 0; k < strands; k += 1) {
        const off = (k - (strands - 1) / 2) * ACROSS;
        for (let j = 0; j < count; j += 1) {
          const u = (j + 0.5 + k / strands) / count;
          this.edgePoint(ei, u % 1, scratch);
          slots.push({ role: ROLE_EDGE, ref: ei, u0: u % 1, off, x: scratch.x, y: scratch.y });
        }
      }
    });
    this.nodes.forEach((n, ni) => {
      const dir = ni % 2 ? 1 : -1;
      for (let j = 0; j < nodeOrbit; j += 1) {
        const onInner = j < inner;
        const ring = onInner ? inner : nodeOrbit - inner;
        const k = onInner ? j : j - inner;
        const radius = this.ringR * (inner === 0 ? 0.52 : onInner ? 0.4 : 0.74);
        slots.push({
          role: ROLE_NODE,
          ref: ni,
          u0: (k / ring) * TAU,
          off: radius * (onInner ? -dir : dir),
          x: n.x,
          y: n.y,
        });
      }
    });
    this.signals.forEach((sig, si) => {
      const n = this.nodes[this.edges[sig.edges[0]].a];
      slots.push({ role: ROLE_SIGNAL, ref: si, u0: sig.phase, off: 0, x: n.x, y: n.y });
    });
    /* Anything left over settles as a faint field of dust behind the
       diagram, and only behind it. Spread over the whole frame it lay across
       the empty column beside the caption, where it read as dirt on the
       paper. */
    while (slots.length < N - 1) {
      const x = x0 + random() * (x1 - x0);
      const y = y0 + random() * (y1 - y0);
      slots.push({ role: ROLE_DUST, ref: 0, u0: random() * TAU, off: 0, x, y });
    }
    slots.length = N - 1;
    slots.sort((p, q) => sortKey(p.x, p.y, portrait) - sortKey(q.x, q.y, portrait));

    this.role = new Uint8Array(N);
    this.ref = new Int32Array(N);
    this.u0 = new Float32Array(N);
    this.off = new Float32Array(N);
    this.hx = new Float32Array(N);
    this.hy = new Float32Array(N);
    slots.forEach((slot, k) => {
      const i = k + 1;
      this.role[i] = slot.role;
      this.ref[i] = slot.ref;
      this.u0[i] = slot.u0;
      this.off[i] = slot.off;
      this.hx[i] = slot.x;
      this.hy[i] = slot.y;
    });
  }

  /**
   * A point on an edge at arc-length fraction `u`, so travel is constant-speed.
   * `side` moves it that many px off the curve, square to it, which is how an
   * edge's strands run beside each other.
   */
  private edgePoint(ei: number, u: number, out: { x: number; y: number }, side = 0) {
    const e = this.edges[ei];
    const target = u * e.len;
    let s = 1;
    while (s < SAMPLES && e.arc[s] < target) s += 1;
    const a0 = e.arc[s - 1];
    const a1 = e.arc[s];
    const f = a1 > a0 ? (target - a0) / (a1 - a0) : 0;
    const p = e.p;
    const t = (s - 1 + f) / SAMPLES;
    bezierPoint(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], t, out);
    if (side !== 0) {
      // The curve's direction here, from the derivative of the same bezier.
      const m = 1 - t;
      const a = 3 * m * m;
      const b = 6 * m * t;
      const c = 3 * t * t;
      const dx = a * (p[2] - p[0]) + b * (p[4] - p[2]) + c * (p[6] - p[4]);
      const dy = a * (p[3] - p[1]) + b * (p[5] - p[3]) + c * (p[7] - p[5]);
      const d = Math.hypot(dx, dy) || 1;
      out.x -= (dy / d) * side;
      out.y += (dx / d) * side;
    }
    return out;
  }

  /** A point `d` px along a path of edges. */
  private pathPoint(path: Path, d: number, out: { x: number; y: number }) {
    let rest = clamp(d, 0, path.len);
    for (const ei of path.edges) {
      const len = this.edges[ei].len;
      if (rest <= len) return this.edgePoint(ei, rest / len, out);
      rest -= len;
    }
    const last = path.edges[path.edges.length - 1];
    return this.edgePoint(last, 1, out);
  }

  private routeDistance(s: number) {
    return easeInOutSine(progress(0.1, 0.84, s)) * this.route.len;
  }

  targets(s: number, t: number, out: Targets) {
    const { N } = this.L;
    const edgeSpeed = 18;
    const signalSpeed = 92;
    const gap = 220;
    const fade = this.ringR + 4;

    for (let i = 1; i < N; i += 1) {
      const ref = this.ref[i];
      switch (this.role[i]) {
        case ROLE_EDGE: {
          const e = this.edges[ref];
          const u = (this.u0[i] + (t * edgeSpeed) / e.len) % 1;
          /* The strands run apart along the edge and close to one line at
             each node, and only one of them is still showing by the time
             they meet: two rows of points an offset apart and a px or two
             to either side of one line read as a zigzag. */
          const near = Math.min(u, 1 - u) * e.len;
          const apart = smoothstep(this.ringR, this.ringR + PINCH, near);
          const outer = this.strands % 2 ? this.off[i] !== 0 : this.off[i] > 0;
          this.edgePoint(ref, u, scratch, this.off[i] * apart);
          out.x[i] = scratch.x;
          out.y[i] = scratch.y;
          out.r[i] = 0.95;
          /* Faded out by the time it meets the node's ring, at either end. A
             point that reaches the end of its edge starts again at the
             beginning, and its spring carries it back across the diagram:
             unseen, or every edge sheds a stray dash each time one of its
             points comes round. And the two or three edges that arrive at a
             node together thin out as they close on it, where at full
             strength their last few points overprinted. */
          out.a[i] = 0.6 * clamp((near - this.ringR) / fade) * (outer ? apart : 1);
          out.c[i] = 0;
          break;
        }
        case ROLE_NODE: {
          const n = this.nodes[ref];
          // Signed radius: the sign is which way this ring turns. The outer ring is the slower.
          const radius = Math.abs(this.off[i]);
          const turn = (radius > this.ringR * 0.6 ? 0.5 : 0.8) * Math.sign(this.off[i]);
          const ang = this.u0[i] + t * turn;
          out.x[i] = n.x + Math.cos(ang) * radius;
          out.y[i] = n.y + Math.sin(ang) * radius;
          out.r[i] = 1.05;
          out.a[i] = 0.9;
          out.c[i] = 0;
          break;
        }
        case ROLE_SIGNAL: {
          const path = this.signals[ref];
          const cycle = path.len + gap;
          const d = (this.u0[i] * cycle + t * signalSpeed) % cycle;
          this.pathPoint(path, Math.min(d, path.len), scratch);
          out.x[i] = scratch.x;
          out.y[i] = scratch.y;
          out.r[i] = 1.45;
          // Invisible while it waits to set off again, so the jump home is never seen.
          out.a[i] = d > path.len ? 0 : 0.95 * clamp(d / 40) * clamp((path.len - d) / 40);
          out.c[i] = 1;
          break;
        }
        default: {
          const ph = this.u0[i];
          out.x[i] = this.hx[i] + Math.sin(t * 0.21 + ph) * 7;
          out.y[i] = this.hy[i] + Math.cos(t * 0.17 + ph * 1.3) * 5;
          out.r[i] = 0.75;
          out.a[i] = 0.16;
          out.c[i] = 0;
        }
      }
    }

    this.pathPoint(this.route, this.routeDistance(s), scratch);
    out.x[0] = scratch.x;
    out.y[0] = scratch.y;
    out.r[0] = this.L.hero;
    out.a[0] = 1;
    out.c[0] = 1;
  }

  overlay(
    g: CanvasRenderingContext2D,
    s: number,
    _t: number,
    layer: 0 | 1,
    vis: number,
    notes: number
  ) {
    const { theme, copy, portrait, type } = this.L;
    const travelled = this.routeDistance(s);

    if (layer === 0) {
      /* Nodes: a ring with a hub. The ones the route has reached go walnut,
         so the path is recorded on the drawing as it is taken. */
      g.lineWidth = 1.25;
      for (const n of this.nodes) {
        const reached = n.onRoute >= 0 && travelled >= n.onRoute - 1;
        g.strokeStyle = reached ? theme.accent : theme.ink;
        g.globalAlpha = vis * (reached ? 0.95 : 0.6);
        g.beginPath();
        g.arc(n.x, n.y, this.ringR, 0, TAU);
        g.stroke();
        g.fillStyle = reached ? theme.accent : theme.ink;
        g.beginPath();
        g.arc(n.x, n.y, 1.8, 0, TAU);
        g.fill();
      }

      g.fillStyle = theme.ink3;
      g.globalAlpha = notes;
      if (notes > 0.01 && portrait) {
        g.font = `600 ${type.label}px ${theme.label}`;
        this.layerAnchors.forEach((p, k) => {
          label(g, copy.layers[k] ?? '', p.x, p.y - this.ringR - 12, TRACK, 'left');
        });
      } else if (notes > 0.01) {
        /* Column heads have to fit their column. On a small frame, the
           storyboard's cards among them, they are set smaller and tighter,
           and if even that overprints its neighbour they are left out: the
           caption names the layers, and five labels run together are worse
           than none. */
        const spacing = this.layerAnchors.length > 1
          ? this.layerAnchors[1].x - this.layerAnchors[0].x
          : Infinity;
        const texts = this.layerAnchors.map((_, k) => copy.layers[k] ?? '');
        let size = type.label;
        let tracking = TRACK;
        g.font = `600 ${size}px ${theme.label}`;
        let widest = Math.max(...texts.map((tx) => trackedWidth(g, tx, tracking)));
        if (widest > spacing - 8) {
          size = 10;
          tracking = 0.1;
          g.font = `600 ${size}px ${theme.label}`;
          widest = Math.max(...texts.map((tx) => trackedWidth(g, tx, tracking)));
        }
        if (widest <= spacing - 8) {
          const rise = 30 * this.L.unit;
          const { W, pad } = this.L;
          this.layerAnchors.forEach((p, k) => {
            // Centred on its column, but never run off the frame's edge.
            const half = trackedWidth(g, texts[k], tracking) / 2;
            const x = clamp(p.x, pad + half, W - pad - half);
            label(g, texts[k], x, p.y - rise, tracking, 'center');
          });
        }
      }
      g.globalAlpha = 1;
      return;
    }

    /* The route so far, inked in behind the walnut point. */
    if (travelled > 1) {
      g.strokeStyle = theme.accent;
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.globalAlpha = vis * 0.9;
      g.beginPath();
      for (let d = 0; d <= travelled; d += 5) {
        this.pathPoint(this.route, d, scratch);
        if (d === 0) g.moveTo(scratch.x, scratch.y);
        else g.lineTo(scratch.x, scratch.y);
      }
      this.pathPoint(this.route, travelled, scratch);
      g.lineTo(scratch.x, scratch.y);
      g.stroke();
      g.lineJoin = 'miter';
      g.globalAlpha = 1;
    }
  }
}
