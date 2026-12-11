import { resetGlyphCache } from './draw';
import { FlowSim } from './flow';
import { FlowFormation } from './formations/flow';
import { InterfaceFormation } from './formations/interface';
import { MarkFormation } from './formations/mark';
import { NetworkFormation } from './formations/network';
import { sortKey } from './formations/shared';
import { TimelineFormation } from './formations/timeline';
import { clamp, easeInOutCubic, easeInOutSine, lerp, rng, TAU } from './math';
import { activeShot, CUT_SECONDS, localProgress, type Located } from './shots';
import type { Formation, Layout, ReelCopy, ReelTheme, Targets } from './types';
import { makeTargets } from './types';

/** How staggered a cut is across the frame: 0 moves every point at once, 1 strictly one after another. */
const SPREAD = 0.55;
/**
 * Exposure for the motion blur, seconds. A moving point is drawn with the
 * path it covered in this long behind it. Short inside a shot, so a fast flow
 * still reads as points and not as hatching, and longer at the height of a
 * cut, the one moment the whole population is in flight.
 */
const SHUTTER = 0.014;
const SHUTTER_CUT = 0.022;
/**
 * Longest trail drawn inside a shot, px, however fast a point is going.
 * During a cut the cap rises towards the host's `cutStreak` and falls back
 * again, following the same curve as the wipe line's strength.
 */
const STREAK = 9;
/** The trail length at which a point has given up all the strength it is going to, px. */
const STREAK_FULL = 24;
/**
 * The walnut point in a cut: how many times the crowd's exposure it is drawn
 * with, and how many times their cap its trail may reach. It is the one thing
 * to follow across a cut, so it is the comet among the commas.
 */
const HERO_EXPOSURE = 5;
const HERO_REACH = 2.6;
/**
 * How far the point itself may smear, px. The rest of its exposure is drawn
 * as a separate trail: thinner, and fainter the longer it gets. Smearing the
 * whole point instead turned every point in a cut into the same dash, and a
 * thousand identical dashes read as hatching, not as flight. A round head
 * with a hairline behind it still reads as a point, and as one going
 * somewhere.
 */
const HEAD = 1.5;
/** A trail's width, as a share of its point's. */
const TAIL = 0.45;
/**
 * How quickly a trail fades as it lengthens. At 1 it carries exactly the ink
 * of the point spread along it, which is true to a shutter and too faint to
 * see at the speed of a cut; lower holds a long trail a little stronger.
 */
const TAIL_FADE = 0.6;
/** How much of its own strength a point at full stretch gives up. */
const HEAD_THIN = 0.3;
/** How much a point grows at the top of its flight, as if lifting off the page. */
const LIFT = 0.35;
/**
 * How much a point thins out at the top of its flight. Moving things read
 * lighter than still ones, and a whole population crossing the frame at full
 * strength massed into a dark cloud mid-cut.
 */
const THIN = 0.38;
/** How far a point's path may bow sideways in a cut, as a fraction of the distance travelled. */
const BOW = 0.36;
/**
 * Ink weight. Every radius a formation asks for is drawn this much larger:
 * the reel holds the screen for five viewports of scrolling and was set as
 * lightly as a pencil sketch.
 */
const INK = 1.3;
/** The radii points are batched into for drawing. The first is the hairline a trail is drawn with. */
const WIDTHS = [0.5, 0.85, 1.1, 1.35, 1.7, 2.15, 2.85];
const ALPHAS = 12;
const BUCKETS = 2 * ALPHAS * WIDTHS.length;
/** Radius of the walnut point, px. It is the reel's protagonist and is drawn to be found first. */
const HERO = 5;
/**
 * How far outside the walnut point its ring sits, px. Close and firm: a
 * bullseye. Set wider and fainter it was the twin of the site's own cursor,
 * which is a ring round a walnut dot, and it stood wider than the throat it
 * waits in.
 */
const RING = 6;
/**
 * How far into a cut the outgoing shot keeps its words, 0..1. They clear
 * before the wipe line has entered the frame, so the old labels and the new
 * ones are never on screen together.
 */
const NOTES_OUT = 0.05;
/** A frame narrower than this for its height is composed top to bottom. Mirrored in Reel.module.css. */
const PORTRAIT_UNDER = 1.05;
/**
 * How far the picture pushes in over the length of a shot, as a share of its
 * size, about that shot's subject. Every shot was locked off at one scale;
 * a slow push is the least a camera does, and it gives the two shots whose
 * drawing does not answer the scroll something that does. Each cut pulls
 * back out to the next shot's opening frame.
 */
const PUSH = 0.045;

/** Whether a frame of this size is composed top to bottom, as on an upright tablet. */
export const isPortrait = (width: number, height: number) => width / height < PORTRAIT_UNDER;

export interface EngineOptions {
  particles: number;
  theme: ReelTheme;
  copy: ReelCopy;
  /** The frame carries no caption or readout of its own (a storyboard still). */
  bare?: boolean;
  /**
   * The longest trail a point may draw at the height of a cut, px. Left out,
   * or no more than the cap inside a shot, a cut is exposed like any other
   * frame.
   */
  cutStreak?: number;
  /** Keep the flow shots' readouts at strength through the release. Left out, they stay. */
  holdReadouts?: boolean;
}

