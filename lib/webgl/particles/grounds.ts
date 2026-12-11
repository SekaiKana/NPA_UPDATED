/**
 * Registry of the page's ink grounds: the sections that sit on a dark band.
 *
 * The ink itself is painted in the DOM, as a plate under the shared canvas
 * (`components/GroundPlates.tsx`), so that the canvas can show through the
 * section. It is never drawn in WebGL: a quad cannot be handed over to CSS
 * invisibly at a shutter, on a click or under a touch scroll, and a plate
 * needs no handing over. This module is how the parties find each other:
 *
 *   - a section registers itself (`registerGround`);
 *   - GroundPlates places a plate under it (`listGrounds`, `setGroundPlate`);
 *   - a shutter that is still opening a band says how far down the band's ink
 *     currently starts (`setGroundDrop`) and clips the plate it gets from
 *     `getGroundPlate` the way it clips the band;
 *   - the Stage and the particle body read the rects once a frame
 *     (`readGrounds`), so every grain knows whether it is being drawn over ink
 *     or over paper and can be light on one and ink on the other, split
 *     exactly at the edge, and so the spray is cut off where the ink begins;
 *   - the Stage reads the same bands column by column (`readGroundShapes`) to
 *     keep the field's wash off exactly the ink that is showing.
 *
 * A module-level store, like the glass registry and for the same reason: the
 * Stage is a separate reconciler root, layout stays in CSS, and rects that
 * change on every scroll frame are read in the loop rather than pushed through
 * React state.
 *
 * No React and no three in here, and nothing touches the DOM until a function
 * is called, so the module is safe to import on the server.
 */

/** The most bands on screen at once. Mirrors the uniform array in the body's fragment shader (`MAX_DARK_RECTS`). */
export const MAX_GROUNDS = 4;

/** CSS px, viewport coordinates. */
export interface GroundRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

type Listener = () => void;

let nextId = 1;
/* Keyed by registration, not by element, so two registrations of one element
   are each undone by their own cleanup. */
const grounds = new Map<number, HTMLElement>();
const listeners = new Set<Listener>();

/** How far below its own top a band's ink currently starts (a shutter still rising). */
const drops = new WeakMap<HTMLElement, number>();
/** The DOM plate painted under the canvas for a section, once there is one. */
const plates = new WeakMap<HTMLElement, HTMLElement>();

/** Bumped only when the SET of grounds changes, never when they move. */
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

export function registerGround(el: HTMLElement): () => void {
  const id = nextId++;
  grounds.set(id, el);
  emit();

  return () => {
    if (grounds.delete(id)) emit();
  };
}

/** Every registered section, once each, in registration order. For GroundPlates. */
export function listGrounds(): readonly HTMLElement[] {
  return [...new Set(grounds.values())];
}

/**
 * A shutter says how far below the section's top its ink currently starts, in
 * CSS px (the largest drop among its columns). 0 once the band is level.
 */
export function setGroundDrop(el: HTMLElement, px: number): void {
  if (px > 0) drops.set(el, px);
  else drops.delete(el);
}

/** The plate under the canvas for this section, or null before it is placed. */
export function getGroundPlate(el: HTMLElement): HTMLElement | null {
  return plates.get(el) ?? null;
}

/** GroundPlates only. */
export function setGroundPlate(el: HTMLElement, plate: HTMLElement | null): void {
  if (plate) plates.set(el, plate);
  else plates.delete(el);
}

export function getGroundVersion(): number {
  return version;
}

