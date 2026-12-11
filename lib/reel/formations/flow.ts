import { figures, figuresWidth, label, tick, TRACK, trackedWidth } from '../draw';
import { JAM_PACE, type FlowSim } from '../flow';
import { clamp, pad, smoothstep } from '../math';
import type { Formation, Layout, Targets } from '../types';

/** How fast the released flow runs at its height, as a multiple of the flow's speed. */
const RELEASE_PACE = 3.6;
/** How often the readouts are read off the simulation, seconds. */
const SAMPLE = 0.125;
/** How slowly the throughput's needle falls back once the throat is open, seconds. */
const NEEDLE_FALL = 10;
/**
 * On a wide frame the throughput is not a small readout beside the queue's
 * but the shot's one large figure, in the free lower corner of the frame,
 * where the fortnight's week counter stands in its shot. It is the reel's
 * proof, a trickle in the first shot and a flood in the fifth, and it is a
 * live figure off the simulation like the other. Off, it goes back to a
 * readout on the line above the channel.
 */
const CORNER_FIGURE = true;

/**
 * Shots 1 and 5: the channel, jammed and then released.
 *
 * Both are views of the same simulation, so the queue a visitor watched build
 * up in the first shot is the queue they break open in the fifth. The points
 * follow the simulated bodies exactly; this formation only draws the walls and
 * the instruments around them.
 */
export class FlowFormation implements Formation {
  readonly kind = 'flow' as const;
  readonly stiffness = 520;
  readonly damping = 1;
  /** The throat: where the jam is, and where it gives. */
  readonly focus = { x: 0, y: 0 };
  private L!: Layout;

  /* The readouts as shown. The simulation's figures move every frame, and
     set as large as the throughput is, its last digits strobed sixty times a
     second in the corner of the eye. A panel meter samples: these are read
     eight times a second, and the throughput to the nearest ten once it is
     into three figures. Still live, and still the simulation's own. */
  private shownQueue = 0;
  private shownThroughput = 0;
  private shownAt = -1;
  private needle = 0;

  constructor(private readonly mode: 'jam' | 'release') {}

  /**
   * Takes a reading, if one is due.
   *
   * In the release the throughput's needle is quick to rise and slow to fall
   * back. The released pack comes round the channel again and again, more
   * spread out each time, and the flow at the throat rises and dips with it
   * by a quarter either way. Read raw, the shot's proof was seen getting
   * worse, then better, then worse, while its caption was being read. This
   * needle rides the crests. Only while the throat stands open: scrubbed
   * shut again, it drops with the flow.
   */
  private read(t: number) {
    const { sim } = this.L;
    const since = t - this.shownAt;
    if (since >= 0 && since <= SAMPLE) return;
    let flow = sim.throughput;
    const fall = this.mode === 'release' ? NEEDLE_FALL * clamp(sim.open) : 0;
    if (flow < this.needle && fall > 0.01) {
      flow = this.needle + (flow - this.needle) * (1 - Math.exp(-clamp(since) / fall));
    }
    this.needle = flow;
    this.shownAt = t;
    this.shownQueue = sim.queue;
    this.shownThroughput = flow >= 100 ? Math.round(flow / 10) * 10 : flow;
  }

  layout(L: Layout) {
    this.L = L;
    this.focus.x = L.sim.xt;
    this.focus.y = L.sim.yc;
  }

  configure(sim: FlowSim, s: number) {
    if (this.mode === 'jam') {
      sim.openTarget = 0;
      sim.widenTarget = 0;
      sim.speedTarget = JAM_PACE;
      sim.heroGate = true;
      return;
    }
    /* The release is under the visitor's thumb: the throat gives way across
       the first third of the shot, the pace picks up hard behind it, and once
       the queue has drained the walls themselves go. The top speed is high on
       purpose. A visitor spends two or three seconds in this shot, and a
       thousand-body queue released at the jam's own pace was still leaving
       the frame long after they had scrolled on. */
    sim.openTarget = smoothstep(0.06, 0.34, s);
    // From the jam's own pace, so the shot opens on the queue exactly as the first one left it.
    sim.speedTarget = JAM_PACE + (RELEASE_PACE - JAM_PACE) * smoothstep(0.08, 0.46, s);
    sim.widenTarget = smoothstep(0.5, 0.84, s);
    sim.heroGate = true;
  }

  targets(_s: number, _t: number, out: Targets) {
    const { sim, W, N } = this.L;
    for (let i = 0; i < N; i += 1) {
      out.c[i] = 0;
      out.r[i] = sim.r[i];
      if (!sim.active[i]) {
        out.x[i] = -24;
        out.y[i] = sim.yc;
        out.a[i] = 0;
        continue;
      }
      out.x[i] = sim.x[i];
      out.y[i] = sim.y[i];
      // Enter and leave through soft edges rather than popping at the frame.
      out.a[i] = 0.86 * clamp((sim.x[i] + 6) / 48) * clamp((W + 10 - sim.x[i]) / 48);
    }
    out.c[0] = 1;
    out.r[0] = this.L.hero;
    out.a[0] = sim.active[0] ? 1 : 0;
  }