/**
 * The reel's renderer: one population of points, six formations, and the
 * cuts between them.
 *
 * Each frame the formations say where every point wants to be; the engine
 * blends between the outgoing and incoming shot during a cut, staggered by
 * each point's position so the change sweeps across the frame behind a
 * scanline, and then moves the points there on springs. Because the targets
 * are pure functions of the playhead and the springs are the only state,
 * scrubbing backwards just runs the same machinery towards earlier targets.
 *
 * Drawn with the 2D canvas, not WebGL. The site's WebGL lives in one shared
 * context behind the page, and a second one for a section would break that
 * rule; this also keeps the points registered to the captions and the
 * scrubber to the pixel, since they are drawn in the same frame as the DOM
 * they sit under rather than in a canvas that follows it a frame behind.
 */
export class ReelEngine {
  readonly N: number;
  readonly sim: FlowSim;
  playhead = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private W = 1;
  private H = 1;
  private dpr = 1;
  private theme: ReelTheme;
  private copy: ReelCopy;
  private readonly bare: boolean;
  private readonly cutStreak: number;
  private readonly holdReadouts: boolean;
  /* Where the captions begin, px from the frame's top, as measured on the
     page: the ones set under the art, and the ones the art stands beside. */
  private captionTop: number | null = null;
  private besideTop: number | null = null;
  private layoutInfo!: Layout;
  private ready = false;

  private readonly formations: Formation[];
  private readonly A: Targets;
  private readonly B: Targets;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly pr: Float32Array;
  private readonly pa: Float32Array;
  private readonly pc: Float32Array;

  /*
   * Which target each point answers to.
   *
   * Drawn formations index their slots by position, left to right; the flow
   * simulation indexes its bodies by nothing in particular. `slot[i]` is the
   * slot point i takes in every drawn shot and `body[i]` the body it rides in
   * the flow shots. They are re-paired by rank at each cut between the two
   * kinds, so the jam's leftmost points become the diagram's leftmost points
   * rather than scattering across it. Index 0, the walnut point, is always
   * slot 0 and body 0.
   */
  private readonly slot: Int32Array;
  private readonly body: Int32Array;
  private readonly rank: Int32Array;

  /* Per point, per cut: when it sets off, and how far its path bows. */
  private readonly delay: Float32Array;
  private readonly arc: Float32Array;
  private readonly jitter: Float32Array;
  private cutKey = -1;

  /** The shot on screen when no cut is playing. */
  private current = 0;
  /** The cut playing, if any. `m` runs on time, forwards or back. */
  private cut: { from: number; to: number; m: number } | null = null;

  /* Per point, per frame: the trail it is drawn with, and its length. */
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly sl: Float32Array;

  /* Draw batching. Every point is one entry, and a point in flight adds a
     second for its trail, at index N + i. */
  private readonly order: Int32Array;
  private readonly keys: Int16Array;
  private readonly counts = new Int32Array(BUCKETS);
  private readonly offsets = new Int32Array(BUCKETS);

  private time = 0;
  /** The cursor. `k` is how much it still counts, 1 down to 0 as it comes to rest. */
  private pointer = { x: -1e4, y: -1e4, on: false, k: 0 };
  /** The push-in: scale, and the point it holds still. */
  private readonly cam = { z: 1, x: 0, y: 0 };
  /** What the push-in leaves on screen, handed to the formations in their layout. */
  private readonly view = { left: 0, right: 1 };
  /** This frame's exposure and trail cap, and how far into a cut's flight it is, 0..1. */
  private shutter = SHUTTER;
  private cap = STREAK;
  private flight = 0;

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('2D canvas unavailable');
    this.canvas = canvas;
    this.g = g;
    this.N = Math.max(200, Math.floor(options.particles));
    this.theme = options.theme;
    this.copy = options.copy;
    this.bare = options.bare ?? false;
    this.cutStreak = Math.max(STREAK, options.cutStreak ?? STREAK);
    this.holdReadouts = options.holdReadouts ?? true;
    this.sim = new FlowSim(this.N);

    this.formations = [
      new FlowFormation('jam'),
      new NetworkFormation(),
      new InterfaceFormation(),
      new TimelineFormation(),
      new FlowFormation('release'),
      new MarkFormation(),
    ];

    const n = this.N;
    this.A = makeTargets(n);
    this.B = makeTargets(n);
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.pr = new Float32Array(n);
    this.pa = new Float32Array(n);
    this.pc = new Float32Array(n);
    this.slot = new Int32Array(n);
    this.body = new Int32Array(n);
    this.rank = new Int32Array(n);
    this.delay = new Float32Array(n);
    this.arc = new Float32Array(n);
    this.jitter = new Float32Array(n);
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.sl = new Float32Array(n);
    this.order = new Int32Array(n * 2);
    this.keys = new Int16Array(n * 2).fill(-1);

