'use client';

/* The frame loop writes to the canvas, the HUD and the captions directly. */

'use no memo';

import { useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useLang } from '@/components/LangContext';
import { useLenis } from '@/components/motion/SmoothScroll';
import SectionHead from '@/components/ui/SectionHead';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { gsap, SplitText } from '@/lib/motion/gsap';
import { isPortrait, ReelEngine } from '@/lib/reel/engine';
import { clamp, easeInOutCubic } from '@/lib/reel/math';
import { activeShot, LAND, RANGES, SHOTS, type ShotKey } from '@/lib/reel/shots';
import type { ReelCopy, ReelTheme } from '@/lib/reel/types';
import { REEL_CUT_STREAK, REEL_HOLD_READOUTS } from '@/lib/site/flags';
import styles from './Reel.module.css';

/* True only once the client has taken over from the server HTML. The server
   renders the storyboard, which reads without JavaScript; the live reel
   replaces it after hydration, and only where motion is welcome. */
const noopSubscribe = () => () => {};
const useHydrated = () =>
  useSyncExternalStore(noopSubscribe, () => true, () => false);

/* Phones, upright or on their side. The six landscape drawings had to be
   squeezed into the top half of an upright screen, and the pinned track is
   five screens of scrolling, so the reel is left out there altogether.
   Mirrored in Reel.module.css, which hides the server HTML before hydration. */
const PHONE = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';

/* The shots whose drawing stands beside the caption rather than above it.
   The architecture and the interface keep their caption to a narrower column,
   which the engine composes against (`caption` in its layout). The mark is
   not one of them: it is centred in the frame over its caption, which keeps
   the full column and is reported with the others that sit under the art.
   Named by key, so the running order can change without these following the
   wrong shot. */
const NARROW: ShotKey[] = ['architecture', 'build'];
const BESIDE: ShotKey[] = NARROW;

/* How long a cursor that has stopped goes on parting the drawing, and then
   how long it takes to let go, ms. */
const POINTER_HOLD = 600;
const POINTER_FADE = 800;

/** How long the frame may go on changing size before the drawing is re-fitted to it, ms. */
const REFIT_EVERY = 150;

const pad2 = (n: number) => String(n).padStart(2, '0');

/* The particles that belong to the phrase before them. */
const PARTICLES = 'をのにがはでとへも';

/**
 * Caption titles mark their accent phrase with asterisks, as `*this*`.
 *
 * In Japanese the phrase is usually followed by a particle, which belongs to
 * it: システム構成を, not システム構成 and then を. The accent's element
 * boundary was the one place the title's line splitter could break, so the
 * second line opened on the particle. The two are kept together and the line
 * breaks after them.
 */
function accent(text: string): ReactNode {
  const parts = text.split('*');
  return parts.map((part, i) => {
    if (i % 2 === 0) {
      // A leading particle was set with the accent phrase before it.
      const taken = i > 0 && part !== '' && PARTICLES.includes(part[0]);
      return taken ? part.slice(1) : part;
    }
    const next = parts[i + 1] ?? '';
    if (next === '' || !PARTICLES.includes(next[0])) return <em key={i}>{part}</em>;
    return (
      <span key={i} className={styles.keep}>
        <em>{part}</em>
        {next[0]}
      </span>
    );
  });
}

interface Shot {
  key: string;
  name: string;
  title: string;
  sub: string;
}

/** Colours and faces off the live page, so the canvas matches the CSS exactly. */
function readTheme(root: HTMLElement): ReelTheme {
  const cs = getComputedStyle(root);
  const token = (name: string, fallback: string) =>
    cs.getPropertyValue(name).trim() || fallback;
  const displayProbe = root.querySelector<HTMLElement>('.display') ?? root;
  const labelProbe = root.querySelector<HTMLElement>('[data-label-face]') ?? root;
  return {
    ink: token('--ink', '#121212'),
    ink3: token('--ink-3', '#59594f'),
    accent: token('--accent', '#6b4423'),
    display: getComputedStyle(displayProbe).fontFamily || 'Georgia, serif',
    label: getComputedStyle(labelProbe).fontFamily || 'sans-serif',
  };
}

