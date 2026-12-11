import { label, TRACK } from '../draw';
import { lerp, progress, rng, TAU } from '../math';
import type { Formation, Layout, Targets } from '../types';
import { sortKey } from './shared';

/* How far the name hangs under the letters, down to the foot of its own
   descenders, as a share of the letters' width. */
const NAME_DROP = 0.078;

/* The gap kept between the art and the caption under it, as a share of the
   frame's height. The engine keeps the same under the other shots. */
const CAPTION_GAP = 0.027;

/**
 * Shot 6: and yours.
 *
 * Everything condenses into the wordmark: "NPA" set in the site's own
 * Garamond, rasterised, and sampled on a regular grid so it prints as a
 * dot-matrix. Dot size follows local coverage, a halftone, which is what keeps
 * the serifs and the thin strokes from breaking up at this pitch.
 *
 * The walnut point, which has been the one constant through every shot, lands
 * last as the full stop. Neural Point: it was the point all along.
 *
 * The mark, its full stop and the name under it are one object, and that
 * object stands in the middle of the frame: the same room to its left as to
 * its right, and the same above it as between it and the caption. Set to the
 * right, beside the caption, the reel's closing picture read as off centre.
 */
export class MarkFormation implements Formation {
  readonly kind = 'shape' as const;
  readonly stiffness = 115;
  readonly damping = 0.58;
  /* The cursor presses on the mark without tearing it. At full strength a
     pointer resting mid-screen, which is where it is for most of a scroll,
     left a hole through the stem of the P in the reel's closing picture. */
  readonly repel = 0.3;
  /** The middle of the mark. */
  readonly focus = { x: 0, y: 0 };

  private L!: Layout;
  private tx = new Float32Array(0);
  private ty = new Float32Array(0);
  private tr = new Float32Array(0);
  private ring = new Uint8Array(0);
  private phase = new Float32Array(0);
  private box = { x: 0, y: 0, w: 0, h: 0 };
  private stop = { x: 0, y: 0, r: 3.5 };
  private centre = { x: 0, y: 0, rx: 0, ry: 0 };

  layout(L: Layout) {
    this.L = L;
    const { W, H, N, portrait } = L;
    const random = rng(97);
    const text = 'NPA';

    const canvas = document.createElement('canvas');
    const c = canvas.getContext('2d', { willReadFrequently: true });

    // The reel's last picture, and its largest: most of the frame's width.
    let targetW = portrait ? W * 0.84 : Math.min(W * 0.62, H * 1.2);
    /* On a wide live frame the mark and its name are centred as one object
       between the two things the eye measures from: the foot of the HUD
       line, which the page sets 0.55 of the padding down and one label line
       tall, and the top of the caption, which is the art band's foot plus
       the gap the engine keeps over it. On a tall frame and on a card the
       mark is centred in the band as it was. */
    const live = !portrait && !L.bare;
    const roof = live ? L.pad * 0.55 + 18 : L.band.top;
    const floor = live ? L.band.bottom + H * CAPTION_GAP : L.band.bottom;
    const cx = W / 2;
    let cy = (roof + floor) / 2 - 16 * L.unit;

    type Slot = { x: number; y: number; r: number; ring: boolean };
    const slots: Slot[] = [];

    if (c) {
      const family = L.theme.display;
      c.font = `500 200px ${family}`;
      const probe = c.measureText(text);
      const per200 = probe.width || 300;
      /* The mark keeps its size wherever the room allows. Where a tall
         caption leaves less than the letters and the name need, it is set
         smaller so that it still clears the caption. */
      if (live) {
        const rise = (probe.actualBoundingBoxAscent || 132) / per200;
        const room = floor - roof - 2 * H * CAPTION_GAP;
        targetW = Math.min(targetW, room / (rise + NAME_DROP));
      }
      const fs = (200 * targetW) / per200;
      c.font = `500 ${fs}px ${family}`;
      const m = c.measureText(text);
      const asc = m.actualBoundingBoxAscent || fs * 0.66;
      const desc = m.actualBoundingBoxDescent || 0;
      const tw = m.width;
      const margin = Math.ceil(fs * 0.08);
      canvas.width = Math.ceil(tw + margin * 2);
      canvas.height = Math.ceil(asc + desc + margin * 2);
      c.font = `500 ${fs}px ${family}`;
      c.fillStyle = '#000';
      c.textBaseline = 'alphabetic';
      c.fillText(text, margin, margin + asc);
      const img = c.getImageData(0, 0, canvas.width, canvas.height).data;
      const cw = canvas.width;
      const alphaAt = (x: number, y: number) => {
        const xi = Math.max(0, Math.min(cw - 1, Math.round(x)));
        const yi = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
        return img[(yi * cw + xi) * 4 + 3] / 255;
      };

      let area = 0;
      for (let k = 3; k < img.length; k += 4) if (img[k] > 127) area += 1;
      const budget = Math.floor((N - 1) * 0.82);
      let sp = Math.sqrt(area / Math.max(1, budget));

      /* The walnut full stop, sat on the baseline after the A, clear of its
         serif. It lands a little larger than it travelled: it has a wordmark
         to close now. */
      const stopR = L.hero * 1.45;
      const gapToStop = Math.max(sp * 1.1, stopR * 1.3);
      /* What is centred is what is seen: from where the N's ink begins,
         inside its side bearing, to the outside of the ring the engine draws
         round the point, which stands 1.2 of the point's travelling radius
         off it. */
      const inkL = -(m.actualBoundingBoxLeft || 0);
      const halo = L.hero * 1.2;
      const span = tw + gapToStop + stopR * 2 + halo - inkL;
      /* The middle of the letters and the name together sits on the middle
         of the room, so the space above the N equals the space under the name. */
      if (live) cy = (roof + floor) / 2 - desc + asc * 0.04 - (tw * NAME_DROP) / 2;
      const ox = cx - span / 2 - inkL - margin;
      const oy = cy - (asc - desc) / 2 - margin - asc * 0.04;
      this.stop = { x: ox + margin + tw + gapToStop + stopR, y: oy + margin + asc - stopR, r: stopR };
      // The letters alone. The name hangs from their foot.
      this.box = { x: ox + margin, y: oy + margin, w: tw, h: asc + desc };

      for (let attempt = 0; attempt < 4; attempt += 1) {
        slots.length = 0;
        for (let y = sp / 2; y < canvas.height; y += sp) {
          for (let x = sp / 2; x < cw; x += sp) {
            if (alphaAt(x, y) < 0.5) continue;
            // Halftone: coverage in the dot's own cell sets its size.
            const h = sp * 0.35;
            const cov =
              (alphaAt(x - h, y - h) + alphaAt(x + h, y - h) +
                alphaAt(x - h, y + h) + alphaAt(x + h, y + h) + alphaAt(x, y) * 2) / 6;
            slots.push({ x: ox + x, y: oy + y, r: lerp(0.6, 1.3, cov), ring: false });
          }
        }
        if (slots.length <= budget * 1.04) break;
        sp *= Math.sqrt(slots.length / budget);
      }
      if (slots.length > N - 1) slots.length = N - 1;
    }

    this.centre = { x: cx, y: cy, rx: W * 0.44, ry: H * 0.34 };
    this.focus.x = cx;
    this.focus.y = cy;

    // The rest drift on a wide, slow orbit around the mark.
    while (slots.length < N - 1) {
      const a = random() * TAU;
      const k = 0.78 + random() * 0.45;
      slots.push({
        x: cx + Math.cos(a) * this.centre.rx * k,
        y: cy + Math.sin(a) * this.centre.ry * k,
        r: 0.7,
        ring: true,
      });
    }
    slots.sort((p, q) => sortKey(p.x, p.y, portrait) - sortKey(q.x, q.y, portrait));

    this.tx = new Float32Array(N);
    this.ty = new Float32Array(N);
    this.tr = new Float32Array(N);
    this.ring = new Uint8Array(N);
    this.phase = new Float32Array(N);
    slots.forEach((slot, k) => {
      const i = k + 1;
      this.tx[i] = slot.x;
      this.ty[i] = slot.y;
      this.tr[i] = slot.r;
      this.ring[i] = slot.ring ? 1 : 0;
      this.phase[i] = random() * TAU;
    });
  }