    const random = rng(5);
    for (let i = 0; i < n; i += 1) {
      this.slot[i] = i;
      this.body[i] = i;
      // Each point bows to its own side by its own amount, so a cut reads as a flock, not a tween.
      this.arc[i] = (random() - 0.5) * BOW;
      this.jitter[i] = (random() - 0.5) * 0.08;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Setup                                                               */
  /* ------------------------------------------------------------------ */

  /** The frame the engine is fitted to, px. */
  get width() {
    return this.W;
  }

  get height() {
    return this.H;
  }

  /**
   * Fits the engine to its frame. `captionTop` is where the caption that
   * stands under the art begins, px from the frame's top, as the page has
   * set it; the art band ends just above. `besideTop` is the same for the
   * captions a drawing stands beside, whose corner that drawing keeps out
   * of. A storyboard still has no caption in it and passes neither.
   *
   * A change of size lays everything out again and restarts the simulation.
   * A caption that has only moved (another language, a webfont landing)
   * re-fits the drawings and carries the simulation over as it stands,
   * unless no frame has been shown yet, when there is nothing to carry and
   * the queue is simply laid afresh.
   */
  resize(
    width: number,
    height: number,
    dpr: number,
    captionTop: number | null = null,
    besideTop: number | null = null
  ) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const sized = w !== this.W || h !== this.H || dpr !== this.dpr || !this.ready;
    const shifted = (now: number | null, was: number | null) =>
      now === null || was === null ? now !== was : Math.abs(now - was) >= 1;
    const moved = shifted(captionTop, this.captionTop) || shifted(besideTop, this.besideTop);
    if (!sized && !moved) return;
    this.captionTop = captionTop;
    this.besideTop = besideTop;
    if (sized) {
      this.W = w;
      this.H = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.relayout(sized || this.time === 0);
  }

  setTheme(theme: ReelTheme) {
    this.theme = theme;
    resetGlyphCache();
    if (this.ready) this.relayout(false);
  }

  setCopy(copy: ReelCopy) {
    this.copy = copy;
    if (this.ready) this.relayout(false);
  }

  /**
   * Re-derives every formation from the frame. Only a size change restarts
   * the simulation; when the band alone has moved its bodies are carried
   * across to the new walls.
   */
  relayout(resetSim: boolean) {
    const { W, H, bare } = this;
    const portrait = isPortrait(W, H);
    const pad = clamp(Math.min(W, H) * 0.035, 12, 32);
    const unit = clamp(Math.min(W, H) / 560, 0.66, 1);
    /* The art band ends just above the caption, wherever the page has set
       it. The caption is anchored to the bottom of the frame, and how tall it
       stands depends on the language, on how many lines its title runs to
       and on the frame's shape, none of which can be known here better than
       by being told: a band fixed for a two-line Latin title left every
       one-line Japanese one floating a hand's width under its drawing. On a
       wide frame the gap kept is about 3% of the height. On a tall one the
       flow shots hang their readouts under the channel, so the band stops
       short by that line as well. Until the page has reported, and on a
       storyboard still, which has no caption in it, the band ends where a
       two-line Latin title would put it.
       Shots 2 and 3 compose beside the caption instead of above it. */
    const top = bare ? null : this.captionTop;
    const bottom =
      top === null
        ? H * (portrait ? 0.7 : 0.63)
        : portrait
          ? clamp(top - 42 * unit, H * 0.45, H * 0.7)
          : clamp(top - H * 0.027, H * 0.5, H * 0.74);
    /* The corner a drawing keeps out of is its own caption's: the one it
       stands beside, where the page has said where that begins. */
    const captionY = (portrait ? null : this.besideTop) ?? top ?? H * (portrait ? 0.74 : 0.66);
    this.view.left = 0;
    this.view.right = W;
    this.layoutInfo = {
      W,
      H,
      N: this.N,
      portrait,
      pad,
      unit,
      hero: HERO * unit,
      type: {
        label: Math.max(12, Math.round(14 * unit)),
        figure: Math.max(18, Math.round(26 * unit)),
      },
      bare,
      caption: bare
        ? { x: 0, y: H, w: 0, h: 0 }
        : { x: pad, y: captionY, w: portrait ? W - pad * 2 : W * 0.32, h: H - pad - captionY },
      band: { top: H * 0.1, bottom },
      view: this.view,
      holdReadouts: this.holdReadouts,
      theme: this.theme,
      copy: this.copy,
      sim: this.sim,
    };

    const { band } = this.layoutInfo;
    const fresh = resetSim || !this.ready;
    if (fresh || band.top !== this.sim.top || band.bottom !== this.sim.bottom) {
      this.sim.layout(W, H, band, portrait, this.layoutInfo.hero);
    }
    if (fresh) {
      this.sim.init('jam');
      for (let i = 0; i < this.N; i += 1) {
        this.slot[i] = i;
        this.body[i] = i;
      }
    }
    for (const f of this.formations) f.layout(this.layoutInfo);
    this.cutKey = -1;

    if (fresh) this.snap();
    this.ready = true;
  }

  /** The index point i reads its target at, in a formation of this kind. */
  private at(f: Formation, i: number) {
    return f.kind === 'flow' ? this.body[i] : this.slot[i];
  }

  /** Puts every point exactly on its current target, with no velocity: no fly-in on first sight. */
  private snap() {
    this.current = activeShot(this.playhead);
    this.cut = null;
    const f = this.formations[this.current];
    f.targets(localProgress(this.current, this.playhead), this.time, this.A);
    for (let i = 0; i < this.N; i += 1) {
      const k = this.at(f, i);
      this.px[i] = this.A.x[k];
      this.py[i] = this.A.y[k];
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.pr[i] = this.A.r[k];
      this.pa[i] = this.A.a[k];
      this.pc[i] = this.A.c[k];
    }
  }

  /** Jumps the playhead without easing, for placing the reel before it is first seen. */
  seek(p: number) {
    this.playhead = clamp(p);
    if (this.ready) this.snap();
  }

  /**
   * Where the cursor is, and how much it counts: `k` runs from 1 while it is
   * being moved to 0 once it has come to rest. A cursor left lying on the
   * frame, which is where it is for the whole of a wheel scroll, parts
   * nothing.
   */
  setPointer(x: number, y: number, on: boolean, k = 1) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.on = on && k > 0;
    this.pointer.k = clamp(k);
  }

