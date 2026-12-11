import type { FlowSim } from './flow';

/** Colours and faces, read off the live page so the canvas can never disagree with the CSS. */
export interface ReelTheme {
  ink: string;
  ink3: string;
  accent: string;
  /** Resolved font-family strings. next/font hashes the names, so these come from computed style. */
  label: string;
  display: string;
}

/** Every word the canvas draws, in the visitor's language. */
export interface ReelCopy {
  queue: string;
  throughput: string;
  bottleneck: string;
  layers: string[];
  /** The counter's unit, as in "WEEK / 02". */
  week: string;
  /** One week's name under the timeline, with `{n}` for its number. */
  weekOf: string;
  deploy: string;
  mvp: string;
}

/** One target per point, per formation. Structure of arrays, so the frame loop stays in typed memory. */
export interface Targets {
  x: Float32Array;
  y: Float32Array;
  /** Radius, CSS px. */
  r: Float32Array;
  /** Opacity, 0..1. */
  a: Float32Array;
  /** 0 ink, 1 walnut. Interpolated, so a point can warm on its way somewhere. */
  c: Float32Array;
}

export function makeTargets(n: number): Targets {
  return {
    x: new Float32Array(n),
    y: new Float32Array(n),
    r: new Float32Array(n),
    a: new Float32Array(n),
    c: new Float32Array(n),
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a formation is told about the frame it is composing into. */
export interface Layout {
  W: number;
  H: number;
  /** Points available, including the walnut one at index 0. */
  N: number;
  portrait: boolean;
  /** Frame padding, px. */
  pad: number;
  /**
   * Scale for everything set in px rather than as a share of the frame: type,
   * leaders, the walnut point. 1 on the live frame, smaller on a storyboard
   * card, where the same constants would crowd the drawing.
   */
  unit: number;
  /** Radius of the walnut point, px. The same in every shot. */
  hero: number;
  /** Canvas type sizes, px: the sans labels, and the figures set beside them. */
  type: { label: number; figure: number };
  /**
   * Nothing is laid over this frame: no caption in its corner, no readout
   * along its top. True of a storyboard still, whose caption is set under
   * the card. Shots that compose beside the caption take the whole frame.
   */
  bare: boolean;
  /** The corner the caption occupies. Compositions keep out of it. */
  caption: Rect;
  /** The vertical band the art may use without meeting the caption. */
  band: { top: number; bottom: number };
  /**
   * The part of the drawing that is on screen, in the drawing's own
   * coordinates. The push-in narrows it as a shot is scrolled through, so
   * whatever has to stand at the frame's edge reads its place from here. The
   * engine keeps it current, frame by frame.
   */
  view: { left: number; right: number };
  /** Whether the flow shots keep their readouts at strength through the release. */
  holdReadouts: boolean;
  theme: ReelTheme;
  copy: ReelCopy;
  /** The one physical simulation, shared by both flow shots. */
  sim: FlowSim;
}

/**
 * A shot's picture.
 *
 * `targets` says where every point wants to be; the engine owns getting them
 * there, on springs. `overlay` draws the vector annotation that goes with the
 * points, in two passes: under them (structure) and over them (things that
 * must stay legible, like a cursor). It is handed two opacities: `vis` for
 * the drawing itself, and `notes` for the words and figures set on it, which
 * the engine clears ahead of a cut.
 */
export interface Formation {
  kind: 'flow' | 'shape';
  /** Spring stiffness and damping ratio the points settle with in this shot. */
  stiffness: number;
  damping: number;
  /**
   * How far the cursor may part this shot's points, 0..1. Left out, it is 1.
   * A chart sets 0: a column bent out of line reads as broken data.
   */
  repel?: number;
  /**
   * The shot's subject: the point the picture closes in on as the shot is
   * scrolled through. Left out, it is the middle of the art band.
   */
  focus?: { x: number; y: number };
  layout(L: Layout): void;
  targets(s: number, t: number, out: Targets): void;
  overlay(
    g: CanvasRenderingContext2D,
    s: number,
    t: number,
    layer: 0 | 1,
    vis: number,
    notes: number
  ): void;
  /** Flow shots set the simulation's parameters from their own local progress. */
  configure?(sim: FlowSim, s: number): void;
}
