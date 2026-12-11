/**
 * How many points the body is drawn with, and when to draw less.
 *
 * The population is fixed when the body is built (it is the size of a
 * texture), so quality is a ladder of sizes rather than a dial. A device
 * starts on the rung its hardware suggests. If frames then run long while the
 * body is on screen, the first thing given up is pixels: a lower pixel ratio
 * costs the drawing a little crispness and none of its grains. After that the
 * body steps down one rung at a time. Nothing is ever taken back in the same
 * session: a body that kept re-forming at different densities would be a
 * worse fault than one that stays a little sparse.
 *
 * "Long" is judged against the machine and not against a clock. A display
 * held to 30 frames a second (a phone saving power) is not struggling, and
 * nothing the body gave up would make it any faster. So the governor first
 * measures the frame time with the points hidden, and calls a frame slow only
 * when it is well over that.
 *
 * No React and no three in here, and nothing touches the browser until a
 * function is called, so the module is safe to import anywhere.
 */

/** Side of the state texture on each rung, best first. The body has that many points squared. */
export const LEVELS: readonly number[] = [512, 384, 256, 192, 160, 128];

/** The pixel ratio the canvas comes down to, at most, when the governor says `'dpr'`. */
export const LOW_DPR = 1.25;

/**
 * What the governor asks for after a frame.
 *
 *   'hold'   Nothing.
 *   'dpr'    Lower the canvas's pixel ratio to `LOW_DPR` at most.
 *   'level'  Rebuild the body one level down. `level` and `size` already say
 *            which.
 */
export type GovernorStep = 'hold' | 'dpr' | 'level';

const STORAGE_KEY = 'npa:particle-level';

/** However fast the display, a smoothed frame under this is not slow: 21 ms is about 48 frames a second. */
const SLOW_MS = 21;
/** A frame is slow when it is this many times the machine's own frame with the points hidden. */
const SLOW_RATIO = 1.35;
/** How long frames must stay slow, in milliseconds of those frames: trouble, not a hiccup. */
const PATIENCE_MS = 1500;
/** Weight of the newest frame in the running average. */
const SMOOTHING = 0.1;
/** One frame cannot count for more than this, so a single long stall is a hiccup and not a verdict. */
const CEILING_MS = 100;
/** How many frames the machine's own frame time is measured over. */
const CALIBRATION_FRAMES = 30;
/** A step that shortens the frame by less than this share bought nothing. */
const WORTHWHILE = 0.15;
/** An average within a tenth of the ceiling is taken to be pinned against it. */
const SATURATED = 0.9;

const LAST = LEVELS.length - 1;

/** The rung for a given texture side: the first one no bigger than it. */
function levelFor(side: number): number {
  const index = LEVELS.findIndex((size) => size <= side);
  return index === -1 ? LAST : index;
}

function isLevel(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= LAST;
}

/** What this session has already given up. */
interface Memory {
  /** The rung it has been stepped down to, or the top one if it never has. */
  level: number;
  /** Whether the pixel ratio has been lowered. */
  dpr: boolean;
  /** Whether the governor found that stepping down no longer helps. */
  stopped: boolean;
}

/* The stored value is the rung's index, then a word for each other thing that
   has happened: "2", "2,dpr", "2,dpr,stop". A bare number is what this key
   has always held, and still reads as that rung with nothing else given up. */
function recall(): Memory {
  const memory: Memory = { level: 0, dpr: false, stopped: false };
  if (typeof window === 'undefined') return memory;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw === null || raw === '') return memory;
    const parts = raw.split(',');
    const level = Number(parts[0]);
    // A value this module did not write says nothing about the session.
    if (!isLevel(level)) return memory;
    memory.level = level;
    memory.dpr = parts.includes('dpr');
    memory.stopped = parts.includes('stop');
  } catch {
    // Storage blocked: nothing was remembered.
  }
  return memory;
}