/**
 * The process, in motion: the homepage's showreel.
 *
 * Six shots drawn live by one population of points. The scroll plays it: it
 * scrubs what happens inside each shot, and crossing into the next plays the
 * cut between them on its own timing (see `CUT_SECONDS`). The section is tall
 * and its stage is sticky, which holds the frame still while the page scrolls
 * through it; that is CSS doing what ScrollTrigger's `pin` would, without
 * reparenting a React-owned node into a pin-spacer.
 *
 * Under reduced motion, and in the server HTML, it is a storyboard instead:
 * the same six shots as stills with their captions, which is both the
 * accessible version and a perfectly good way to read the section.
 *
 * Phones get neither (see `PHONE`).
 */
export default function Reel() {
  const { t, lang } = useLang();
  const reduced = usePrefersReducedMotion();
  const hydrated = useHydrated();
  const phone = useMediaQuery(PHONE);
  const live = hydrated && !reduced;

  const shots: Shot[] = SHOTS.map((s, i) => ({
    key: s.key,
    name: t(`reel.s${i + 1}.name`),
    title: t(`reel.s${i + 1}.title`),
    sub: t(`reel.s${i + 1}.sub`),
  }));

  const copy: ReelCopy = {
    queue: t('reel.c.queue'),
    throughput: t('reel.c.throughput'),
    bottleneck: t('reel.c.bottleneck'),
    layers: [1, 2, 3, 4, 5].map((k) => t(`reel.c.l${k}`)),
    week: t('reel.c.week'),
    weekOf: t('reel.c.weekOf'),
    deploy: t('reel.c.deploy'),
    mvp: t('reel.c.mvp'),
  };

  if (phone) return null;

  return (
    <section className={styles.reel} id="process" data-mode={live ? 'live' : 'still'}>
      <div className={`shell ${styles.head}`}>
        <SectionHead
          label={t('reel.label')}
          title={t('reel.title')}
          titleClassName={styles.headTitle}
        />
      </div>

      {live ? (
        <LiveReel
          shots={shots}
          copy={copy}
          lang={lang}
          labels={{ shot: t('reel.hud.shot'), nav: t('reel.nav'), goto: t('reel.goto') }}
        />
      ) : (
        <Storyboard shots={shots} copy={copy} lang={lang} draw={hydrated} />
      )}
    </section>
  );
}

/* ====================================================================== */
/* Live                                                                    */
/* ====================================================================== */

