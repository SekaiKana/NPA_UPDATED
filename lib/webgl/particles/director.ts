import { readGrounds, type GroundRect } from './grounds';
import type { ShapeKey } from './shapes/types';

/**
 * Where the particle body is, and what it is drawing, at any scroll position.
 *
 * A page marks the places the body should be with anchors: a slot in the
 * layout, the shape the body holds there, and how present it is. The director
 * turns the set of anchors and the scroll position into one answer per frame.
 * At an anchor the body is locked to the slot, wherever the layout has put
 * that slot this frame. Between two anchors that are close it travels, and its
 * drawing pours from one shape into the next. Between two that are far apart
 * it does not travel at all: it fades where it was and gathers again where it
 * is wanted next.
 *
 * A module-level store, for the same reason as the glass registry: the Stage
 * lives in a separate reconciler root, and nothing here should ever cause a
 * render. Rects are read live on every call and never cached, so a value
 * derived from them cannot be a frame stale or skip a state on a dropped frame.
 * One thing only is carried from call to call: which ground a slot was on,
 * for the time it spends too far above the screen to ask (see `measure`).
 *
 * No React and no three in here, and nothing touches the DOM until a function
 * is called, so the module is safe to import on the server.
 */

export interface AnchorOptions {
  /** Unique on the page. */
  id: string;
  shape: ShapeKey;
  /** 0..1, default 1. */
  presence?: number;
  /** Body radius = fit * min(slot width, slot height) / 2. Default 1. */
  fit?: number;
  /**
   * The box that decides WHEN this anchor is in place. Default: the slot
   * itself. A sticky slot needs one (the list it rides beside), because its
   * own rect stops moving while it is stuck and so cannot say where it is on
   * the page. The anchor is in place from the moment the top of this box
   * reaches the line a visitor reads at until its bottom leaves that line.
   */
  range?: HTMLElement | null;
  /**
   * For a slot without a range: the body is in place while the slot's centre
   * is between these two shares of the viewport's height (first the lower one
   * it enters at, then the higher one it leaves at), e.g. [0.7, 0.38].
   */
  span?: [number, number];
}

/** What a slot sits on: one of the page's ink bands, or the bone page. */
export type Ground = 'ink' | 'bone';

export interface BodyFrame {
  /** False when no anchor is usable; the body should then not be drawn. */
  active: boolean;
  /** The shape being left and the shape being arrived at. The same whenever the body is not travelling. */
  from: ShapeKey;
  to: ShapeKey;
  /** 0..1 between them. 0 whenever the body is not travelling. */
  mix: number;
  /** Centre of the body, CSS px in viewport coordinates. */
  x: number;
  y: number;
  /** CSS px. */
  radius: number;
  /** 0..1, how strongly the body is drawn. In a far gap this is all that changes. */
  presence: number;
  /** The id of the anchor whose own stretch of scroll this is, or null anywhere between two. */
  inPlace: string | null;
  /**
   * The id of the anchor whose slot the body is following: the one in place
   * or, in a far gap, the one it is fading at or gathering at. Null while the
   * body travels, when its place is a blend of two slots.
   */
  station: string | null;
  /**
   * The id of the first anchor down the page, null when there is none. It
   * changes when another page's anchors take over, which nothing else here
   * tells apart from a scroll: the caller's cue to gather the body afresh
   * instead of dragging it to a slot on a page it was never on.
   */
  first: string | null;
  /** The ground under the slot the body is locked to or, while it travels, the one it is heading for. */
  ground: Ground;
  /**
   * True in a gap the body does not travel across. It stays locked to a slot
   * (see `station`) and only its presence changes, and at the middle of the
   * gap, with nothing showing, it changes slots.
   */
  far: boolean;
  /**
   * How many times `setAnchorShape` has changed the drawing of the anchor the
   * body is locked to or heading for. When this moves between two frames with
   * the same `station`, the drawing was swapped where the body stands, and the
   * body should be told (`ParticleBody.switchTarget`) so that what was printed
   * lifts and fades instead of blinking out.
   */
  switchId: number;
}