export function subscribeGrounds(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Fills `out[0..n)` with the grounds that intersect the viewport and returns
 * n. Entries of `out` are reused where they exist, so a caller that keeps the
 * array allocates nothing per frame. A ground with no size (hidden, or not
 * laid out yet) is skipped. A band whose shutter is still rising starts where
 * its ink does: the open part above is paper as far as the canvas is concerned.
 */
export function readGrounds(viewportHeight: number, out: GroundRect[]): number {
  let count = 0;
  for (const el of grounds.values()) {
    if (count >= MAX_GROUNDS) break;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const top = rect.top + (drops.get(el) ?? 0);
    if (top >= rect.bottom) continue;
    if (rect.bottom <= 0 || top >= viewportHeight) continue;

    let entry = out[count];
    if (!entry) {
      entry = { top: 0, bottom: 0, left: 0, right: 0 };
      out[count] = entry;
    }
    entry.top = top;
    entry.bottom = rect.bottom;
    entry.left = rect.left;
    entry.right = rect.right;
    count += 1;
  }
  return count;
}

/** How many columns a band's top edge is described in. The shutters have five. */
export const GROUND_COLUMNS = 5;

/** A band with the outline of its top edge. CSS px, viewport coordinates. */
export interface GroundShape extends GroundRect {
  /**
   * Per column, left to right across the band: how far below `top` the ink
   * starts there. All zero for a level band. `top` is the section's own top.
   */
  steps: number[];
}

/* What a shutter last wrote, and the steps read out of it, so the string is
   parsed once per change and not once per frame. */
const outlines = new WeakMap<HTMLElement, { clip: string; steps: number[] | null }>();

/* A horizontal position in percent followed by a drop in px: one corner of a
   shutter's stepped edge. The polygon's two closing corners are both in
   percent and do not match. */
const CORNER = /(-?\d*\.?\d+(?:e[-+]?\d+)?)%\s+(-?\d*\.?\d+(?:e[-+]?\d+)?)px/gi;

/**
 * The band's stepped top edge, read off the clip its shutter has put on it.
 *
 * A shutter clips its band to a polygon whose top edge is a row of steps, two
 * corners to a step (`ShutterEdge.draw`). Null when the band wears no clip, or
 * one that is not that shape.
 */
function outlineOf(el: HTMLElement): number[] | null {
  const clip = el.style.clipPath;
  const known = outlines.get(el);
  if (known && known.clip === clip) return known.steps;

  let steps: number[] | null = null;
  if (clip.startsWith('polygon(')) {
    const corners: number[] = [];
    for (const match of clip.matchAll(CORNER)) corners.push(Number(match[1]), Number(match[2]));
    if (corners.length >= 4 && corners.length % 4 === 0 && corners.every(Number.isFinite)) {
      steps = new Array<number>(GROUND_COLUMNS).fill(0);
      /* Resampled to a fixed number of columns. Where a column of ours spans
         two of the shutter's it takes the lower step: bone that is called ink
         only misses the wash, ink that is called bone gets tinted. */
      for (let i = 0; i < corners.length; i += 4) {
        const from = Math.min(corners[i], corners[i + 2]) / 100;
        const to = Math.max(corners[i], corners[i + 2]) / 100;
        const drop = Math.max(0, corners[i + 1], corners[i + 3]);
        for (let c = 0; c < GROUND_COLUMNS; c += 1) {
          const left = c / GROUND_COLUMNS;
          const right = (c + 1) / GROUND_COLUMNS;
          if (to > left + 1e-4 && from < right - 1e-4) steps[c] = Math.max(steps[c], drop);
        }
      }
    }
  }
  outlines.set(el, { clip, steps });
  return steps;
}

/**
 * The same bands as the field's wash needs them, which is not quite how the
 * points need them. Same `out` convention as `readGrounds`.
 *
 * A shutter publishes one drop for five columns, so while it rises the columns
 * already up are ink above the line `readGrounds` draws. A wash laid there
 * tints them for as long as the last column takes. So the wash is given the
 * band's real outline, column by column, read off the clip the shutter wrote;
 * where there is a drop and no clip to read it from, every column takes the
 * published drop.
 *
 * A band also counts from `reach` px before it comes on screen, at either end:
 * the wash keeps a margin from the ink while the page is moving.
 */
export function readGroundShapes(viewportHeight: number, reach: number, out: GroundShape[]): number {
  const margin = Math.max(0, reach);
  let count = 0;
  for (const el of grounds.values()) {
    if (count >= MAX_GROUNDS) break;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.bottom <= -margin || rect.top >= viewportHeight + margin) continue;

    let entry = out[count];
    if (!entry) {
      entry = { top: 0, bottom: 0, left: 0, right: 0, steps: new Array<number>(GROUND_COLUMNS).fill(0) };
      out[count] = entry;
    }
    entry.top = rect.top;
    entry.bottom = rect.bottom;
    entry.left = rect.left;
    entry.right = rect.right;

    const outline = outlineOf(el);
    const drop = drops.get(el) ?? 0;
    for (let c = 0; c < GROUND_COLUMNS; c += 1) entry.steps[c] = outline ? outline[c] : drop;
    count += 1;
  }
  return count;
}