  /* ------------------------------------------------------------------ */
  /* Frame                                                               */
  /* ------------------------------------------------------------------ */

  update(rawDt: number, target: number) {
    if (!this.ready) return;
    const dt = Math.min(Math.max(rawDt, 0), 1 / 30);
    this.time += dt;

    // A light follow on the playhead, so a touch fling or a wheel notch lands softly.
    this.playhead += (clamp(target) - this.playhead) * (1 - Math.exp(-dt * 10));
    if (Math.abs(target - this.playhead) < 1e-5) this.playhead = clamp(target);

    const loc = this.advanceCut(dt);
    const fA = this.formations[loc.from];
    const fB = loc.to >= 0 ? this.formations[loc.to] : null;

    /* How this frame is exposed. Inside a shot, briefly and with a short cap
       on the trails. Across a cut both open up and close again on the curve
       the wipe line's strength follows, unless the host has left the cap
       where it is inside a shot, in which case a cut is exposed like any
       other frame. */
    const swell = fB ? Math.sin(Math.PI * loc.m) : 0;
    this.flight = this.cutStreak > STREAK ? swell : 0;
    this.cap = lerp(STREAK, this.cutStreak, swell);
    this.shutter = lerp(SHUTTER, SHUTTER_CUT, this.flight);

    this.aim(loc, fA, fB);
    /* The cursor, in the drawing's own coordinates: the picture is scaled
       about the shot's subject, and the pointer is not. */
    const { cam } = this;
    const pointerX = cam.x + (this.pointer.x - cam.x) / cam.z;
    const pointerY = cam.y + (this.pointer.y - cam.y) / cam.z;

    /* The simulation only runs while a flow shot is on screen or in a cut. */
    const flowF = fA.kind === 'flow' ? fA : fB?.kind === 'flow' ? fB : null;
    if (flowF) {
      flowF.configure?.(this.sim, flowF === fA ? loc.sFrom : loc.sTo);
      const p = this.sim.pointer;
      p.on = this.pointer.on;
      p.x = pointerX;
      p.y = pointerY;
      // The disc the flow goes round closes up as the cursor comes to rest.
      p.radius = clamp(Math.min(this.W, this.H) * 0.06, 34, 64) * this.pointer.k;
      this.sim.step(dt);
    }

    fA.targets(loc.sFrom, this.time, this.A);
    if (fB) {
      fB.targets(loc.sTo, this.time, this.B);
      this.prepareCut(loc.from * 8 + loc.to, fA, fB, loc.m);
    } else {
      this.cutKey = -1;
    }

    this.integrate(dt, loc, fA, fB, pointerX, pointerY);
    this.sim.fresh.fill(0);
    this.draw(loc, fA, fB);
  }

  /**
   * Sets the push-in for this frame: each shot's own, blended across a cut.
   * Not on a tall frame, where the drawings already run from one margin to
   * the other and pushing in would carry them past the type's. And eased off
   * on a short one, where the art and the caption under it have the least
   * air between them to give up.
   */
  private aim(loc: Located, fA: Formation, fB: Formation | null) {
    const { band, W, H, portrait } = this.layoutInfo;
    const push = portrait ? 0 : PUSH * clamp((H - 480) / 120);
    const mid = (band.top + band.bottom) / 2;
    const ax = fA.focus?.x ?? W / 2;
    const ay = fA.focus?.y ?? mid;
    const az = 1 + push * loc.sFrom;
    if (!fB) {
      this.look(az, ax, ay);
      return;
    }
    this.look(
      lerp(az, 1 + push * loc.sTo, loc.m),
      lerp(ax, fB.focus?.x ?? W / 2, loc.m),
      lerp(ay, fB.focus?.y ?? mid, loc.m)
    );
  }