export interface ViewState {
  /** Viewport size, CSS px. */
  width: number;
  height: number;
  /**
   * The window's own scroll position, CSS px: the one the rects are laid out
   * at this frame, rubber band included, and not a smoothed or a target value.
   * It is what turns a live rect back into a place on the page.
   */
  scrollY: number;
  /** The furthest the page can scroll: document height less the viewport's. */
  maxScroll: number;
}

type Listener = () => void;

interface Anchor {
  /** Registration order, which settles ties between stations that start level. */
  order: number;
  id: string;
  slot: HTMLElement;
  /** Null when the slot speaks for itself. */
  range: HTMLElement | null;
  /** Whether the two numbers below are in force. */
  spanned: boolean;
  spanEnter: number;
  spanLeave: number;
  shape: ShapeKey;
  presence: number;
  fit: number;
  switchId: number;
  /** The ground the slot was on when that could last be read. */
  ink: boolean;
}

/* An array rather than a map keyed by id. Two registrations can briefly share
   an id (a route change, or a strict-mode remount), and each must be undone by
   its own cleanup without taking the other with it. */
const anchors: Anchor[] = [];
const listeners = new Set<Listener>();
let nextOrder = 1;

/* How often each id has had its drawing swapped. Kept by id and not by
   registration: a slot that registers again under its own id (a new fit at a
   breakpoint, a remount) is still the same place on the page, and a count
   starting over would read as one more swap. */
const switches = new Map<string, number>();

/** Bumped when the set of anchors or one of their shapes changes, never when they move. */
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* Edges that meet are a step, not a division by zero: a fade given no room
   is simply over. */
