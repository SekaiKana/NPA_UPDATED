'use client';

/* The timeline writes to DOM nodes directly. */

'use no memo';

import { useRef } from 'react';
import { gsap, SplitText } from '@/lib/motion/gsap';
import Decode from '@/components/motion/Decode';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import { useLang } from '@/components/LangContext';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { STATEMENT_RING } from '@/lib/site/flags';
import styles from './ScrollStatement.module.css';

/* The room kept between the paragraph's corners and the ring, in px. The
   house rule is 48px between the drawing and any glyph; the ring is a few
   pixels wide and sheds a little dust, so it is given 56. */
const RING_CLEAR = 56;

/* Where the ring is drawn, as a share of the body's radius (shapes/halo.ts).
   The body's radius is half the slot's side, so the side is the ring's
   diameter divided by this. */
const RING_AT = 0.92;

/* The screen on which the statement is set inside the ring. The same test is
   in the stylesheet, which is what takes the slot away where it fails.

   A height as well as a width: the ring is never much under 450px across, and
   a phone held sideways is 721px wide and more but only about 400px high, so
   there the ring was never whole on the screen. 500px is between the tallest
   phone on its side and the shortest tablet. */
const RING_FROM = '(min-width: 721px) and (min-height: 500px)';

/* A zero-width space: a place where a line may turn, which draws nothing.
   Built from its number so that no invisible character sits in this file. */
const TURN = String.fromCharCode(0x200b);

/* The ring is in place while the middle of its slot is between these two
   shares of the screen's height, the lower one first. */
const RING_SPAN: [number, number] = [0.7, 0.38];

/* The slot that keeps the hero's drawing from travelling here on an upright
   tablet is passed at one moment and never stayed at. It is the ring's own
   square set higher up the page, and it is passed when its middle is where
   the ring's will be when the ring is in place, so the distance between the
   two in the stylesheet is the stretch of scroll the ring gathers over. */
const REST_SPAN: [number, number] = [0.7, 0.7];

/**
 * Wraps each line of a paragraph of plain text in a block of its own, where
 * the browser broke it.
 *
 * SplitText finds lines by where its words fall, and a Japanese sentence is
 * one word to it. Made to treat every character as a word it does find
 * lines, but only after turning the characters into separate boxes, and
 * boxes may be broken anywhere: the comma that must not start a line can
 * then start one. Here the text is left as text while it is measured, so the
 * breaks are the ones the browser chose for it.
 */
function splitLines(el: HTMLElement, className: string) {
  const original = el.textContent ?? '';
  const node = el.firstChild;
  const whole = () => {
    el.textContent = original;
  };
  if (!node || node.nodeType !== Node.TEXT_NODE || el.childNodes.length !== 1) {
    return { parts: [el] as Element[], revert: whole };
  }

  const range = document.createRange();
  const chunks: string[] = [];
  let current = '';
  let offset = 0;
  let top: number | null = null;
  for (const ch of original) {
    range.setStart(node, offset);
    range.setEnd(node, offset + ch.length);
    const rect = range.getBoundingClientRect();
    if (rect.height > 0) {
      // A character more than half a line lower than the last starts a line.
      if (top !== null && rect.top - top > rect.height / 2 && current) {
        chunks.push(current);
        current = '';
      }
      top = rect.top;
    }
    current += ch;
    offset += ch.length;
  }
  if (current) chunks.push(current);

  el.textContent = '';
  const parts: Element[] = chunks.map((chunk) => {
    const line = document.createElement('span');
    line.className = className;
    line.textContent = chunk;
    el.appendChild(line);
    return line;
  });
  return { parts, revert: whole };
}

/**
 * The statement band: a large claim that resolves word by word as it is
 * scrolled through.
 *
 * This is the site's one piece of genuinely scroll-*driven* motion rather than
 * scroll-*triggered* — the progress of the reveal is tied to scroll position,
 * so the visitor is doing the revealing. Used exactly once per page; it is a
 * strong effect and repeating it would cheapen it.
 *
 * Deliberately NOT pinned. Pinning reparents this section into a ScrollTrigger
 * `.pin-spacer`, which is a DOM mutation React knows nothing about — on a route
 * change React then fails to remove a node it no longer owns. Scrubbing across
 * the section's own travel reads almost identically and keeps the DOM stable.
 *
 * From 721px up the paragraph is set inside a ring of the particle drawing
 * (`STATEMENT_RING` in lib/site/flags.ts). The ring's slot is a square
 * centred on the paragraph and sized from the paragraph itself, so the ring
 * goes round the words at any width and in either language.
 */