  /** Points the camera, and works out how much of the drawing's width that leaves on screen. */
  private look(z: number, x: number, y: number) {
    const { cam, view } = this;
    cam.z = z;
    cam.x = x;
    cam.y = y;
    view.left = x - x / z;
    view.right = x + (this.W - x) / z;
  }

  /**
   * Moves the edit along. The playhead says which shot the reel should be
   * on; if that is not the one on screen, a cut towards it starts, and plays
   * on time. Scrolling back across the boundary mid-cut runs the same cut in
   * reverse. A jump several shots away (from the scrubber, or a scrollbar
   * drag) re-aims the cut from whichever side of it is currently showing.
   */
  private advanceCut(dt: number): Located {
    const want = activeShot(this.playhead);
    const step = dt / CUT_SECONDS;
    let c = this.cut;

    if (!c) {
      if (want !== this.current) c = this.cut = { from: this.current, to: want, m: 0 };
    } else if (want === c.to) {
      c.m = Math.min(1, c.m + step);
    } else if (want === c.from) {
      c.m = Math.max(0, c.m - step);
    } else {
      const base = c.m >= 0.5 ? c.to : c.from;
      this.current = base;
      c = this.cut = base === want ? null : { from: base, to: want, m: 0 };
    }

    if (c && c.m >= 1) {
      this.current = c.to;
      c = this.cut = null;
    } else if (c && c.m <= 0 && want === c.from) {
      this.current = c.from;
      c = this.cut = null;
    }

    const p = this.playhead;
    if (!c) {
      return { from: this.current, to: -1, m: 0, sFrom: localProgress(this.current, p), sTo: 0 };
    }
    return {
      from: c.from,
      to: c.to,
      // Eased once here, so the scanline and the points' schedule share one curve.
      m: easeInOutSine(c.m),
      sFrom: localProgress(c.from, p),
      sTo: localProgress(c.to, p),
    };
  }

  /**
   * Set up once per cut: re-pair the two kinds of target if the cut crosses
   * between them, then decide the order points leave in, keyed to where they
   * are headed so the new drawing assembles in the direction the scanline
   * travels.
   */
  private prepareCut(key: number, fA: Formation, fB: Formation, m: number) {
    if (this.cutKey === key) return;
    this.cutKey = key;

    if (fA.kind !== fB.kind) {
      const flowTargets = fA.kind === 'flow' ? this.A : this.B;
      /* Whichever side is on screen is held still and the other is re-dealt
         to match it. Entering a cut from its far end (scrolling back up
         into it) is the reason both directions exist. */
      const onFlowSide = fA.kind === 'flow' ? m < 0.5 : m > 0.5;
      this.pair(flowTargets, onFlowSide);
    }

    const { portrait } = this.layoutInfo;
    const flowFirst = fA.kind === 'flow';
    const src = flowFirst ? this.A : this.B;
    const f = flowFirst ? fA : fB;
    for (let i = 0; i < this.N; i += 1) {
      const k = this.at(f, i);
      const d = portrait ? src.y[k] / this.H : src.x[k] / this.W;
      this.delay[i] = clamp(d + this.jitter[i]);
    }
  }

  /**
   * Ranks the simulated bodies by position and pairs them with the drawn
   * slots of the same rank. `keepFlow` holds each point on the body it is
   * riding and gives it a new slot; otherwise each point keeps its slot and is
   * handed a new body.
   */
  private pair(flow: Targets, keepFlow: boolean) {
    const n = this.N;
    const portrait = this.layoutInfo.portrait;
    const bodies = Array.from({ length: n - 1 }, (_, k) => k + 1);
    bodies.sort(
      (a, b) => sortKey(flow.x[a], flow.y[a], portrait) - sortKey(flow.x[b], flow.y[b], portrait)
    );
    if (keepFlow) {
      bodies.forEach((b, r) => {
        this.rank[b] = r + 1;
      });
      for (let i = 1; i < n; i += 1) this.slot[i] = this.rank[this.body[i]];
    } else {
      for (let i = 1; i < n; i += 1) this.body[i] = bodies[this.slot[i] - 1];
    }
    this.slot[0] = 0;
    this.body[0] = 0;
  }