function remember(memory: Memory): void {
  if (typeof window === 'undefined') return;
  try {
    const value = `${memory.level}${memory.dpr ? ',dpr' : ''}${memory.stopped ? ',stop' : ''}`;
    window.sessionStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Storage blocked or full: what was given up still holds for as long as the page does.
  }
}

/**
 * Where a device starts, as an index into `LEVELS`.
 *
 * A phone or a narrow window gets the small body whatever its tier: the slot
 * it is drawn in is small and the GPU behind it is modest. A machine drawing
 * WebGL on its processor gets the smallest there is. A session that has
 * already been stepped down stays down.
 */
export function startingLevel(
  tier: 'low' | 'high',
  env: { cores: number; coarse: boolean; width: number; software?: boolean }
): number {
  let level: number;
  if (env.software) level = LAST;
  else if (env.coarse || env.width < 768) level = levelFor(160);
  else if (tier === 'low') level = levelFor(256);
  else level = env.cores < 8 ? levelFor(384) : levelFor(512);
  return Math.max(level, recall().level);
}

/**
 * Watches frame times and says when the body has to be drawn with less.
 *
 * It is used in two phases. While the points are hidden (under the intro or a
 * route's cover, or wherever the page has no body) the caller feeds frames to
 * `calibrate`, and the median of the first thirty becomes the machine's own
 * frame time, `base`. While the points are showing the caller feeds frames to
 * `sample`, which keeps a running average and asks for a step once that
 * average has stayed over the line for a second and a half. An average rather
 * than the raw figure, because one long frame (a shape being sampled, a
 * garbage collection) says nothing about what the body costs to draw.
 *
 * Until `base` is known the governor asks for nothing. A machine it has not
 * measured cannot be told from one held to a slow frame rate, and a step
 * taken in error is never taken back.
 */
export class Governor {
  private current: number;
  /** The pixel ratio has been lowered in this session. */
  private lowered: boolean;
  /** There is a pixel-ratio step still to take, and it comes before any level. */
  private ratioLeft: boolean;
  /** Stepping down stopped helping. */
  private stopped: boolean;

  private readonly frames = new Float64Array(CALIBRATION_FRAMES);
  private filled = 0;
  private baseline = 0;

  private average = 0;
  private primed = false;
  private slowFor = 0;
  /** The average that brought on the last step, or 0 before there has been one. */
  private lastTrip = 0;

  /**
   * `level` is an index into `LEVELS`, normally from `startingLevel`.
   *
   * `pixelRatio` is the ratio the canvas is drawn at now. Where that is
   * already `LOW_DPR` or under there is nothing to lower, and the first step
   * asked for is a level. Left out, a pixel-ratio step is assumed to exist.
   */
  constructor(level: number, options: { pixelRatio?: number } = {}) {
    this.current = Number.isFinite(level) ? Math.min(LAST, Math.max(0, Math.round(level))) : 0;
    const memory = recall();
    this.lowered = memory.dpr;
    this.stopped = memory.stopped;
    const ratio = options.pixelRatio;
    this.ratioLeft = !memory.dpr && !(ratio !== undefined && ratio <= LOW_DPR);
  }

  /** Index into `LEVELS`. */
  get level(): number {
    return this.current;
  }

  /** Side of the state texture at the current level. */
  get size(): number {
    return LEVELS[this.current];
  }

  /**
   * True once the pixel ratio has been lowered in this session, by this
   * governor or by one on an earlier page load. A caller starting up finds it
   * already true in the second case, and lowers the ratio before its first
   * frame.
   */
  get dprLowered(): boolean {
    return this.lowered;
  }

  /** The machine's frame time with the points hidden, in milliseconds. 0 until it has been measured. */
  get base(): number {
    return this.baseline;
  }