  targets(_s: number, t: number, out: Targets) {
    const { N } = this.L;
    const { x: cx, y: cy } = this.centre;
    for (let i = 1; i < N; i += 1) {
      const ph = this.phase[i];
      if (this.ring[i]) {
        // Orbiting: advance the home angle on the ellipse, very slowly.
        const ang = t * 0.018 * (i % 2 ? 1 : -1);
        const dx = this.tx[i] - cx;
        const dy = this.ty[i] - cy;
        const k = this.centre.rx / this.centre.ry;
        out.x[i] = cx + dx * Math.cos(ang) - dy * Math.sin(ang) * k;
        out.y[i] = cy + dy * Math.cos(ang) + (dx * Math.sin(ang)) / k;
        out.r[i] = 0.7;
        out.a[i] = 0.13;
      } else {
        // The mark breathes, barely: a print, not a screen saver.
        out.x[i] = this.tx[i] + Math.sin(t * 0.8 + ph) * 0.35;
        out.y[i] = this.ty[i] + Math.cos(t * 0.7 + ph) * 0.35;
        out.r[i] = this.tr[i];
        out.a[i] = 0.92;
      }
      out.c[i] = 0;
    }
    out.x[0] = this.stop.x;
    out.y[0] = this.stop.y;
    out.r[0] = this.stop.r;
    out.a[0] = 1;
    out.c[0] = 1;
  }

  overlay(
    g: CanvasRenderingContext2D,
    s: number,
    _t: number,
    layer: 0 | 1,
    _vis: number,
    notes: number
  ) {
    if (layer === 1 || notes < 0.01) return;
    const { theme, type, unit, bare } = this.L;
    const { x, y, w, h } = this.box;
    const typed = progress(0.25, 0.6, s);

    /* The name, typed on under the mark. Nothing is drawn round the mark
       itself: it stands on the page the way the rest of the reel does. On
       the live frame it is a line of the display face, in proportion to the
       letters over it; as a label it was a footnote a sixtieth of their
       width. A card keeps the label, which is in scale there. */
    g.globalAlpha = notes;
    if (bare) {
      g.font = `600 ${type.label}px ${theme.label}`;
      g.fillStyle = theme.ink3;
      label(g, 'Neural Point Analytica', x + w / 2, y + h + 40 * unit, TRACK, 'center', typed);
    } else {
      g.font = `500 ${Math.round(w * 0.04)}px ${theme.display}`;
      g.fillStyle = theme.ink;
      /* On the frame's middle, which is the middle of the letters and the
         full stop taken together. */
      label(g, 'Neural Point Analytica', this.centre.x, y + h + w * 0.066, 0.6, 'center', typed);
    }
    g.globalAlpha = 1;
  }
}