  /**
   * A readout, drawn like a panel meter: the name in the quiet ink, the value
   * beside it as a figure in the display face, and its unit after that, all
   * on one baseline. Large figures are set in the display face everywhere on
   * the site; these two are the reel's evidence and were the size of a
   * footnote. With `draw` off it only measures. Returns the width.
   */
  private readout(
    g: CanvasRenderingContext2D,
    name: string,
    value: string,
    unit: string,
    x: number,
    y: number,
    align: 'left' | 'right' = 'left',
    draw = true
  ): number {
    const { theme, type } = this.L;
    const nameFace = `600 ${type.label}px ${theme.label}`;
    const valueFace = `500 ${type.figure}px ${theme.display}`;
    const gap = type.figure * 0.3;

    g.font = nameFace;
    const nameW = trackedWidth(g, name, TRACK);
    const unitW = unit ? trackedWidth(g, unit, TRACK) + 2 : 0;
    g.font = valueFace;
    const valueW = figuresWidth(g, value);
    const total = nameW + gap + valueW + unitW;
    if (!draw) return total;

    let cx = align === 'left' ? x : x - total;
    g.font = nameFace;
    g.fillStyle = theme.ink3;
    label(g, name, cx, y, TRACK);
    cx += nameW + gap;
    g.font = valueFace;
    g.fillStyle = theme.ink;
    figures(g, value, cx, y);
    cx += valueW;
    if (unit) {
      g.font = nameFace;
      label(g, unit, cx + 2, y, TRACK);
    }
    return total;
  }