  private integrate(
    dt: number,
    loc: Located,
    fA: Formation,
    fB: Formation | null,
    pointerX: number,
    pointerY: number
  ) {
    const { A, B, px, py, vx, vy, sim, pointer, body, slot } = this;
    const m = loc.m;
    const reach = clamp(Math.min(this.W, this.H) * 0.1, 50, 110);
    const flowA = fA.kind === 'flow';
    const flowB = fB?.kind === 'flow';
    const anyShape = !flowA || (fB !== null && !flowB);
    const repelA = fA.repel ?? 1;
    const repelB = fB ? fB.repel ?? 1 : repelA;

    for (let i = 0; i < this.N; i += 1) {
      const ia = flowA ? body[i] : slot[i];
      let tx: number;
      let ty: number;
      let tr: number;
      let ta: number;
      let tc: number;
      let K: number;
      let Z: number;
      let e = 0;

      if (!fB) {
        tx = A.x[ia];
        ty = A.y[ia];
        tr = A.r[ia];
        ta = A.a[ia];
        tc = A.c[ia];
        K = fA.stiffness;
        Z = fA.damping;
      } else {
        const ib = flowB ? body[i] : slot[i];
        const mi = clamp((m - this.delay[i] * SPREAD) / (1 - SPREAD));
        e = easeInOutCubic(mi);
        const ax = A.x[ia];
        const ay = A.y[ia];
        const dx = B.x[ib] - ax;
        const dy = B.y[ib] - ay;
        // In flight the path bows, and the point lifts off the page a little.
        const bump = Math.sin(Math.PI * e);
        tx = ax + dx * e - dy * this.arc[i] * bump;
        ty = ay + dy * e + dx * this.arc[i] * bump;
        tr = lerp(A.r[ia], B.r[ib], e) * (1 + LIFT * bump);
        // The walnut point keeps its strength in flight: it is what the eye follows across the cut.
        ta = lerp(A.a[ia], B.a[ib], e) * (1 - (i === 0 ? 0 : THIN) * bump);
        tc = lerp(A.c[ia], B.c[ib], e);
        K = lerp(fA.stiffness, fB.stiffness, e);
        Z = lerp(fA.damping, fB.damping, e);
      }

      /* A point wholly in a flow shot is the simulated body: it follows it
         exactly and inherits its velocity, which is also what makes the
         hand-off to a spring at the start of a cut seamless. */
      const followFlow = (flowA && e <= 0) || (flowB && e >= 1);
      if (followFlow) {
        const b = body[i];
        px[i] = tx;
        py[i] = ty;
        if (!sim.active[b]) {
          vx[i] = 0;
          vy[i] = 0;
        } else if (sim.fresh[b]) {
          vx[i] = sim.vx[b];
          vy[i] = sim.vy[b];
        } else {
          /* Smoothed, not copied. Inside the queue a body's velocity is mostly
             the spacing constraint shoving it back and forth a fraction of a
             pixel per step, which is real but is not motion anyone should see:
             drawn as blur, it scribbled across the densest part of the jam.
             Averaging over a few frames keeps the steady drift of the flow and
             drops the shove. */
          vx[i] += (sim.vx[b] - vx[i]) * 0.2;
          vy[i] += (sim.vy[b] - vy[i]) * 0.2;
        }
      } else {
        /* The cursor parts the drawing: targets near it are pushed aside, and
           the springs carry the points there and back. Each shot says how far
           it will be parted, and a cut blends between the two. Only while the
           cursor is being moved: once it rests, the drawing closes over it. */
        const repel = lerp(repelA, repelB, e) * pointer.k;
        if (pointer.on && anyShape && repel > 0) {
          const ddx = tx - pointerX;
          const ddy = ty - pointerY;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < reach * reach && d2 > 1e-4) {
            const d = Math.sqrt(d2);
            const f = 1 - d / reach;
            const push = f * f * reach * 0.5 * repel;
            tx += (ddx / d) * push;
            ty += (ddy / d) * push;
          }
        }
        const damp = 2 * Z * Math.sqrt(K);
        vx[i] += (K * (tx - px[i]) - damp * vx[i]) * dt;
        vy[i] += (K * (ty - py[i]) - damp * vy[i]) * dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
      }

      this.pr[i] = tr;
      this.pa[i] = ta;
      this.pc[i] = tc;
    }
  }

  /** Where the cut's wipe line is, in px along the direction it sweeps. */
  private scanAt(m: number) {
    const extent = this.layoutInfo.portrait ? this.H : this.W;
    const d = (m - (1 - SPREAD) / 2) / SPREAD;
    return d * extent;
  }

  /* ------------------------------------------------------------------ */
  /* Drawing                                                             */
  /* ------------------------------------------------------------------ */

  private draw(loc: Located, fA: Formation, fB: Formation | null) {
    const g = this.g;
    const { dpr, cam } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    g.globalAlpha = 1;
    // Everything after this is drawn through the push-in.
    g.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * cam.x * (1 - cam.z), dpr * cam.y * (1 - cam.z));

    this.overlays(0, loc, fA, fB);
    this.points();
    this.overlays(1, loc, fA, fB);
    this.hero();
    if (fB) this.scanline(loc.m);
  }

  /**
   * Vector layers wipe with the scanline: the old drawing ahead of it, the new
   * one behind. The old shot's words do not wait for the line. They are gone
   * within the first moments of the cut, so a label of the shot that is
   * leaving never stands beside one of the shot arriving.
   */
  private overlays(layer: 0 | 1, loc: Located, fA: Formation, fB: Formation | null) {
    const g = this.g;
    if (!fB) {
      fA.overlay(g, loc.sFrom, this.time, layer, 1, 1);
      return;
    }
    const portrait = this.layoutInfo.portrait;
    const at = this.scanAt(loc.m);
    const { W, H } = this;

    g.save();
    g.beginPath();
    if (portrait) g.rect(0, at, W, H - at);
    else g.rect(at, 0, W - at, H);
    g.clip();
    fA.overlay(g, loc.sFrom, this.time, layer, 1, clamp(1 - loc.m / NOTES_OUT));
    g.restore();

    g.save();
    g.beginPath();
    if (portrait) g.rect(0, 0, W, at);
    else g.rect(0, 0, at, H);
    g.clip();
    fB.overlay(g, loc.sTo, this.time, layer, 1, 1);
    g.restore();
  }

  /**
   * Every point is drawn with its own motion: at rest a dot, in flight a
   * round head with a hairline trail along the path it has just covered,
   * fainter the longer it is. Batched by colour, opacity and width, so the
   * whole population, trails included, is a few dozen strokes.
   */
  private points() {
    const g = this.g;
    const { px, py, vx, vy, pr, pa, pc, sx, sy, sl, keys, order, counts, offsets, W, H, cam } = this;
    const n = this.N;
    const edge = 26 * this.layoutInfo.unit;
    const widths = WIDTHS.length;
    const { shutter, cap } = this;
    /* On a well-stocked frame only every other point draws its trail. A
       packed formation emptying all at once laid thousands of near-parallel
       hairlines over each other, and for the length of the cut they read as
       a grey thatch with the points lost in it. The heads are all still
       there, so nothing about the count in flight changes. */
    const everyTrail = n < 3000;

    counts.fill(0);
    for (let i = 1; i < n; i += 1) {
      keys[i] = -1;
      keys[n + i] = -1;
      // Faded towards the frame's edge, which is measured where the point lands on screen.
      const x = cam.x + (px[i] - cam.x) * cam.z;
      const y = cam.y + (py[i] - cam.y) * cam.z;
      const fade = Math.min(1, x / edge, (W - x) / edge, y / edge, (H - y) / edge);
      const a = pa[i] * fade;
      if (a < 0.03) continue;

      let tx = vx[i] * shutter;
      let ty = vy[i] * shutter;
      let len = Math.hypot(tx, ty);
      if (len > cap) {
        tx *= cap / len;
        ty *= cap / len;
        len = cap;
      }
      sx[i] = tx;
      sy[i] = ty;
      sl[i] = len;

      const ci = pc[i] > 0.5 ? 1 : 0;
      const r = pr[i] * INK;

      // The point itself, a little lighter the faster it is going.
      const over = len > HEAD ? Math.min(1, (len - HEAD) / (STREAK_FULL - HEAD)) : 0;
      let ai = Math.min(ALPHAS - 1, Math.floor(a * (1 - HEAD_THIN * over) * ALPHAS));
      let wi = 0;
      while (wi < widths - 1 && r > (WIDTHS[wi] + WIDTHS[wi + 1]) / 2) wi += 1;
      let key = (ci * ALPHAS + ai) * widths + wi;
      keys[i] = key;
      counts[key] += 1;

      /* Its trail. The same ink spread over a longer path is fainter, in
         proportion: the point's own width over the length it is drawn across. */
      if (len > HEAD * 2 && (everyTrail || i % 2 === 1)) {
        const at = (a * 2 * r) / (2 * r + len * TAIL_FADE);
        if (at < 0.03) continue;
        const rt = r * TAIL;
        ai = Math.min(ALPHAS - 1, Math.floor(at * ALPHAS));
        wi = 0;
        while (wi < widths - 1 && rt > (WIDTHS[wi] + WIDTHS[wi + 1]) / 2) wi += 1;
        key = (ci * ALPHAS + ai) * widths + wi;
        keys[n + i] = key;
        counts[key] += 1;
      }
    }
    let acc = 0;
    for (let b = 0; b < BUCKETS; b += 1) {
      offsets[b] = acc;
      acc += counts[b];
    }
    for (let e = 1; e < n * 2; e += 1) {
      const key = keys[e];
      if (key < 0) continue;
      order[offsets[key]] = e;
      offsets[key] += 1;
    }

    g.lineCap = 'round';
    let start = 0;
    for (let b = 0; b < BUCKETS; b += 1) {
      const count = counts[b];
      if (count === 0) continue;
      const wi = b % widths;
      const ai = Math.floor(b / widths) % ALPHAS;
      const ci = Math.floor(b / (widths * ALPHAS));
      g.strokeStyle = ci ? this.theme.accent : this.theme.ink;
      g.globalAlpha = (ai + 0.6) / ALPHAS;
      g.lineWidth = WIDTHS[wi] * 2;
      g.beginPath();
      for (let k = start; k < start + count; k += 1) {
        const e = order[k];
        if (e < n) {
          const len = sl[e];
          let tx = sx[e];
          let ty = sy[e];
          if (len > HEAD) {
            tx *= HEAD / len;
            ty *= HEAD / len;
          } else if (len < 0.08) {
            tx = 0.08;
            ty = 0;
          }
          g.moveTo(px[e] - tx, py[e] - ty);
          g.lineTo(px[e], py[e]);
        } else {
          const i = e - n;
          const q = HEAD / sl[i];
          g.moveTo(px[i] - sx[i], py[i] - sy[i]);
          g.lineTo(px[i] - sx[i] * q, py[i] - sy[i] * q);
        }
      }
      g.stroke();
      start += count;
    }
    g.globalAlpha = 1;
    g.lineCap = 'butt';
  }

  /** The walnut point: the reel's one constant, drawn last and ringed. */
  private hero() {
    const a = this.pa[0];
    if (a < 0.02) return;
    const g = this.g;
    const x = this.px[0];
    const y = this.py[0];
    const r = this.pr[0];

    g.strokeStyle = this.theme.accent;
    g.fillStyle = this.theme.accent;
    g.lineWidth = 1.25;
    g.globalAlpha = a * 0.8;
    g.beginPath();
    g.arc(x, y, r + RING * this.layoutInfo.unit + Math.sin(this.time * 2.2) * 0.8, 0, TAU);
    g.stroke();

    /* Its exposure is its own. Inside a shot it is the crowd's. In a cut it
       is several times theirs, and its trail may run several times as far,
       so in the second when four thousand points are in the air at once
       there is one long stroke to follow. */
    const reach = this.cap * (1 + (HERO_REACH - 1) * this.flight);
    const exposure = this.shutter * (1 + (HERO_EXPOSURE - 1) * this.flight);
    let tx = this.vx[0] * exposure;
    let ty = this.vy[0] * exposure;
    let len = Math.hypot(tx, ty);
    if (len > reach) {
      tx *= reach / len;
      ty *= reach / len;
      len = reach;
    }
    if (len > HEAD * 2) {
      // The trail: a wedge from the point's own width down to nothing where it has been.
      const nx = (-ty / len) * r * 0.8;
      const ny = (tx / len) * r * 0.8;
      g.globalAlpha = a * 0.5;
      g.beginPath();
      g.moveTo(x + nx, y + ny);
      g.lineTo(x - tx, y - ty);
      g.lineTo(x - nx, y - ny);
      g.closePath();
      g.fill();
    }
    g.lineCap = 'round';
    if (len > HEAD) {
      tx *= HEAD / len;
      ty *= HEAD / len;
    } else if (len < 0.08) {
      tx = 0.08;
      ty = 0;
    }
    g.globalAlpha = a;
    g.lineWidth = r * 2;
    g.beginPath();
    g.moveTo(x - tx, y - ty);
    g.lineTo(x, y);
    g.stroke();
    g.lineCap = 'butt';
    g.globalAlpha = 1;
  }

  /** The cut itself: a walnut hairline sweeping the frame with a faint wash behind it. */
  private scanline(m: number) {
    const at = this.scanAt(m);
    const portrait = this.layoutInfo.portrait;
    const extent = portrait ? this.H : this.W;
    if (at < -40 || at > extent + 40) return;
    const g = this.g;
    const strength = Math.sin(Math.PI * clamp(m));

    const wash = 90;
    const grad = portrait
      ? g.createLinearGradient(0, at - wash, 0, at)
      : g.createLinearGradient(at - wash, 0, at, 0);
    grad.addColorStop(0, 'rgba(107, 68, 35, 0)');
    grad.addColorStop(1, 'rgba(107, 68, 35, 0.07)');
    g.globalAlpha = strength;
    g.fillStyle = grad;
    if (portrait) g.fillRect(0, at - wash, this.W, wash);
    else g.fillRect(at - wash, 0, wash, this.H);

    g.strokeStyle = this.theme.accent;
    g.lineWidth = 1;
    g.globalAlpha = strength * 0.85;
    g.beginPath();
    if (portrait) {
      g.moveTo(0, at);
      g.lineTo(this.W, at);
    } else {
      g.moveTo(at, 0);
      g.lineTo(at, this.H);
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ */
  /* Stills                                                              */
  /* ------------------------------------------------------------------ */

  /**
   * One frame of one shot, fully settled, for the storyboard shown when the
   * visitor has asked for reduced motion.
   */
  still(shot: number, s: number) {
    if (!this.ready) return;
    const f = this.formations[shot];
    if (f.kind === 'flow') {
      f.configure?.(this.sim, s);
      this.sim.init(shot === 0 ? 'jam' : 'open');
      f.configure?.(this.sim, s);
      /* Long enough for the throughput readout to settle. It is averaged
         over about a second, and a still taken sooner printed a trickle
         visibly getting through beside a figure of zero. The jam is given
         longer: on a card a body crosses the throat less than once a second,
         and a few seconds of that is no sample at all. */
      const steps = shot === 0 ? 480 : 160;
      for (let k = 0; k < steps; k += 1) this.sim.step(1 / 60);
    }
    // A still is the shot's whole frame, not a moment of its push-in.
    this.look(1, this.W / 2, this.H / 2);
    f.targets(s, 0, this.A);
    for (let i = 0; i < this.N; i += 1) {
      const k = this.at(f, i);
      this.px[i] = this.A.x[k];
      this.py[i] = this.A.y[k];
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.pr[i] = this.A.r[k];
      this.pa[i] = this.A.a[k];
      this.pc[i] = this.A.c[k];
    }
    const loc: Located = { from: shot, to: -1, m: 0, sFrom: s, sTo: 0 };
    this.draw(loc, f, null);
  }
}