export default function ScrollStatement({
  label,
  body,
}: {
  label: string;
  body: string;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const ruleRef = useRef<HTMLSpanElement>(null);
  const reduced = usePrefersReducedMotion();
  const { lang } = useLang();

  /* The slot's side. A circle through the four corners of the paragraph has
     the paragraph's diagonal as its diameter; the ring is drawn that much
     wider again by the clearance on each side. Measured from the laid-out
     box and not from a rect, which the words' own motion would disturb. */
  useIsomorphicLayoutEffect(() => {
    const section = sectionRef.current;
    const host = hostRef.current;
    const text = textRef.current;
    if (!STATEMENT_RING || !section || !host || !text) return;

    const size = () => {
      const w = text.offsetWidth;
      const h = text.offsetHeight;
      if (w === 0 || h === 0) return;
      const side = Math.round((Math.hypot(w, h) + 2 * RING_CLEAR) / RING_AT);
      host.style.setProperty('--ring-side', `${side}px`);
      /* How far the ring stands above the paragraph's top and below its
         foot. The band's padding is worked out from it in the stylesheet,
         so the ring never reaches the rules the band is closed with. Two
         short lines of Japanese make a ring that reaches much further past
         them than four lines of English do. */
      const reach = Math.ceil((side * RING_AT) / 2 - h / 2);
      section.style.setProperty('--ring-reach', `${reach}px`);
    };

    size();
    const sizes = new ResizeObserver(size);
    sizes.observe(text);
    return () => sizes.disconnect();
    // The paragraph is a new element for each language (see below).
  }, [body]);

  useIsomorphicLayoutEffect(() => {
    const section = sectionRef.current;
    const text = textRef.current;
    if (!section || !text || reduced) return;

    const mm = gsap.matchMedia(section);

    mm.add({ ring: RING_FROM, plain: `not all and ${RING_FROM}` }, (context) => {
      const ring = STATEMENT_RING && Boolean(context.conditions?.ring);

      /* Inside the ring the words wait for it. The ring has formed and is
         held on the paragraph from the moment the paragraph's middle is 70%
         of the way down the screen, and the words start only then, so the
         pour and the reveal never run at once. Without the ring the words
         start as they enter, as they always did.

         Keyed to the TEXT, not the section. The section carries a good deal
         of padding above the copy, and starting from its top edge began the
         reveal while the words were still a screen below the fold. */
      const trigger = ring
        ? { trigger: text, start: 'center 70%', end: 'center 45%', scrub: 0.6 }
        : { trigger: text, start: 'top 82%', end: 'center 55%', scrub: 0.6 };

      /* Words resolve out of the ground rather than simply fading: a little
         lift and blur on the way in gives the line some depth without
         costing a layout pass. */
      const resolve = (parts: Element[]) =>
        gsap.fromTo(
          parts,
          { opacity: 0.12, yPercent: 26, filter: 'blur(6px)' },
          {
            opacity: 1,
            yPercent: 0,
            filter: 'blur(0px)',
            ease: 'none',
            stagger: 0.4,
            scrollTrigger: trigger,
          }
        );

      if (ruleRef.current) {
        gsap.fromTo(
          ruleRef.current,
          { scaleX: 0 },
          { scaleX: 1, ease: 'none', scrollTrigger: trigger }
        );
      }

      if (lang === 'JP') {
        /* The Japanese sentence has no spaces, so split by words it is one
           block and resolved all at once. It is split by lines instead, and
           never by character: a line is a unit of reading and a character
           is not. The lines are found again whenever the paragraph changes
           width, which is the only thing that moves the break. */
        let lines = splitLines(text, styles.line);
        let tween = resolve(lines.parts);
        let width = text.offsetWidth;

        const sizes = new ResizeObserver(() => {
          if (text.offsetWidth === width) return;
          width = text.offsetWidth;
          // Through the context, so it still owns what is made here.
          context.add(() => {
            tween.scrollTrigger?.kill();
            tween.kill();
            lines.revert();
            lines = splitLines(text, styles.line);
            tween = resolve(lines.parts);
          });
        });
        sizes.observe(text);

        return () => {
          sizes.disconnect();
          lines.revert();
        };
      }

      const split = SplitText.create(text, {
        type: 'words',
        wordsClass: styles.word,
      });
      resolve(split.words);
    });

    // One revert: the contexts own the splits they created.
    return () => mm.revert();
    /* `body` re-runs the split for new words after a language switch. The
       paragraph is keyed on it too: React writes the new text over the split
       words, and reverting the old split afterwards would put the old
       language back, so the new text gets a fresh element instead. */
  }, [reduced, body, lang]);

  return (
    <section ref={sectionRef} className={styles.section}>
      <div className={`shell ${styles.inner}`}>
        <Decode className={`label ${styles.label}`} text={label} />
        {/* The paragraph's own box, for the ring's slot to be centred on.
            The slot is laid over it and takes no room. */}
        <div ref={hostRef} className={styles.host}>
          {/* A slot with no presence, used on an upright tablet only (the
              stylesheet lays it out nowhere else). There the hero's drawing
              sits above the headline, and to reach this ring it would ride
              down across the headline, the standfirst and the pill. A slot
              that asks for nothing tells the director not to travel: the
              hero's drawing fades where it is and the ring gathers here. */}
          {STATEMENT_RING && (
            <ParticleAnchor
              id="statement-rest"
              shape="halo"
              presence={0}
              span={REST_SPAN}
              className={styles.rest}
            />
          )}
          {STATEMENT_RING && (
            <ParticleAnchor
              id="statement"
              shape="halo"
              span={RING_SPAN}
              className={styles.ring}
            />
          )}
          {/* The Japanese sentence is asked to turn at its comma and nowhere
              else (`word-break: keep-all` in the stylesheet). Safari takes
              that to mean nowhere at all, comma included: the sentence stayed
              on one line and ran off a phone's screen. A zero-width space
              after the comma is a place to turn that every browser allows,
              and it adds nothing to what is read. */}
          <p key={body} ref={textRef} className={`display d-lg ${styles.text}`}>
            {lang === 'JP' ? body.replace(/、(?=.)/g, `、${TURN}`) : body}
          </p>
        </div>
        <span ref={ruleRef} className={styles.rule} aria-hidden="true" />
      </div>
    </section>
  );
}