  overlay(
    g: CanvasRenderingContext2D,
    s: number,
    t: number,
    layer: 0 | 1,
    vis: number,
    notes: number
  ) {
    const { sim, W, H, theme, copy, portrait, pad: P, unit: u, type, view } = this.L;
    const walls = vis * (1 - sim.widen);
    const corner = CORNER_FIGURE && !portrait;

    if (layer === 0) {
      if (walls < 0.01) return;
      const step = 8;

      /* The walls: two clean lines, no hatching on their outer face. Drawn
         firmly. They are the one piece of structure in the shot, and as a
         hairline they left the channel looking like a pencil guide. */
      g.lineWidth = 1.5;
      g.lineJoin = 'round';
      g.strokeStyle = theme.ink;
      g.globalAlpha = 0.85 * walls;
      g.beginPath();
      for (let x = -step; x <= W + step; x += step) {
        const y = sim.yc - sim.halfWidth(x);
        if (x === -step) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      for (let x = -step; x <= W + step; x += step) {
        const y = sim.yc + sim.halfWidth(x);
        if (x === -step) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();

      /* The give. As the throat opens a walnut pulse runs out along both walls
         from the point that gave way. */
      if (this.mode === 'release') {
        const k = smoothstep(0.06, 0.5, s);
        if (k > 0 && k < 1) {
          g.strokeStyle = theme.accent;
          g.lineWidth = 2.25;
          g.globalAlpha = walls * (1 - k) * 0.95;
          const reach = k * W * 0.75;
          for (const dir of [-1, 1]) {
            const cx = sim.xt + dir * reach;
            g.beginPath();
            for (let x = cx - 50; x <= cx + 50; x += 5) {
              const yt = sim.yc - sim.halfWidth(x);
              if (x === cx - 50) g.moveTo(x, yt);
              else g.lineTo(x, yt);
            }
            for (let x = cx - 50; x <= cx + 50; x += 5) {
              const yb = sim.yc + sim.halfWidth(x);
              if (x === cx - 50) g.moveTo(x, yb);
              else g.lineTo(x, yb);
            }
            g.stroke();
          }
        }
      }

      /* The walls run off both sides of the frame, and the frame has no edge
         drawn round it: on a wide window they began and stopped dead in the
         middle of the page. Their ends are let out the way the points
         entering and leaving are, measured from what is on screen. Nothing
         else has been drawn in this part of the frame yet. */
      const run = 56 * u;
      g.globalCompositeOperation = 'destination-out';
      g.globalAlpha = 1;
      for (const side of [1, -1]) {
        const from = side > 0 ? view.left : view.right;
        const grad = g.createLinearGradient(from, 0, from + side * run, 0);
        grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = grad;
        g.fillRect(side > 0 ? from - 8 : from - run, 0, run + 8, H);
      }
      g.globalCompositeOperation = 'source-over';

      /* Direction of travel at the inlet, marching. */
      g.strokeStyle = theme.ink;
      g.lineWidth = 1.25;
      g.globalAlpha = 0.42 * walls;
      g.beginPath();
      const march = (t * 14) % 10;
      for (let k = 0; k < 3; k += 1) {
        const x = view.left + P + k * 10 + march;
        g.moveTo(x, sim.yc - 5);
        g.lineTo(x + 5, sim.yc);
        g.lineTo(x, sim.yc + 5);
      }
      g.stroke();
      g.lineJoin = 'miter';
      g.globalAlpha = 1;
      return;
    }

    /* ---- Over the points: the instruments ---- */
    g.textBaseline = 'alphabetic';
    const nameFace = `600 ${type.label}px ${theme.label}`;

    this.read(t);
    const qVal = pad(this.shownQueue, 4);
    const tVal = pad(this.shownThroughput, 2);
    const per = '/s';

    /* Where the readouts sit. They ride on the wall, so when the channel
       widens in the release they move out of the stream's way with it, and
       never higher than the frame's own top edge, which on the smallest card
       the wall is close to. */
    const wide = sim.halfWidth(0);
    const top = Math.max(sim.yc - wide - 18 * u, type.figure * 0.72 + 3);
    /* Over the back of the queue. Further back on a card, where it would run
       into the throat's label. */
    const qx = sim.xt - sim.lin * (this.L.bare ? 1.3 : 0.8);
    // After the throat, but pulled back inside the frame on a narrow one.
    const need = corner ? 0 : this.readout(g, copy.throughput, tVal, per, 0, 0, 'left', false);
    const tx = corner ? W : Math.min(sim.xt + sim.lout + 40 * u, W - P - need);

    // The throat, dimensioned, and named. It fades as the throat stops being one.
    const annot = notes * (1 - clamp(sim.open * 1.8));
    if (annot > 0.01) {
      const ht = sim.halfWidth(sim.xt);
      g.font = nameFace;
      const nameW = trackedWidth(g, copy.bottleneck, TRACK);
      g.strokeStyle = theme.accent;
      g.fillStyle = theme.accent;
      g.globalAlpha = annot;
      g.lineWidth = 1.25;
      g.beginPath();
      g.moveTo(sim.xt, sim.yc - ht);
      g.lineTo(sim.xt, sim.yc + ht);
      tick(g, sim.xt, sim.yc - ht, true, 5);
      tick(g, sim.xt, sim.yc + ht, true, 5);

      if (portrait) {
        const ly = sim.yc - sim.hw - 22 * u;
        g.moveTo(sim.xt, sim.yc - ht - 3);
        g.lineTo(sim.xt, ly + 6);
        g.stroke();
        label(g, copy.bottleneck, sim.xt, ly, TRACK, 'center');
      } else {
        /* The leader runs under its own word and stops there. With the
           throughput in the corner the line over the channel is the label's
           alone, and it is only kept inside the frame's right edge. With the
           throughput on that line too, and a frame too small to give both a
           place on it, the label is led out below the channel instead of
           across the readout. */
        const run = nameW + 8;
        const lx = corner ? Math.min(sim.xt + 28 * u, W - P - run) : sim.xt + 28 * u;
        const above = corner || lx + run + 16 * u <= tx;
        // Kept inside the frame's top edge, with a margin: the smallest card would cut it off.
        const ly = above
          ? Math.max(sim.yc - sim.hw - 34 * u, type.label * 0.72 + 8 * u)
          : sim.yc + sim.hw + 22 * u + type.label;
        g.moveTo(sim.xt, above ? sim.yc - ht - 3 : sim.yc + ht + 3);
        g.lineTo(lx, ly + 6);
        g.lineTo(lx + run, ly + 6);
        g.stroke();
        label(g, copy.bottleneck, lx + 2, ly, TRACK, 'left');
      }
    }

    /* The readouts. Live figures off the simulation. They stay up through
       the release: the queue falling and the throughput climbing are the
       evidence the shot exists to show. The host can ask for the old fade. */
    const read = notes * (1 - sim.widen * (this.L.holdReadouts ? 0.15 : 0.9));
    if (read > 0.01) {
      g.globalAlpha = read;
      if (portrait) {
        const y = sim.yc + wide + 30 * u;
        this.readout(g, copy.queue, qVal, '', P, y);
        this.readout(g, copy.throughput, tVal, per, W - P, y, 'right');
      } else {
        this.readout(g, copy.queue, qVal, '', qx, top);
        if (!corner) this.readout(g, copy.throughput, tVal, per, tx, top);
      }
    }

    /* The throughput, large. Set where and how the week counter is in its
       shot, so the corner of the frame carries each shot's one figure. */
    if (corner && notes > 0.01) {
      const size = clamp(H * 0.15, 48 * u, 140);
      const right = W - P * 2;
      const base = H - P * 2.4;
      g.globalAlpha = notes;
      // The unit is sized off its figure. At the labels' size it read as a stray mark beside it.
      g.font = `600 ${Math.max(type.label, Math.round(size * 0.16))}px ${theme.label}`;
      g.fillStyle = theme.ink;
      const perW = trackedWidth(g, per, TRACK);
      label(g, per, right - perW, base, TRACK);
      g.font = nameFace;
      g.fillStyle = theme.ink3;
      label(g, copy.throughput, right, base - size * 0.92, TRACK, 'right');
      g.font = `500 ${size}px ${theme.display}`;
      g.fillStyle = theme.ink;
      figures(g, tVal, right - perW - size * 0.04, base, 'right');
    }
    g.globalAlpha = 1;
  }
}