  /**
   * Feed one frame drawn with the points hidden. `deltaMs` is the time since
   * the previous frame. The first thirty decide `base`, and after that the
   * call changes nothing until `recalibrate`.
   *
   * A hidden frame also ends any run of slow ones, like an inactive `sample`.
   */
  calibrate(deltaMs: number): void {
    this.forget();
    if (this.baseline > 0 || !Number.isFinite(deltaMs) || deltaMs <= 0) return;
    this.frames[this.filled] = deltaMs;
    this.filled += 1;
    if (this.filled < CALIBRATION_FRAMES) return;
    /* The median, so the frames on which a shader compiled or a texture went
       up, which fall under the same cover, do not pass for the machine's pace. */
    this.frames.sort();
    const mid = CALIBRATION_FRAMES / 2;
    this.baseline = (this.frames[mid - 1] + this.frames[mid]) / 2;
  }

  /**
   * Throw the measurement away and take it again from the next hidden frames.
   * For when the tab comes back from the background: the display, the power
   * mode or the frame cap may all be different from what was measured.
   */
  recalibrate(): void {
    this.filled = 0;
    this.baseline = 0;
    this.forget();
  }

  /**
   * Feed one frame drawn with the points showing, and learn what to give up.
   *
   * `deltaMs` is the time since the previous frame, in milliseconds. `active`
   * is whether this frame says anything about the body: pass false while the
   * body is absent, the tab is hidden or something is covering the page. A
   * frame that does not count also ends the run of slow ones, since frames
   * either side of a pause are not consecutive in any sense that matters.
   *
   * The answer is `'hold'` on all but a few frames of a session. Slow means
   * the running average is over both 21 ms and 1.35 times `base`, and a step
   * is asked for when it has been slow for 1.5 s without a break. That is
   * counted in the time the slow frames took and not in how many there were,
   * so a machine at fifteen frames a second waits the same second and a half
   * as one at forty. (A frame counts for 100 ms at most, here as in the
   * average.) The first step is `'dpr'`, every later one `'level'`, and by
   * the time `'level'` is returned `level` and `size` already say what to
   * build. Once nothing is left to give up, or a step has turned out to buy
   * nothing, it is `'hold'` for good.
   */
  sample(deltaMs: number, active: boolean): GovernorStep {
    if (this.stopped) return 'hold';
    // The pixel ratio lowered and the last rung reached: there is nothing left to give up.
    if (!this.ratioLeft && this.current >= LAST) return 'hold';

    if (!active || this.baseline <= 0 || !Number.isFinite(deltaMs) || deltaMs <= 0) {
      this.forget();
      return 'hold';
    }

    const ms = Math.min(deltaMs, CEILING_MS);
    this.average = this.primed ? this.average + (ms - this.average) * SMOOTHING : ms;
    this.primed = true;
    const line = Math.max(SLOW_MS, SLOW_RATIO * this.baseline);
    this.slowFor = this.average > line ? this.slowFor + ms : 0;
    if (this.slowFor < PATIENCE_MS) return 'hold';

    const average = this.average;
    // Whatever is drawn next is judged on its own frames, not on the ones that condemned this.
    this.forget();

    /* A step worth taking shows in the frame time. If frames are as long now
       as when the last step was asked for, it was not the body that made them
       long (most likely a frame cap that came on after the measurement), and
       giving up more of it would buy nothing either.

       The comparison needs an average that can move. One at the ceiling
       cannot: every frame is counted as the ceiling's worth however long it
       really was, so nothing gained shows through it. A machine that slow is
       no capped display, and is given everything there is to give. */
    const comparable = this.lastTrip > 0 && this.lastTrip < SATURATED * CEILING_MS;
    if (comparable && average > this.lastTrip * (1 - WORTHWHILE)) {
      this.stopped = true;
      this.save();
      return 'hold';
    }
    this.lastTrip = average;

    if (this.ratioLeft) {
      this.ratioLeft = false;
      this.lowered = true;
      this.save();
      return 'dpr';
    }
    this.current += 1;
    this.save();
    return 'level';
  }

  private forget(): void {
    this.average = 0;
    this.primed = false;
    this.slowFor = 0;
  }

  private save(): void {
    /* Never a better rung than the session already holds: a governor started
       above the remembered one must not raise it by writing its own. */
    const level = Math.max(this.current, recall().level);
    remember({ level, dpr: this.lowered, stopped: this.stopped });
  }
}
