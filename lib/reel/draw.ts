/**
 * Canvas drawing helpers shared by every shot.
 *
 * The reel draws its annotations the way the rest of the site sets its
 * labels: the sans, semibold, sentence case, close to its natural tracking,
 * with any figure beside a label in the display face. Canvas has no
 * dependable `letterSpacing` across the browsers this site supports, so
 * tracking is done by hand, one glyph at a time, with the advance widths
 * cached per font.
 */

/** Tracking of the canvas labels, px: close to the face's own, as the DOM labels are. */
export const TRACK = 0.2;

const widthCache = new Map<string, number>();

function glyphWidth(g: CanvasRenderingContext2D, ch: string): number {
  const key = `${g.font}|${ch}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    w = g.measureText(ch).width;
    widthCache.set(key, w);
  }
  return w;
}

/** Width of a string set with manual tracking. */
export function trackedWidth(g: CanvasRenderingContext2D, text: string, tracking: number): number {
  let w = 0;
  for (const ch of text) w += glyphWidth(g, ch) + tracking;
  return Math.max(0, w - tracking);
}

/**
 * Draws a tracked label. `reveal` (0..1) types it on from the left, which is
 * how every annotation in the reel arrives: written, not faded.
 */
export function label(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: 'left' | 'right' | 'center' = 'left',
  reveal = 1
): number {
  const total = trackedWidth(g, text, tracking);
  let cx = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
  const chars = Array.from(text);
  const shown = reveal >= 1 ? chars.length : Math.floor(chars.length * reveal);
  for (let i = 0; i < shown; i += 1) {
    g.fillText(chars[i], cx, y);
    cx += glyphWidth(g, chars[i]) + tracking;
  }
  return total;
}

const DIGITS = '0123456789';

/** The widest digit in the current font: the cell every figure is set in. */
function figureCell(g: CanvasRenderingContext2D): number {
  const key = `${g.font}|cell`;
  let w = widthCache.get(key);
  if (w === undefined) {
    w = 0;
    for (const ch of DIGITS) w = Math.max(w, g.measureText(ch).width);
    widthCache.set(key, w);
  }
  return w;
}

/** Width of a readout set by `figures`. */
export function figuresWidth(g: CanvasRenderingContext2D, text: string): number {
  const cell = figureCell(g);
  let w = 0;
  for (const ch of text) w += DIGITS.includes(ch) ? cell : glyphWidth(g, ch);
  return w;
}

/**
 * Draws a readout with every digit centred in a cell of one width.
 *
 * That is tabular setting done by hand. The canvas has no control over a
 * font's figure style, and a live count whose digits each keep their own
 * advance shuffles sideways every time a 1 becomes an 8. Anything that is not
 * a digit, a unit for instance, keeps its natural advance. Returns the width.
 */
export function figures(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'right' = 'left'
): number {
  const cell = figureCell(g);
  const total = figuresWidth(g, text);
  let cx = align === 'left' ? x : x - total;
  for (const ch of text) {
    if (DIGITS.includes(ch)) {
      g.fillText(ch, cx + (cell - glyphWidth(g, ch)) / 2, y);
      cx += cell;
    } else {
      g.fillText(ch, cx, y);
      cx += glyphWidth(g, ch);
    }
  }
  return total;
}

/** Forgets cached advances. Called when the webfonts land and every width changes. */
export function resetGlyphCache() {
  widthCache.clear();
}

export function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  g.lineTo(x + rr, y + h);
  g.arcTo(x, y + h, x, y + h - rr, rr);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.closePath();
}

/**
 * Strokes the current path drawn on to `p` of its length.
 *
 * The line-dash trick: a dash as long as the whole path, offset so that only
 * the first `p` of it is inked. It is what makes a frame or an axis appear to
 * be drawn by a pen rather than faded in.
 */
export function strokeDrawn(g: CanvasRenderingContext2D, length: number, p: number) {
  if (p <= 0) return;
  if (p >= 1) {
    g.stroke();
    return;
  }
  g.setLineDash([length * p, length]);
  g.stroke();
  g.setLineDash([]);
}

/** A dimension-line end: the short perpendicular tick a draughtsman puts on each end. */
export function tick(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  horizontal: boolean,
  size: number
) {
  if (horizontal) {
    g.moveTo(x - size, y);
    g.lineTo(x + size, y);
  } else {
    g.moveTo(x, y - size);
    g.lineTo(x, y + size);
  }
}