const smoothstep = (edge0: number, edge1: number, x: number) => {
  if (edge1 <= edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function createBodyFrame(): BodyFrame {
  // 'dust' is the body with nothing to say, which is the truth before the first frame.
  return {
    active: false,
    from: 'dust',
    to: 'dust',
    mix: 0,
    x: 0,
    y: 0,
    radius: 0,
    presence: 0,
    inPlace: null,
    station: null,
    first: null,
    ground: 'bone',
    far: false,
    switchId: 0,
  };
}

export function registerAnchor(slot: HTMLElement, options: AnchorOptions): () => void {
  const presence = options.presence ?? 1;
  const fit = options.fit ?? 1;
  // A range that is the slot itself adds nothing: the slot already speaks for itself.
  const range = options.range && options.range !== slot ? options.range : null;
  // A span is for a slot without a range. Beside one it is ignored.
  const spanEnter = range ? NaN : (options.span?.[0] ?? NaN);
  const spanLeave = range ? NaN : (options.span?.[1] ?? NaN);
  /* A slot that registers again (a new fit at a breakpoint) may be off above
     the screen as it does, where its ground cannot be read. What the earlier
     registration knew of it still holds. */
  let ink = false;
  for (const known of anchors) {
    if (known.slot === slot) ink = known.ink;
  }
  const anchor: Anchor = {
    order: nextOrder++,
    id: options.id,
    slot,
    range,
    spanned: Number.isFinite(spanEnter) && Number.isFinite(spanLeave),
    spanEnter,
    spanLeave,
    shape: options.shape,
    presence: Number.isFinite(presence) ? clamp(presence, 0, 1) : 1,
    fit: Number.isFinite(fit) && fit > 0 ? fit : 1,
    switchId: switches.get(options.id) ?? 0,
    ink,
  };
  anchors.push(anchor);
  emit();

  return () => {
    const index = anchors.indexOf(anchor);
    if (index === -1) return;
    anchors.splice(index, 1);
    emit();
  };
}

/**
 * Change what an anchor draws, e.g. to the row being read. Unknown ids are
 * ignored, and so is the shape the anchor already has: only a real change
 * counts as a swap (`BodyFrame.switchId`).
 */
export function setAnchorShape(id: string, shape: ShapeKey): void {
  let changed = false;
  for (const anchor of anchors) {
    if (anchor.id !== id || anchor.shape === shape) continue;
    anchor.shape = shape;
    changed = true;
  }
  if (!changed) return;

  const count = (switches.get(id) ?? 0) + 1;
  switches.set(id, count);
  for (const anchor of anchors) {
    if (anchor.id === id) anchor.switchId = count;
  }
  // The Stage warms shapes ahead of need, so it has to hear about a new one.
  emit();
}

/** Presence is read every frame, so changing it needs no announcement. */
export function setAnchorPresence(id: string, presence: number): void {
  if (!Number.isFinite(presence)) return;
  for (const anchor of anchors) {
    if (anchor.id === id) anchor.presence = clamp(presence, 0, 1);
  }
}

export function getAnchorVersion(): number {
  return version;
}

export function subscribeAnchors(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Every shape a registered anchor asks for, once each, in registration order. */
export function listShapesInUse(): ShapeKey[] {
  const keys: ShapeKey[] = [];
  for (const anchor of anchors) {
    if (!keys.includes(anchor.shape)) keys.push(anchor.shape);
  }
  return keys;
}

/* ---------------------------------------------------------------------------
 * Stations.
 *
 * Each usable anchor becomes a station: a stretch of scroll, [enter, leave],
 * over which the body is locked to that anchor's slot. Which stretch depends
 * on what the anchor was given.
 *
 *   A range   From the top of the range reaching the line a visitor reads at
 *             until its bottom leaves that line. The drawing has arrived by
 *             the time the first row is read and stays until the last one has
 *             been. Centring the range instead would bring the body in only
 *             once the list's top had reached the top of the screen.
 *   A span    While the slot's centre is between two heights on the screen.
 *   Neither   The focal line is the middle of the viewport. A slot no taller
 *             than the viewport is in place at the one scroll position that
 *             centres it, so its station is a single point. A taller one is
 *             in place from its top reaching the top of the viewport until
 *             its bottom reaches the bottom.
 *
 * Both ends are clamped to what the page can actually scroll to, which is what
 * lets the body arrive in a footer that can never reach the middle of the
 * screen.
 * ------------------------------------------------------------------------ */

/** Where a visitor reads, as a share of the viewport's height. The Caliper marks the same line. */
const READING_LINE = 0.42;

interface Station {
  anchor: Anchor;
  /** Document top of the box that decides when, which is what orders the stations. */
  top: number;
  enter: number;
  leave: number;
  /** The slot as it is laid out this frame: centre and radius, CSS px, viewport coordinates. */
  x: number;
  y: number;
  radius: number;
  /** Whether the slot's centre lies on an ink band. */
  ink: boolean;
}

/* Scratch, reused on every call so resolving allocates nothing but the rects
   the browser hands back. */
const stations: Station[] = [];
const bands: GroundRect[] = [];

function measure(scrollY: number, viewHeight: number, maxScroll: number): number {
  /* Every band from the top of the screen down, however far below the fold.
     A station still a screen away must already know its ground, or the way
     the body travels toward it would change the moment its band came into
     view. */
  const bandCount = readGrounds(Number.POSITIVE_INFINITY, bands);
  let count = 0;

  for (const anchor of anchors) {
    /* A slot hidden at this breakpoint measures as nothing, and that is the
       whole mechanism by which it drops out: no media queries in script. */
    const slot = anchor.slot.getBoundingClientRect();
    if (slot.width <= 0 || slot.height <= 0) continue;
    const y = slot.top + slot.height / 2;

    // Live rects are in viewport coordinates. The page's own are those plus the scroll.
    let top = slot.top + scrollY;
    let enter: number;
    let leave: number;
    if (anchor.range) {
      const range = anchor.range.getBoundingClientRect();
      if (range.width <= 0 || range.height <= 0) continue;
      const line = READING_LINE * viewHeight;
      top = range.top + scrollY;
      enter = top - line;
      leave = range.bottom + scrollY - line;
    } else if (anchor.spanned) {
      const centre = y + scrollY;
      enter = centre - anchor.spanEnter * viewHeight;
      leave = centre - anchor.spanLeave * viewHeight;
    } else {
      const focal = 0.5 * viewHeight;
      const k = Math.min(slot.height / 2, focal);
      enter = top + k - focal;
      leave = slot.bottom + scrollY - k - focal;
    }
    enter = clamp(enter, 0, maxScroll);
    leave = clamp(leave, enter, maxScroll);

    /* Which ground the slot sits on: the ink band, if any, under its centre.
       Bands run the full width, so only the height is asked, as in the body's
       own shader. The registry does not report a band that has scrolled off
       above the screen, so for a slot whose centre is up there, finding no
       band proves nothing and the last answer stands. It was read while the
       slot could be seen, and a slot does not change grounds by being
       scrolled past. */
    let ink = false;
    for (let i = 0; i < bandCount; i += 1) {
      if (y >= bands[i].top && y <= bands[i].bottom) ink = true;
    }
    if (ink || y > 0) anchor.ink = ink;

    let station = stations[count];
    if (!station) {
      station = { anchor, top: 0, enter: 0, leave: 0, x: 0, y: 0, radius: 0, ink: false };
      stations[count] = station;
    }
    station.anchor = anchor;
    station.top = top;
    station.enter = enter;
    station.leave = leave;
    station.x = slot.left + slot.width / 2;
    station.y = y;
    station.radius = (anchor.fit * Math.min(slot.width, slot.height)) / 2;
    station.ink = anchor.ink;

    /* Insertion sort by where the deciding box starts on the page,
       registration order settling ties. There are a handful of anchors at
       most, and they arrive nearly sorted. */
    let i = count;
    while (i > 0) {
      const before = stations[i - 1];
      if (before.top < top || (before.top === top && before.anchor.order < anchor.order)) break;
      stations[i] = before;
      i -= 1;
    }
    stations[i] = station;
    count += 1;
  }

  /* Entries past the end still point at anchors from an earlier call, and
     through them at elements of a page that may since have been unmounted.
     Dropping them is what lets that page be collected. */
  if (stations.length > count) stations.length = count;
  return count;
}

/* ---------------------------------------------------------------------------
 * Resolution.
 *
 * On a station the body is locked to its slot. In the gap between two it does
 * one of two things.
 *
 * A near gap it travels. On one ground the journey is the point's: the old
 * drawing lets go where it stands over the first third, the body then moves
 * across with nothing of it showing on the page but the point, and the new
 * drawing gathers where it is to be over the last third. (Moved while it was
 * still whole, a ring slid across the words it had been drawn round; faded
 * out and in instead, the point vanished from one place and appeared in
 * another.) When the two slots sit on different grounds the pour is held
 * back: the body first rides down the page with the old drawing whole, so
 * that the edge between ink and paper passes through a finished picture, and
 * only then lets go and moves across.
 *
 * A far gap it does not travel. Dragging a cloud across a screen and a half
 * of somebody else's content is not a transition. The body fades where it is,
 * is absent, and gathers again at the next slot. An anchor with no presence
 * makes any gap beside it far, and is never somewhere to be: the body keeps
 * to the other slot for the whole of that gap.
 * ------------------------------------------------------------------------ */

/** A gap longer than this many viewport heights is not travelled. */
const FAR_GAP = 1.5;
/** A fade takes this share of a far gap at each end, */
const FADE_SHARE = 0.35;
/** and never more than this many viewport heights of scroll. */
const FADE_MOST = 0.6;

function lock(station: Station, out: BodyFrame): BodyFrame {
  const anchor = station.anchor;
  out.active = true;
  out.from = anchor.shape;
  out.to = anchor.shape;
  out.mix = 0;
  out.x = station.x;
  out.y = station.y;
  out.radius = station.radius;
  out.presence = anchor.presence;
  out.inPlace = anchor.id;
  out.station = anchor.id;
  out.ground = station.ink ? 'ink' : 'bone';
  out.far = false;
  out.switchId = anchor.switchId;
  return out;
}

function between(a: Station, b: Station, scroll: number, viewHeight: number, out: BodyFrame): BodyFrame {
  const gap = b.enter - a.leave;
  const d = scroll - a.leave;
  const pA = a.anchor.presence;
  const pB = b.anchor.presence;

  if (gap > FAR_GAP * viewHeight || pA <= 0 || pB <= 0) {
    const fade = Math.min(FADE_SHARE * gap, FADE_MOST * viewHeight);
    // With one of the two absent, the other has the body for the whole gap.
    const leaving = (pA > 0) === (pB > 0) ? d < gap / 2 : pA > 0;
    if (leaving) {
      lock(a, out);
      out.presence = pA * (1 - smoothstep(0, fade, d));
    } else {
      lock(b, out);
      out.presence = pB * smoothstep(gap - fade, gap, d);
    }
    out.inPlace = null;
    out.far = true;
    return out;
  }

  const t = d / gap;
  const eased = smoothstep(0, 1, t);
  const crossing = a.ink !== b.ink;
  /* Across an edge the body keeps its place on the page and its size until the
     second half. On one ground it keeps them until the drawing has let go, and
     has them again before the next one gathers. */
  const shift = crossing ? smoothstep(0.5, 1, t) : smoothstep(0.33, 0.67, t);

  out.active = true;
  out.from = a.anchor.shape;
  out.to = b.anchor.shape;
  /* On one ground the pour is in two halves with a rest between: grains leave
     over the first four tenths and land over the last four, and in between
     every one of them is in flight, which on the page is not drawn. */
  out.mix = crossing
    ? smoothstep(0.55, 0.95, t)
    : 0.5 * smoothstep(0, 0.4, t) + 0.5 * smoothstep(0.6, 1, t);
  out.x = lerp(a.x, b.x, shift);
  /* Down the page in step with the scroll, not eased: the band's edge then
     passes through the drawing at one steady rate, where an ease would have
     it hang there at the start. */
  out.y = lerp(a.y, b.y, crossing ? t : shift);
  out.radius = lerp(a.radius, b.radius, shift);
  out.presence = lerp(pA, pB, eased);
  out.inPlace = null;
  out.station = null;
  out.ground = b.ink ? 'ink' : 'bone';
  out.far = false;
  out.switchId = b.anchor.switchId;
  return out;
}

/**
 * Where the body is this frame. Writes into `out` and returns it.
 *
 * With no usable anchor the body is switched off: `active` false, `presence`
 * 0, and no anchor named. Its shapes, its place and its ground are left as
 * they were, so whatever fades it out is still fading the thing that was
 * there.
 */
export function resolveBody(view: ViewState, out: BodyFrame): BodyFrame {
  const scrollY = Number.isFinite(view.scrollY) ? view.scrollY : 0;
  const viewHeight = view.height > 0 ? view.height : 0;
  const maxScroll = view.maxScroll > 0 ? view.maxScroll : 0;

  const count = measure(scrollY, viewHeight, maxScroll);
  if (count === 0) {
    out.active = false;
    out.presence = 0;
    out.inPlace = null;
    out.station = null;
    out.first = null;
    out.far = false;
    return out;
  }

  /* Rects are measured with the scroll as it is, rubber band and all. The
     stations are then asked about a scroll held to what the page can reach,
     so pulling past either end cannot turn up a different station. */
  const scroll = clamp(scrollY, 0, maxScroll);
  const first = stations[0];
  const last = stations[count - 1];
  out.first = first.anchor.id;

  /* The ends first, and the top before the bottom: where several stations are
     clamped onto one end of the page, the page opens on the first of them and
     closes on the last. */
  if (scroll <= first.enter) return lock(first, out);
  if (scroll >= last.leave) return lock(last, out);

  for (let i = 0; i < count - 1; i += 1) {
    const here = stations[i];
    const next = stations[i + 1];
    // A station holds until its own end, even where the next one has already begun.
    if (scroll <= here.leave) return lock(here, out);
    if (scroll < next.enter) return between(here, next, scroll, viewHeight, out);
  }
  return lock(last, out);
}

/* ---------------------------------------------------------------------------
 * Calm zones.
 *
 * A line of type registers its own box, and the loose grains behind it are
 * drawn at a fraction of their strength. That is what lets the body's stray
 * grains roam the whole stage without ever sitting between a reader and a
 * word. A zone is a rectangle with a soft edge measured in the type's own
 * ems, so a headline is given more room than a standfirst without anyone
 * saying so.
 * ------------------------------------------------------------------------ */

/** How many numbers `readCalm` writes for each zone. */
export const CALM_STRIDE = 6;

/** Mirrors the size of the uniform array in the body's shader (`MAX_CALM`). */
const CALM_ZONES = 6;
/** How far past the box the grains are fully quietened, in ems of the type inside it. */
const CALM_PAD = 0.12;
/** And over how much more they come back to full strength. */
const CALM_FALL = 0.5;
/** What an em is taken to be where the type's size cannot be read. */
const CALM_EM = 16;

interface CalmZone {
  el: HTMLElement;
  /** Font size of the type, CSS px. */
  em: number;
}

let nextCalmId = 1;
/* Keyed by registration, not by element, so two registrations of one element
   are each undone by their own cleanup. */
const calm = new Map<number, CalmZone>();
/** Scratch: how far each zone written so far is from the body. */
const calmDistance = new Float64Array(CALM_ZONES);

function fontSize(el: HTMLElement): number {
  if (typeof getComputedStyle !== 'function') return CALM_EM;
  const size = parseFloat(getComputedStyle(el).fontSize);
  return Number.isFinite(size) && size > 0 ? size : CALM_EM;
}

export function registerCalm(el: HTMLElement): () => void {
  const id = nextCalmId++;
  const zone: CalmZone = { el, em: fontSize(el) };
  calm.set(id, zone);

  /* The size of the type is read now and again whenever the box changes
     size, never in the frame loop: a computed style asked for every frame is
     a style recalculation every frame. Type set in viewport units changes
     size with the window, and its box changes with it. */
  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      zone.em = fontSize(el);
    });
    observer.observe(el);
  }

  return () => {
    observer?.disconnect();
    observer = null;
    calm.delete(id);
  };
}