function LiveReel({
  shots,
  copy,
  lang,
  labels,
}: {
  shots: Shot[];
  copy: ReelCopy;
  lang: string;
  labels: { shot: string; nav: string; goto: string };
}) {
  const lenis = useLenis();
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const scrubRef = useRef<HTMLOListElement>(null);
  const shotNoRef = useRef<HTMLSpanElement>(null);
  const shotNameRef = useRef<HTMLSpanElement>(null);

  const engineRef = useRef<ReelEngine | null>(null);
  /** The canvas's words in the language now showing, for an engine built after the first. */
  const copyRef = useRef(copy);
  /** Asks the frame loop's side to re-fit the drawing; set while the engine lives. */
  const fitRef = useRef<(() => void) | null>(null);
  /** Which caption is up. Shared by the frame loop and the caption setup. */
  const shownRef = useRef(0);
  const namesRef = useRef<string[]>([]);
  /** The split captions, rebuilt per language. */
  const capsRef = useRef<{
    items: HTMLElement[];
    parts: Element[][];
    meta: HTMLElement[][];
  } | null>(null);

  /* ---- The engine and the frame loop ---- */
  useIsomorphicLayoutEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const frame = frameRef.current;
    const canvas = canvasRef.current;
    const scrub = scrubRef.current;
    if (!track || !stage || !frame || !canvas || !scrub) return;

    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const lowPower = coarse || (navigator.hardwareConcurrency ?? 4) <= 4;
    /* One point to every 260 square px of frame, which is the grain the
       storyboard's stills have always been drawn at. At a third of that the
       live reel was the sparser of the two. `thrift` is the share of that the
       machine has shown it can draw in time (see the frame loop). */
    let thrift = 1;
    const count = () => {
      const area = frame.clientWidth * frame.clientHeight;
      const full = clamp(area / 260, lowPower ? 700 : 1200, lowPower ? 1600 : 5200);
      return Math.round(full * thrift);
    };

    const build = (particles: number) =>
      new ReelEngine(canvas, {
        particles,
        theme: readTheme(frame),
        copy: copyRef.current,
        cutStreak: REEL_CUT_STREAK,
        holdReadouts: REEL_HOLD_READOUTS,
      });

    let engine: ReelEngine;
    try {
      engine = build(count());
    } catch {
      return;
    }
    engineRef.current = engine;

    const progressOf = () => {
      const rect = track.getBoundingClientRect();
      const dist = track.offsetHeight - stage.offsetHeight;
      return dist > 0 ? clamp(-rect.top / dist) : 0;
    };

    const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

    /* Fits the engine to the frame and to the captions as the page has set
       them. It is told where the captions begin, px from the frame's top:
       the ones under the art, which its art band ends just above, so the
       picture fills the room the caption actually leaves (a one-line
       Japanese title leaves a good deal more than a two-line Latin one); and
       the ones a drawing stands beside, whose corner it keeps clear. On a
       tall frame every caption runs the full width under its drawing. */
    const seat = (target: ReelEngine) => {
      const tall = isPortrait(frame.clientWidth, frame.clientHeight);
      const from = frame.getBoundingClientRect().top;
      let under = Infinity;
      let beside = Infinity;
      frame.querySelectorAll<HTMLElement>('[data-caption]').forEach((item) => {
        const top = item.getBoundingClientRect().top - from;
        if (!tall && item.dataset.beside !== undefined) beside = Math.min(beside, top);
        else under = Math.min(under, top);
      });
      target.resize(
        frame.clientWidth,
        frame.clientHeight,
        dpr(),
        Number.isFinite(under) ? under : null,
        Number.isFinite(beside) ? beside : null
      );
    };

    /* A fresh engine where the present one stands, on the shot the scroll is
       at. For a population that no longer suits the frame. */
    const rebuild = () => {
      let next: ReelEngine;
      try {
        next = build(count());
      } catch {
        return;
      }
      engine = next;
      engineRef.current = next;
      seat(engine);
      engine.seek(progressOf());
    };

    /* Fits the drawing to the frame and its caption as they now are. The
       population was sized for the frame the reel was built in; a window
       dragged to a very different size gets a new one, or a small frame is
       left packed with a large frame's points and a large one sparse. */
    const fit = () => {
      if (Math.abs(count() - engine.N) > engine.N * 0.2) rebuild();
      else seat(engine);
    };
    fit();
    engine.seek(progressOf());
    shownRef.current = activeShot(engine.playhead);

    /* A change of size re-lays every formation and restarts the simulation,
       which at this population is most of a frame's work, and a window being
       dragged reports a new size on every tick. So it is done at intervals
       while that lasts, and not at all while the reel is out of sight: the
       size is taken up on the way back in. A caption that has only been
       re-set (another language, the webfont landing) is cheap and is taken
       up at once. */
    let running = false;
    let stale = false;
    let refit = 0;
    const onSize = () => {
      if (!running) {
        stale = true;
        return;
      }
      const sized =
        Math.round(frame.clientWidth) !== engine.width ||
        Math.round(frame.clientHeight) !== engine.height;
      if (!sized) {
        fit();
        return;
      }
      if (refit) return;
      refit = window.setTimeout(() => {
        refit = 0;
        fit();
      }, REFIT_EVERY);
    };
    fitRef.current = onSize;

    const ro = new ResizeObserver(onSize);
    ro.observe(frame);

    let alive = true;
    // The mark is rasterised from the display face, so it is redrawn once the face is in.
    document.fonts?.ready.then(() => {
      if (alive) engine.setTheme(readTheme(frame));
    });

    /* ---- Pointer ----
       The cursor parts the drawing while it is being moved, and for a moment
       after. Left lying on the frame it lets go: that is where it is for the
       whole of a wheel scroll, and at rest it used to hold a hole open in
       every shot, splitting the released stream in two for one. Some browsers
       report a move when the page scrolls under a still cursor, so only a
       change of position counts as one. */
    let pointerX = -1e4;
    let pointerY = -1e4;
    let pointerIn = false;
    let movedAt = -1e9;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (e.clientX !== pointerX || e.clientY !== pointerY) movedAt = performance.now();
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerIn = true;
    };
    const onLeave = () => {
      pointerIn = false;
    };
    if (fine) {
      window.addEventListener('pointermove', onMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', onLeave);
    }

    /* ---- HUD ---- */
    const segments = Array.from(scrub.children) as HTMLElement[];
    const setHud = (index: number, animate: boolean) => {
      segments.forEach((seg, k) => {
        if (k === index) seg.dataset.active = '';
        else delete seg.dataset.active;
      });
      const no = shotNoRef.current;
      const name = shotNameRef.current;
      const next = namesRef.current[index] ?? '';
      if (!no || !name) return;
      if (!animate) {
        no.textContent = pad2(index + 1);
        name.textContent = next;
        return;
      }
      gsap.to(no, {
        duration: 0.5,
        scrambleText: { text: pad2(index + 1), chars: '0123456789', speed: 0.8 },
        overwrite: true,
      });
      gsap.to(name, {
        duration: 0.7,
        scrambleText: {
          text: next,
          chars: /[A-Za-z]/.test(next) ? 'abcdefghijklmnopqrstuvwxyz' : next,
          speed: 0.6,
        },
        overwrite: true,
      });
    };
    setHud(shownRef.current, false);

    /* ---- Captions: the outgoing one clears, then the next rises in ----
       Sequenced, not crossed. The two captions share the lower third, so a
       cross-fade of their words lays one line of type over another for a
       quarter of a second, which reads as a rendering fault. The outgoing
       words leave fast on an accelerating curve; the incoming ones wait for
       the space and arrive on the site's long settle. Scrolling backwards
       reverses both directions, so the reel reads as rewinding. */
    const OUT = 0.34;
    const cut = (from: number, to: number) => {
      const caps = capsRef.current;
      setHud(to, true);
      if (!caps) return;
      const dir = to > from ? 1 : -1;

      gsap.to(caps.parts[from], {
        yPercent: -112 * dir,
        duration: OUT,
        ease: 'power3.in',
        stagger: 0.01,
        overwrite: true,
      });
      gsap.to(caps.meta[from], {
        autoAlpha: 0,
        y: -8 * dir,
        duration: 0.24,
        ease: 'power2.in',
        overwrite: true,
      });
      gsap.to(caps.items[from], { autoAlpha: 0, duration: 0.01, delay: OUT + 0.12, overwrite: true });

      gsap.set(caps.items[to], { autoAlpha: 1, overwrite: true });
      gsap.fromTo(
        caps.parts[to],
        { yPercent: 112 * dir },
        { yPercent: 0, duration: 1.05, ease: 'power4.out', stagger: 0.032, delay: OUT + 0.06, overwrite: true }
      );
      gsap.fromTo(
        caps.meta[to],
        { autoAlpha: 0, y: 10 * dir },
        { autoAlpha: 1, y: 0, duration: 0.9, ease: 'power3.out', delay: OUT + 0.22, stagger: 0.08, overwrite: true }
      );
    };

    /* ---- The frame ---- */
    /* A machine that cannot draw the reel in time gets fewer points, not a
       slow reel. What is timed is the reel's own work in a frame, not the gap
       between frames: a browser saving power, or a display that refreshes
       thirty times a second, spaces its frames twice as far apart on the
       fastest machine there is. When that work has averaged more than
       `BUDGET` ms over a whole window, which is more of a sixtieth of a
       second than the rest of the page can spare it, the population is cut
       to three fifths, twice at most. The first frames after a start are not
       judged; they have the cost of starting in them. */
    const WINDOW = 90;
    const BUDGET = 6;
    let judged = -WINDOW / 2;
    let spent = 0;
    let cuts = 0;
    const govern = (workMs: number) => {
      judged += 1;
      if (judged <= 0) return;
      spent += workMs;
      if (judged < WINDOW) return;
      const mean = spent / WINDOW;
      judged = -WINDOW / 2;
      spent = 0;
      if (mean > BUDGET && cuts < 2 && engine.N > 1600) {
        cuts += 1;
        thrift *= 0.6;
        rebuild();
      }
    };

    const tick = (_time: number, deltaMs: number) => {
      /* Read before the clock starts: a layout left pending by some other
         part of the page is not the reel's work. */
      const fr = frame.getBoundingClientRect();
      const began = performance.now();
      const inside =
        pointerIn &&
        pointerX >= fr.left &&
        pointerX <= fr.right &&
        pointerY >= fr.top &&
        pointerY <= fr.bottom;
      const hold = clamp(1 - (began - movedAt - POINTER_HOLD) / POINTER_FADE);
      engine.setPointer(pointerX - fr.left, pointerY - fr.top, inside, hold);
      engine.update(deltaMs / 1000, progressOf());
      govern(performance.now() - began);

      const p = engine.playhead;
      scrub.style.setProperty('--p', p.toFixed(4));

      const index = activeShot(p);
      if (index !== shownRef.current) {
        const from = shownRef.current;
        shownRef.current = index;
        cut(from, index);
      }
    };

    /* Puts the captions straight onto a shot, with no cut. */
    const jump = (index: number) => {
      shownRef.current = index;
      setHud(index, false);
      const caps = capsRef.current;
      if (!caps) return;
      gsap.killTweensOf([...caps.items, ...caps.parts.flat(), ...caps.meta.flat()]);
      caps.items.forEach((item, i) => {
        const on = i === index;
        gsap.set(item, { autoAlpha: on ? 1 : 0 });
        gsap.set(caps.parts[i], { yPercent: on ? 0 : 112 });
        gsap.set(caps.meta[i], { autoAlpha: on ? 1 : 0, y: 0 });
      });
    };

    /* Only runs while the section is anywhere near the viewport.

       On the way back in it is re-seated on wherever the scroll now is, out of
       sight. The loop was paused, so the playhead is wherever the visitor left
       it; arriving from below, that is the first shot, and resuming from there
       fast-forwarded through all six cuts in front of them. */
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !running) {
          running = true;
          judged = -WINDOW / 2;
          spent = 0;
          if (stale) {
            stale = false;
            fit();
          }
          engine.seek(progressOf());
          const index = activeShot(engine.playhead);
          if (index !== shownRef.current) jump(index);
          gsap.ticker.add(tick);
        } else if (!entry.isIntersecting && running) {
          running = false;
          gsap.ticker.remove(tick);
        }
      },
      { rootMargin: '20% 0px' }
    );
    io.observe(track);

    return () => {
      alive = false;
      io.disconnect();
      if (running) gsap.ticker.remove(tick);
      ro.disconnect();
      window.clearTimeout(refit);
      fitRef.current = null;
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      gsap.killTweensOf([shotNoRef.current, shotNameRef.current]);
      engineRef.current = null;
    };
    /* Built once. Language changes reach the engine through `setCopy` below
       rather than tearing down the simulation. */
  }, []);

  /* ---- Per language: the canvas's words, the HUD, and the caption split ---- */
  useIsomorphicLayoutEffect(() => {
    namesRef.current = shots.map((s) => s.name);
    copyRef.current = copy;
    engineRef.current?.setCopy(copy);
    const name = shotNameRef.current;
    if (name) {
      gsap.killTweensOf(name);
      name.textContent = namesRef.current[shownRef.current] ?? '';
    }
    if (shotNoRef.current) shotNoRef.current.textContent = pad2(shownRef.current + 1);

    const list = listRef.current;
    if (!list) return;
    const items = Array.from(list.querySelectorAll<HTMLElement>('[data-caption]'));
    /* Latin text rises word by word. Japanese rises line by line: it has no
       spaces, and splitting it into one box per character hands every
       character boundary to the browser as a place to wrap, which throws away
       the line-breaking rules Japanese depends on. A title came out with a
       word broken across two lines and a comma starting the third. Split by
       line, the browser sets the text properly first and the split follows
       its breaks, re-measured whenever the frame changes size. */
    const cjk = lang === 'JP';

    const ctx = gsap.context(() => {
      const parts: Element[][] = items.map(() => []);
      const meta: HTMLElement[][] = [];
      items.forEach((item, i) => {
        const title = item.querySelector('h3');
        const on = i === shownRef.current;
        if (title) {
          const split = cjk
            ? new SplitText(title, {
                type: 'lines',
                mask: 'lines',
                linesClass: 'reel-l',
                autoSplit: true,
                onSplit: (self) => {
                  parts[i] = self.lines;
                  /* A re-split rebuilds the lines at rest, which is only
                     right for the caption on screen. */
                  if (i !== shownRef.current) gsap.set(self.lines, { yPercent: 112 });
                },
              })
            : new SplitText(title, { type: 'words', mask: 'words', wordsClass: 'reel-w' });
          if (!cjk) parts[i] = split.words;
        }
        const m = Array.from(item.querySelectorAll<HTMLElement>('[data-meta]'));
        meta.push(m);

        gsap.set(item, { autoAlpha: on ? 1 : 0 });
        gsap.set(parts[i], { yPercent: on ? 0 : 112 });
        gsap.set(m, { autoAlpha: on ? 1 : 0, y: 0 });
      });
      capsRef.current = { items, parts, meta };
    }, list);

    /* The captions' own size is what the art is composed against, and it
       changes with the language, when the webfont lands, and when the
       document's language attribute catches up with the text. Each of those
       re-fits the drawing. */
    const watch = new ResizeObserver(() => fitRef.current?.());
    items.forEach((item) => watch.observe(item));

    return () => {
      watch.disconnect();
      /* The cut tweens are started from the frame loop, outside this context,
         so reverting it does not stop them. */
      const caps = capsRef.current;
      if (caps) gsap.killTweensOf([...caps.items, ...caps.parts.flat(), ...caps.meta.flat()]);
      capsRef.current = null;
      ctx.revert();
    };
    // `shots` and `copy` are derived from `lang`, which is the real dependency.
  }, [lang]);

  /** Scrolls to just inside the start of a shot; the cut to it then plays on its own. */
  const go = (index: number) => {
    const track = trackRef.current;
    const stage = stageRef.current;
    if (!track || !stage) return;
    const dist = track.offsetHeight - stage.offsetHeight;
    const p = index === 0 ? 0 : RANGES[index].start + LAND;
    const top = track.getBoundingClientRect().top + window.scrollY + p * dist;
    const instance = lenis.current;
    if (instance) instance.scrollTo(top, { duration: 1.5, easing: easeInOutCubic });
    else window.scrollTo({ top, behavior: 'smooth' });
  };

  return (
    <div
      ref={trackRef}
      className={styles.track}
      style={{ '--shots': SHOTS.length } as CSSProperties}
    >
      {/* The reel's words, all six shots, for assistive technology. The
          captions on screen are one at a time and mid-animation more often
          than not, so they are hidden from it rather than read out in
          fragments; this is the same text as a plain list. */}
      <ol className="sr-only">
        {shots.map((shot, i) => (
          <li key={shot.key}>
            <h3>
              {pad2(i + 1)} {shot.name}: {accent(shot.title)}
            </h3>
            <p>{shot.sub}</p>
          </li>
        ))}
      </ol>

      <div ref={stageRef} className={styles.stage}>
        <div ref={frameRef} className={styles.frame}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

          <div className={styles.hud} data-label-face="" aria-hidden="true">
            <div className={styles.hudGroup}>
              <span>{labels.shot}</span>
              <span ref={shotNoRef} className={styles.hudValue} />
              <span>/ {pad2(SHOTS.length)}</span>
              <span ref={shotNameRef} className={styles.hudName} />
            </div>
          </div>

          <ol ref={listRef} className={styles.captions} aria-hidden="true">
            {shots.map((shot, i) => (
              /* Keyed by language as well as shot. SplitText rewrites the
                 title's children, so React's own text node is no longer in the
                 document; a fresh element per language is what lets the new
                 words actually reach the page. */
              <li
                key={`${lang}-${shot.key}`}
                data-caption={i}
                data-beside={BESIDE.includes(SHOTS[i].key) ? '' : undefined}
                className={
                  NARROW.includes(SHOTS[i].key)
                    ? `${styles.caption} ${styles.captionBeside}`
                    : styles.caption
                }
              >
                <span className={styles.capIndex} data-meta="">
                  {pad2(i + 1)} <span className={styles.capName}>{shot.name}</span>
                </span>
                <h3 className={`display ${styles.capTitle}`}>{accent(shot.title)}</h3>
                <p className={styles.capSub} data-meta="">
                  {shot.sub}
                </p>
              </li>
            ))}
          </ol>
        </div>

        <nav className={styles.scrubber} aria-label={labels.nav}>
          <ol ref={scrubRef} className={styles.segments}>
            {shots.map((shot, i) => (
              <li
                key={shot.key}
                style={
                  {
                    '--s': RANGES[i].start,
                    '--e': RANGES[i].end,
                    flexGrow: SHOTS[i].weight,
                  } as CSSProperties
                }
              >
                <button
                  type="button"
                  className={styles.segment}
                  onClick={() => go(i)}
                  aria-label={`${labels.goto} ${i + 1}: ${shot.name}`}
                >
                  <span className={styles.segLabel}>
                    <span className={styles.segNo}>{pad2(i + 1)}</span>
                    <span className={styles.segName}>{shot.name}</span>
                  </span>
                  <span className={styles.segTrack}>
                    <span className={styles.segFill} />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* Storyboard                                                              */
/* ====================================================================== */

/** The moment in each shot that best stands for it, as local progress. */
const STILL_AT = [0.3, 0.62, 0.9, 0.96, 0.42, 0.8];

function Storyboard({
  shots,
  copy,
  lang,
  draw,
}: {
  shots: Shot[];
  copy: ReelCopy;
  lang: string;
  draw: boolean;
}) {
  const listRef = useRef<HTMLOListElement>(null);

  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    if (!draw || !list) return;
    const canvases = Array.from(list.querySelectorAll<HTMLCanvasElement>('canvas'));

    const render = () => {
      const theme = readTheme(list);
      canvases.forEach((canvas, i) => {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w === 0 || h === 0) return;
        try {
          const engine = new ReelEngine(canvas, {
            particles: clamp((w * h) / 260, 380, 900),
            theme,
            copy,
            // A card's caption is set under it, not in it.
            bare: true,
            holdReadouts: REEL_HOLD_READOUTS,
          });
          engine.resize(w, h, Math.min(window.devicePixelRatio || 1, 2));
          engine.still(i, STILL_AT[i]);
        } catch {
          /* No 2D canvas: the captions still carry the section. */
        }
      });
    };

    render();
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) render();
    });
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(render, 160);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
    // `copy` is derived from `lang`.
  }, [draw, lang]);

  return (
    <div className="shell">
      <ol ref={listRef} className={styles.board}>
        {shots.map((shot, i) => (
          <li key={shot.key} className={styles.card}>
            <div className={styles.cardFrame}>
              <canvas className={styles.cardCanvas} aria-hidden="true" />
            </div>
            <span className={styles.capIndex} data-label-face="">
              {pad2(i + 1)} <span className={styles.capName}>{shot.name}</span>
            </span>
            <h3 className={`display d-sm ${styles.cardTitle}`}>{accent(shot.title)}</h3>
            <p className={styles.capSub}>{shot.sub}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