/**
 * Writes the calm zones on screen into `out`, `CALM_STRIDE` numbers each, and
 * returns how many it wrote (six at most, fewer if `out` is short):
 *
 *   centre x, centre y, half width, half height, pad, fall
 *
 * all in CSS px, viewport coordinates. The first four are the box of the type
 * itself. Relief is full inside the box grown by `pad` on every side and falls
 * to nothing over the next `fall`: 0.12 and 0.5 of the type's font size. It is
 * the order `ParticleBody.setCalm` takes them in, which wants device px.
 *
 * Nearest the body first, measured from the centre last published with
 * `publishBodyState` to the box, so that when a screen holds more zones than
 * the body can take, the ones left out are the ones furthest from any grain.
 */
export function readCalm(out: Float32Array): number {
  if (typeof window === 'undefined') return 0;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const room = Math.min(CALM_ZONES, Math.floor(out.length / CALM_STRIDE));
  let count = 0;

  for (const zone of calm.values()) {
    const rect = zone.el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const halfW = rect.width / 2;
    const halfH = rect.height / 2;
    const cx = rect.left + halfW;
    const cy = rect.top + halfH;
    const pad = CALM_PAD * zone.em;
    const fall = CALM_FALL * zone.em;

    // Off screen means all of it, soft edge included.
    const reachX = halfW + pad + fall;
    const reachY = halfH + pad + fall;
    if (cx + reachX <= 0 || cx - reachX >= width || cy + reachY <= 0 || cy - reachY >= height) continue;

    // From where the body was last drawn (the store at the foot of this file) to the box.
    const dx = Math.max(Math.abs(bodyState.x - cx) - halfW, 0);
    const dy = Math.max(Math.abs(bodyState.y - cy) - halfH, 0);
    const distance = dx * dx + dy * dy;

    /* Insertion into the few already written, nearest first, a later zone
       going behind an earlier one at the same distance. One that would land
       past the end is further off than everything kept, and is dropped. */
    let at = count;
    while (at > 0 && calmDistance[at - 1] > distance) at -= 1;
    if (at >= room) continue;
    const kept = Math.min(count + 1, room);
    calmDistance.copyWithin(at + 1, at, kept - 1);
    out.copyWithin((at + 1) * CALM_STRIDE, at * CALM_STRIDE, (kept - 1) * CALM_STRIDE);

    const o = at * CALM_STRIDE;
    calmDistance[at] = distance;
    out[o] = cx;
    out[o + 1] = cy;
    out[o + 2] = halfW;
    out[o + 3] = halfH;
    out[o + 4] = pad;
    out[o + 5] = fall;
    count = kept;
  }
  return count;
}

/* ---------------------------------------------------------------------------
 * Pulses.
 *
 * Something on the page that wants the body to answer (a message sent) leaves
 * a pulse here, and the Stage collects it on its next frame. Kept as a single
 * number rather than a queue: two pulses inside one frame are one event to
 * the eye, and the stronger of them is the one to show.
 * ------------------------------------------------------------------------ */

let pendingPulse = 0;

export function pulse(strength = 1): void {
  if (!(strength > 0)) return;
  if (strength > pendingPulse) pendingPulse = strength;
}

/** The strongest pulse since the last call, or 0. Taking it clears it. */
export function takePulse(): number {
  const strongest = pendingPulse;
  pendingPulse = 0;
  return strongest;
}

/* ---------------------------------------------------------------------------
 * Body state.
 *
 * `resolveBody` says where the body is asked to be. This is where it was
 * actually drawn: the Stage publishes it once a frame, after its own easing
 * and its own reasons for hiding the body, and the DOM side reads it (the
 * cursor, to know when it is over the drawing). One object, written in place:
 * nothing is allocated, nobody is notified, and nothing that renders React
 * may depend on it.
 * ------------------------------------------------------------------------ */

export interface BodyState {
  /** Centre of the body as drawn, CSS px in viewport coordinates. */
  x: number;
  y: number;
  /** CSS px. */
  radius: number;
  /** 0..1 as drawn. 0 whenever the body is not on screen, whatever the reason. */
  presence: number;
  /** The id of the anchor the body is in place at, or null between two. */
  inPlace: string | null;
  /** The drawing it is showing, or null when it shows none. */
  shape: ShapeKey | null;
  /** Where its one walnut point is on screen, CSS px in viewport coordinates. */
  beadX: number;
  beadY: number;
}

const bodyState: BodyState = {
  x: 0,
  y: 0,
  radius: 0,
  presence: 0,
  inPlace: null,
  shape: null,
  beadX: 0,
  beadY: 0,
};

/**
 * The Stage's side: once a frame, and once more with presence 0 when it stops
 * drawing the body for good. Copies the values and keeps no reference to
 * `next`.
 */
export function publishBodyState(next: Readonly<BodyState>): void {
  bodyState.x = next.x;
  bodyState.y = next.y;
  bodyState.radius = next.radius;
  bodyState.presence = next.presence;
  bodyState.inPlace = next.inPlace;
  bodyState.shape = next.shape;
  bodyState.beadX = next.beadX;
  bodyState.beadY = next.beadY;
}

/**
 * The body as last drawn. Always the same object, rewritten every frame, so
 * read it when the answer is needed and do not keep it.
 */
export function getBodyState(): Readonly<BodyState> {
  return bodyState;
}
