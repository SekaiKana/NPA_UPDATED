import * as THREE from 'three';
import type { Fluid } from './fluid';
import { Pass, PingPong, dataTexture, renderableFloatType } from './gpu';
import { CURL } from './noise';
import { mulberry32 } from './shapes/prng';
import { GROUPS, POINT_GROUP, pointCount, type ShapeDef, type ShapeSample, type Vec3 } from './shapes/types';

/**
 * The particle body: one population of points that can hold any shape, flow
 * between two of them, and be stirred by a screen-space fluid.
 *
 * State is a float texture, one texel per particle: xyz = position in body
 * space, w = "excitement" (0..1), raised by the cursor's wake and decaying over
 * about a second. Excited particles are let off their leash, which is what lets
 * them drift with the fluid before being gathered back in.
 *
 * Positions live in the body's own space and the placement is applied when the
 * points are drawn. So the body can be moved, scaled or thrown to another slot
 * in a single frame and no particle has to be corrected for it.
 *
 * It is drawn in two inks, and which one a grain gets is decided by the ground
 * under its centre. Over an ink band every grain is a point of light, with
 * depth of field. Over the bone page the same grains are an engraving: only
 * the drawing's line is printed, as hard ink dots, and only the dots that have
 * arrived. The point (group 7 of every shape) is one solid accent dot on both.
 *
 * The shaders below were tuned by eye on a real GPU. Their constants are not
 * derived from anything, and none of them should be tidied.
 */

/** How many ink bands the points can tell apart from paper at once. */
export const MAX_DARK_RECTS = 4;
/** How many calm zones (lines of type the loose grains keep quiet behind) at once. */
export const MAX_CALM = 6;

/** Paper shares are quoted for a body of this radius (CSS px) and this population. */
const PAPER_RADIUS = 300;
const PAPER_COUNT = 262144;
/** A flick moves the body no further than this per frame, in viewport-heights: the cursor should part it, not erase it. */
const FLICK = 0.03;
/**
 * How much of a line each printed grain stands for, CSS px squared. Paper
 * shares are set so that a line's dots cover about two thirds of it, which
 * makes the line's area this much per grain printed.
 */
const LINE_AREA = 3.5;
/** What a soft grain of light is worth in solid colour at full alpha, as a share of its diameter squared. */
const GRAIN_WORTH = 0.27;

/**
 * Where a particle is headed. The simulation chases this and the page prints
 * a grain only once it has got there, so both ask the one function and cannot
 * come to disagree about where "there" is.
 */
const TARGET = /* glsl */ `
  uniform sampler2D tTargetA;
  uniform sampler2D tTargetB;
  uniform mat4 uGroupA[${GROUPS}];
  uniform mat4 uGroupB[${GROUPS}];
  uniform float uMix;
  uniform float uSpread;
  uniform float uBurst;
  uniform float uShimmer;
  uniform float uLineShimmer;
  uniform float uTime;
  uniform float uLeash;     // how far an excited particle is let off its target, 0..1

  ${CURL}

  // How fast a particle closes on its target, per second. Each has its own
  // pace, and an excited one is let off the leash.
  float npaRate(float pace, float excite) {
    return mix(2.0, 6.5, pace) * (1.0 - uLeash * excite);
  }

  // 0 for a grain of a drawing's line, 1 for its close halo and its dust.
  float npaLoose(float w) {
    return step(0.249, fract(w));
  }

  // 1 for a grain of the point, 0 for any other. The point is the same
  // particles in every shape, so either target answers.
  float npaIsPoint(vec4 a) {
    return step(${POINT_GROUP}.0 - 0.5, a.w);
  }

  // How far this particle has got from drawing A to drawing B. Each leaves on
  // its own cue, so a morph peels away rather than cross-fading as one block.
  // The point has no cue of its own: all of it goes together.
  float npaProgress(float cue, float point) {
    float m = clamp(uMix * (1.0 + uSpread) - cue * uSpread, 0.0, 1.0);
    m = mix(m, clamp(uMix, 0.0, 1.0), point);
    return m * m * (3.0 - 2.0 * m);
  }

  vec3 npaTarget(vec4 a, vec4 b, vec4 seed, float m, float point) {
    vec3 ta = (uGroupA[int(a.w)] * vec4(a.xyz, 1.0)).xyz;
    vec3 tb = (uGroupB[int(b.w)] * vec4(b.xyz, 1.0)).xyz;
    vec3 target = mix(ta, tb, m);
    if (point < 0.5) {
      // Mid-flight the path bows out through a curl field: a murmuration between
      // two drawings instead of a straight-line blend.
      target += curlNoise(target * 1.3 + seed.xyz * 4.0 + uTime * 0.05) * sin(3.14159265 * m) * uBurst;
      // At rest, a slow shimmer so the drawing is never quite still. The loose
      // grains take all of it. The line takes a little: it is the drawing, and
      // a ring that wanders several pixels out of round is not a ring.
      float drift = mix(uLineShimmer, 1.0, mix(npaLoose(a.w), npaLoose(b.w), m));
      target += curlNoise(target * 2.4 + uTime * 0.11) * uShimmer * drift;
    }
    return target;
  }
`;

const SIM = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tPos;
  uniform sampler2D tSeed;
  uniform float uDt;
  uniform float uReset;
  uniform sampler2D tFluid;
  uniform sampler2D tDye;
  uniform float uFluid;
  uniform mat4 uLocalToClip;
  uniform mat3 uFlowToLocal;
  uniform vec3 uWind;
  uniform float uFlowGain;  // 1 = carried exactly with the fluid
  uniform float uPointGive; // how much of any push the point takes
  uniform vec2 uPointerUv;      // the pointer, uv with the origin bottom-left
  uniform vec2 uPointerFlow;    // its velocity with a flick capped, viewport-heights per second
  uniform float uPointerSpeed;  // its speed as it really was, viewport-heights per second
  uniform float uPointerRadius; // viewport-heights
  uniform float uPointerOn;
  uniform float uAspect;        // viewport width / height
  uniform mat4 uGroupLastA[${GROUPS}];
  uniform mat4 uGroupLastB[${GROUPS}];
  uniform float uRide;

  ${TARGET}

  void main() {
    vec4 p = texture2D(tPos, vUv);
    vec4 seed = texture2D(tSeed, vUv);
    vec4 a = texture2D(tTargetA, vUv);
    vec4 b = texture2D(tTargetB, vUv);

    float point = npaIsPoint(a);
    float m = npaProgress(seed.x, point);
    vec3 target = npaTarget(a, b, seed, m, point);

    vec3 pos = p.xyz;
    float excite = p.w;

    if (uReset > 1.5) {
      // Rebuilt at another size: every particle goes straight to its place.
      pos = target;
      excite = 0.0;
    } else if (uReset > 0.5) {
      // Born as a loose cloud around the shape; the first second is it arriving.
      // The point is never scattered: it is there first and the drawing gathers round it.
      pos = target + (seed.xyz - 0.5) * 2.6 * (1.0 - point);
      excite = 0.0;
    } else {
      /* The ride. When a group turns (a ring of the gyroscope, a sheet that
         breathes) its grains are carried with it before they chase anything.
         Chasing alone leaves each grain a little behind its place, by an
         amount that depends on its own rate, and a ring turning at any speed
         then smears into a brush stroke. Carried first, a grain that was on
         its place is still on it, and the chase only has the leftovers.
         A place that moved further than a turn could take it in one frame was
         not carried, it was changed (another drawing, a jump in time), and
         that is the chase's business. */
      vec3 was = mix(
        (uGroupLastA[int(a.w)] * vec4(a.xyz, 1.0)).xyz,
        (uGroupLastB[int(b.w)] * vec4(b.xyz, 1.0)).xyz,
        m
      );
      vec3 now = mix(
        (uGroupA[int(a.w)] * vec4(a.xyz, 1.0)).xyz,
        (uGroupB[int(b.w)] * vec4(b.xyz, 1.0)).xyz,
        m
      );
      vec3 ride = now - was;
      pos += ride * uRide * step(dot(ride, ride), 0.0036);
    }

    vec3 d = target - pos;
    float dist = length(d);
    // The point's grains all chase at one rate and are never let off the
    // leash, so it crosses from one drawing to the next as one dot.
    float rate = mix(npaRate(seed.y, excite), 4.0, point);
    pos += d * (1.0 - exp(-rate * uDt));
    if (point < 0.5) {
      // Travelling particles wander; arrived ones do not. The wander is
      // proportional to the distance still to go and always weaker than the
      // slowest chase (|curl| stays under about 5, the slowest rate is 2), so it
      // bends a path without ever being able to hold a particle away from home.
      pos += curlNoise(pos * 1.5 + seed.z * 5.0 + uTime * 0.17) * min(dist, 0.6) * 0.35 * uDt;
    }

    // The cursor's wake, read back from screen space. Being on screen and
    // having a fluid to read are kept apart, because the pointer push below
    // needs the first without the second.
    vec4 clip = uLocalToClip * vec4(pos, 1.0);
    vec2 suv = clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5;
    float inside = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0) * step(0.0, clip.w);
    vec2 flow = texture2D(tFluid, suv).xy * inside * uFluid;
    float dye = texture2D(tDye, suv).x * inside * uFluid;
    // Light grains are carried further than heavy ones. The point is carried
    // a little, and all of it alike.
    float carry = mix(0.55 + 0.9 * seed.w, uPointGive, point);
    pos += uFlowToLocal * vec3(flow, 0.0) * uDt * uFlowGain * carry;
    excite = max(excite * exp(-uDt / 0.85), clamp(dye * 0.9, 0.0, 1.0));

    // Where there is no fluid the pointer pushes directly: the same shove
    // along its own motion and the same excitement, without the wake that
    // curls up and lingers after it.
    if (uPointerOn > 0.5) {
      vec2 dq = (suv - uPointerUv) * vec2(uAspect, 1.0);
      float fall = exp(-dot(dq, dq) / (uPointerRadius * uPointerRadius)) * inside;
      pos += uFlowToLocal * vec3(uPointerFlow, 0.0) * fall * uDt * uFlowGain * carry;
      excite = max(excite, fall * clamp(uPointerSpeed * 0.6, 0.0, 1.0));
    }

    pos += uWind * uDt * mix(0.35 + 0.65 * seed.w, 0.675 * uPointGive, point);

    gl_FragColor = vec4(pos, excite);
  }
`;

const POINTS_VERT = /* glsl */ `
  uniform sampler2D tPos;
  uniform sampler2D tSeed;
  uniform mat4 uBody;
  uniform vec2 uViewport;                    // the drawing buffer, device px
  uniform vec4 uDark[${MAX_DARK_RECTS}];     // ink bands: top, bottom in device px from the top
  uniform vec4 uCalm[${MAX_CALM}];           // centre xy and half-size zw, device px, y from the top
  uniform vec2 uCalmEdge[${MAX_CALM}];       // pad, fall: device px
  uniform float uCalmDepth;
  uniform float uPresence;

  uniform float uSide;        // side of the state texture
  uniform float uPoints;      // how many particles the point is made of
  uniform vec2 uLine;         // line grains in drawing A, in drawing B
  uniform vec2 uKeep;         // the share of them the page prints
  uniform vec2 uHaloKeep;     // the share of the close halo it prints
  uniform vec2 uPointOn;      // 1 where the drawing has its point, 0 where it has none
  uniform float uHold;        // 1 falling to 0 after a drawing is swapped in place
  uniform float uHoldCount;   // how many line grains the page was printing before the swap
  uniform float uSwingA[${GROUPS}];  // how fast each group of drawing A is being moved, body units per second
  uniform float uSwingB[${GROUPS}];

  uniform float uGrainPx;     // in-focus grain diameter at the body's centre, device px
  uniform float uBokehPx;     // blur diameter, device px, one body-radius off the focal plane
  uniform float uBlurCapPx;   // the most blur any grain gets, device px
  uniform float uBodyRadius;  // world units
  uniform float uBead;
  uniform float uFocus;
  uniform float uMaxPx;
  uniform float uBokehFalloff;
  uniform float uGain;
  uniform vec2 uLineLight;    // how much harder than a loose grain a line grain is lit, drawing A and B
  uniform vec2 uLineWide;     // and how much wider it is
  uniform float uExciteTint;

  uniform float uPaperPx;     // diameter of a printed dot at the body's centre, device px
  uniform vec2 uPaperRange;   // the smallest and the largest a printed dot gets, device px
  uniform float uPaperAlpha;
  uniform float uEdgePx;      // width of the anti-aliased rim of a hard dot, device px
  uniform vec2 uPaperGrow;    // how much wider a printed dot is where a drawing has too few grains to fill its lines
  uniform float uPointScale;
  uniform float uPointGrow;   // the same for the grains of the point

  uniform float uOver;        // 0: the drawing. 1: the pass after it, of the lines that stand in front of the point
  uniform vec2 uOverPoint;    // 1 where a drawing lets its lines pass in front of its point, A and B
  uniform float uPointNear;   // nearer the lens than this, a grain is in front of the point

  uniform vec3 uLight;
  uniform vec3 uLightAccent;
  uniform vec3 uInk;
  uniform vec3 uInkAccent;

  ${TARGET}

  varying float vInk;    // 1: this grain belongs to an ink ground, 0: to the page
  varying float vHard;   // 1: a hard dot, 0: a soft point of light
  varying float vPx;     // size of the sprite, device px
  varying float vDot;    // radius of a hard dot, device px
  varying float vAlpha;
  varying vec3 vColour;

  // A target's w packs three things: x = group, y = stratum (0 line, 1 close
  // halo, 2 dust), z = accent.
  vec3 npaUnpack(float w) {
    float group = floor(w);
    float f = w - group;
    float stratum = floor(f * 4.0 + 0.001);
    return vec3(group, stratum, step(0.0625, f - stratum * 0.25));
  }

  // Whether the page prints a grain. Of the line, the leading share: the line
  // grains are stored in rank order, so any leading share is evenly spaced
  // along every line. Of the close halo, a few. Of the dust, none.
  float npaPrinted(float stratum, float rank, float keep, float haloKeep, float pick) {
    float line = (1.0 - step(0.5, stratum)) * step(rank, keep);
    float halo = step(0.5, stratum) * (1.0 - step(1.5, stratum)) * (1.0 - step(haloKeep, pick));
    return line + halo;
  }

  void main() {
    // A grain that is not drawn is moved off the clip volume, so it is never
    // rasterised: over the page that is nine grains in ten.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    vInk = 0.0;
    vHard = 0.0;
    vPx = 1.0;
    vDot = 0.0;
    vAlpha = 0.0;
    vColour = vec3(0.0);
    if (uPresence <= 0.0) return;

    vec2 ref = position.xy;
    vec4 p = texture2D(tPos, ref);
    vec4 seed = texture2D(tSeed, ref);
    vec4 a = texture2D(tTargetA, ref);
    vec4 b = texture2D(tTargetB, ref);

    vec4 mv = viewMatrix * uBody * vec4(p.xyz, 1.0);
    vec4 clip = projectionMatrix * mv;
    float depth = max(1e-3, -mv.z);

    // The ground under the grain's centre decides which ink it is drawn in.
    // The fragment shader then refuses any fragment that lies on the other
    // ground, so nothing light is ever drawn on the page and the split falls
    // exactly on the band's edge.
    vec2 at = (clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5) * uViewport;
    at.y = uViewport.y - at.y;
    float ink = 0.0;
    for (int i = 0; i < ${MAX_DARK_RECTS}; i++) {
      ink = max(ink, step(uDark[i].x, at.y) * step(at.y, uDark[i].y));
    }

    float point = npaIsPoint(a);
    float m = npaProgress(seed.x, point);
    float excite = p.w;
    vec3 ua = npaUnpack(a.w);
    vec3 ub = npaUnpack(b.w);

    // Which of the two passes this grain is drawn in. Points are drawn in the
    // order they are stored, and the point is stored to come last, so left to
    // itself it covers whatever crosses it: a ring that has swung round in
    // front of it as much as one behind, which no solid thing does. A drawing
    // can ask for the grains of its lines that are nearer the lens than its
    // point to wait for a second pass, which is drawn after the point and so
    // over it. Every grain is drawn once, in one pass or the other. Only the
    // line: the glow and the dust round it stay under the point, which keeps
    // it a clean dot.
    float front = 0.0;
    if (point < 0.5) {
      float mine = step(0.5, m);
      float line = 1.0 - step(0.5, mix(ua.y, ub.y, mine));
      front = mix(uOverPoint.x, uOverPoint.y, mine) * line * step(depth, uPointNear);
    }
    if (abs(front - uOver) > 0.5) return;

    // A printed dot: depth shows only as size, three quarters at the back of
    // the body to five quarters at the front.
    float lean = clamp((uFocus - depth) / uBodyRadius, -1.0, 1.0);
    float dotPx = clamp(uPaperPx * (1.0 + 0.25 * lean), uPaperRange.x, uPaperRange.y);

    float alpha = 0.0;
    float hard = 1.0;
    float radius = 0.0;
    float size = 1.0;
    vec3 colour = vec3(0.0);

    if (point > 0.5) {
      // The point: solid, in focus and in the accent of its ground, whatever
      // else is going on. A drawing without one fades it out as it takes over.
      alpha = uPaperAlpha * mix(uPointOn.x, uPointOn.y, clamp(uMix, 0.0, 1.0));
      radius = 0.5 * dotPx * uPointScale * uPointGrow;
      colour = mix(uInkAccent, uLightAccent, ink);
    } else {
      // Behind a line of type the loose grains keep their voices down: full
      // relief inside the line's box grown by its pad, none a fall further
      // out. No scrim is needed, and the type loses no contrast.
      float relief = 0.0;
      for (int i = 0; i < ${MAX_CALM}; i++) {
        vec4 zone = uCalm[i];
        vec2 edge = uCalmEdge[i];
        float live = step(0.5, min(zone.z, zone.w));
        vec2 q = max(abs(at - zone.xy) - (zone.zw + edge.x), 0.0);
        relief = max(relief, (1.0 - smoothstep(0.0, max(edge.y, 1e-3), length(q))) * live);
      }
      float calm = 1.0 - uCalmDepth * relief;

      // The accent comes from the drawing alone. Excitement never changes a
      // grain's hue (uExciteTint is the old behaviour, one number away).
      float accent = clamp(max(mix(ua.z, ub.z, m), excite * uExciteTint), 0.0, 1.0);

      if (ink > 0.5) {
        // Mostly fine grains, with the occasional bead. A grain is a pen dot: its
        // size is set in pixels, not in the body's units, so a drawing placed small
        // is not drawn with a finer pen. Blur, on the other hand, belongs to the
        // picture and scales with it, up to a cap: past that it is fog.
        // The line carries the light: its grains are all fine ones and are lit
        // harder, so a ribbon of them adds up to a luminous stroke with a
        // clean edge. The beads and the faint discs belong to the loose grains
        // round it.
        float looseA = min(ua.y, 1.0);
        float looseB = min(ub.y, 1.0);
        float loose = mix(looseA, looseB, m);
        float lit = mix(mix(uLineLight.x, 1.0, looseA), mix(uLineLight.y, 1.0, looseB), m);
        float wide = mix(mix(uLineWide.x, 1.0, looseA), mix(uLineWide.y, 1.0, looseB), m);
        float bead = pow(seed.w, 30.0) * loose;
        float near = uFocus / depth;
        float core = uGrainPx * (0.55 + 0.75 * seed.z) * (1.0 + bead * uBead) * wide * near;
        float coc = min(abs(depth - uFocus) / uBodyRadius * uBokehPx * near, uBlurCapPx);
        float px = core + coc;

        const float MIN_PX = 1.6;
        size = clamp(px, MIN_PX, uMaxPx);

        // Out of focus, the same light is spread over a bigger disc. Below the
        // minimum size a point fades instead of shimmering between pixels.
        // Excitement is more light, never another colour.
        float twinkle = 0.86 + 0.14 * sin(uTime * (1.2 + seed.x * 2.6) + seed.z * 40.0);
        // A small grain loses most of its light to its own soft rim (the rim
        // is two pixels wide whatever the grain's size). The line is owed its
        // light at any pixel density, so its grains are given back what the
        // rim takes: a fit to the profile's mean, exact to a few per cent.
        float s = max(core, 2.0);
        float rim = mix(1.0 + 0.266 / s + 3.605 / (s * s), 1.0, loose);
        alpha = pow(min(1.0, core / max(px, 1e-3)), uBokehFalloff)
          * min(1.0, (px * px) / (MIN_PX * MIN_PX))
          * twinkle
          * uGain * lit * rim * (1.0 + excite * 0.6)
          * calm;
        hard = 0.0;
        colour = mix(uLight, uLightAccent, accent);
      } else {
        float index = floor(ref.x * uSide) + floor(ref.y * uSide) * uSide;
        float offset = index - uPoints;
        // A grain belongs to the drawing it is nearer to in its own progress,
        // and has a place in that drawing: where the simulation would hold it
        // if the morph stood at that end.
        float there = step(0.5, m);
        float printed = mix(
          npaPrinted(ua.y, offset / uLine.x, uKeep.x, uHaloKeep.x, seed.z),
          npaPrinted(ub.y, offset / uLine.y, uKeep.y, uHaloKeep.y, seed.z),
          there
        );
        // For a moment after a drawing is swapped in place, what was printed
        // lifts and fades instead of blinking out.
        float leaving = uHold * step(offset + 0.5, uHoldCount);
        if (max(printed, leaving) < 0.004) return;

        // Only what has arrived is printed: between two drawings the page shows
        // the point alone, and a drawing develops as its grains land. Arrived
        // means two things. The grain's own morph is over (or has not begun),
        // so a visitor who stops scrolling half way through one is not shown a
        // cloud at rest; and the grain is at its place in the drawing, not
        // merely on the moving spot it is chasing. A grain the cursor has
        // stirred stays in sight while it is pushed about, one size up.
        vec3 place = npaTarget(a, b, seed, there, 0.0);
        float settled = 1.0 - smoothstep(0.0, 0.03, m) + smoothstep(0.97, 1.0, m);
        // A drawing that is itself moving (a ring swinging open) leaves its
        // grains a little behind: by the speed of their group over the rate
        // they chase at. That much is not being away, and is allowed for, or
        // the page would lose every ring the moment it turned.
        float swing = mix(uSwingA[int(a.w)], uSwingB[int(b.w)], there);
        float slack = min(swing / max(npaRate(seed.y, excite), 0.25), 0.6);
        float arrive = (1.0 - smoothstep(0.02 + slack, 0.12 + slack, distance(p.xyz, place))) * settled;
        // Ink, not grey: a stirred grain keeps its full strength until its
        // excitement has all but gone, and only then lets go.
        float stirred = smoothstep(0.0, 0.3, excite);
        alpha = uPaperAlpha * max(printed * max(arrive, stirred), leaving) * calm;
        radius = 0.5 * dotPx * mix(uPaperGrow.x, uPaperGrow.y, there) * (1.0 + 0.35 * excite);
        colour = mix(uInk, uInkAccent, accent);
      }
    }

    alpha *= uPresence;
    if (alpha < 0.002) return;

    if (hard > 0.5) size = clamp(2.0 * radius + uEdgePx + 0.5, 1.0, uMaxPx);

    gl_Position = clip;
    gl_PointSize = size;
    vInk = ink;
    vHard = hard;
    vPx = size;
    vDot = radius;
    vAlpha = alpha;
    vColour = colour;
  }
`;

const POINTS_FRAG = /* glsl */ `
  uniform vec2 uViewport;
  uniform vec4 uDark[${MAX_DARK_RECTS}];
  uniform float uEdgePx;

  varying float vInk;
  varying float vHard;
  varying float vPx;
  varying float vDot;
  varying float vAlpha;
  varying vec3 vColour;

  void main() {
    // Which ground is under this fragment. A grain is drawn in the ink of the
    // ground under its centre, and where it overhangs the other ground it is cut.
    float y = uViewport.y - gl_FragCoord.y;
    float dark = 0.0;
    for (int i = 0; i < ${MAX_DARK_RECTS}; i++) {
      dark = max(dark, step(uDark[i].x, y) * step(y, uDark[i].y));
    }
    if (abs(dark - vInk) > 0.5) discard;

    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(c, c);
    float a;

    if (vHard > 0.5) {
      // A printed dot: ink or not ink, with a rim narrower than a pixel. No
      // falloff, no flat disc, no twinkle.
      float dist = sqrt(r2) * 0.5 * vPx;
      a = clamp((vDot - dist) / max(uEdgePx, 1e-3) + 0.5, 0.0, 1.0) * vAlpha;
    } else {
      if (r2 > 1.0) discard;
      float r = sqrt(r2);
      float edge = 1.0 - smoothstep(1.0 - 2.0 / max(vPx, 2.0), 1.0, r);
      // A grain is a soft dot; a defocused one is a flat disc with a faint rim,
      // which is what a real lens does to a point of light.
      float big = smoothstep(4.0, 14.0, vPx);
      float disc = mix(exp(-r2 * 2.2), 0.78 + 0.3 * smoothstep(0.5, 1.0, r), big) * edge;
      a = clamp(disc * vAlpha, 0.0, 1.0);
    }
    if (a <= 0.0) discard;

    // Light on ink and ink on paper are the same operation: a coloured point
    // laid over what is there. Laid over one another, light points converge on
    // their own colour instead of clipping to white, which is the roll-off an
    // additive pass would need a tone-mapper for.
    gl_FragColor = vec4(vColour * a, a);
  }
`;

/**
 * What the body needs to know about a drawing besides its particles.
 */
export interface ShapeInfo {
  /** How many of its grains are line grains. They follow the point's grains, in rank order. */
  line: number;
  /** The share of the line grains the page prints when the body's radius is 300 CSS px and it has 262,144 points. */
  paper: number;
  /** False for a drawing that has no point: the point fades out as that drawing takes over. */
  bead: boolean;
  /** Where the point rests in body space, before its group's matrix. */
  at: Vec3;
  /** True for a drawing whose lines pass in front of its point (`ShapeDef.overPoint`). */
  over: boolean;
}

const ORIGIN: Vec3 = [0, 0, 0];

/** The `ShapeInfo` of a sampled shape. */
export function shapeInfo(def: ShapeDef, sample: ShapeSample): ShapeInfo {
  return {
    line: sample.line,
    paper: def.paper ?? 0.1,
    bead: def.bead !== null,
    at: def.bead ?? ORIGIN,
    over: def.overPoint === true,
  };
}

/* How far in front of the point's centre a grain has to be to count as in
   front of the point, in body units: the point's own radius, near enough (it
   is 0.058 in the mark and 0.056 elsewhere). */
const POINT_CLEAR = 0.06;

/**
 * A pointer that pushes the particles directly, for tiers that run without the
 * fluid. `u`, `v` are uv with the origin bottom-left. The flow is the pointer's
 * velocity as measured, in viewport-heights per second: the body caps a flick
 * itself. `radius` is in viewport-heights and should follow the body, so that
 * the push is the same share of the drawing at any size: pass 0.35 of the
 * body's radius on screen, `0.35 * radiusPx / viewportHeightPx`.
 */
export interface BodyPointer {
  u: number;
  v: number;
  flowX: number;
  flowY: number;
  radius: number;
}

export interface BodyUpdate {
  /** Seconds, already clamped by the caller. */
  dt: number;
  /** Seconds on the body's own clock. */
  time: number;
  /** The perspective camera the points are drawn with. */
  camera: THREE.PerspectiveCamera;
  /** Places the body in the world. */
  body: THREE.Matrix4;
  /** 0..1 between shape A and shape B. */
  mix: number;
  fluid?: Fluid | null;
  /** Direct push, for tiers without the fluid. Both may be given at once. */
  pointer?: BodyPointer | null;
  /** Width and height of the drawing buffer, device px. */
  viewport: readonly [number, number];
  /** Device pixels per CSS pixel of that buffer. */
  dpr: number;
  /** World units per second. */
  wind?: THREE.Vector3 | null;
}

type Sampler = THREE.IUniform<THREE.Texture | null>;
const sampler = (value: THREE.Texture | null = null): Sampler => ({ value });

/* The canvas is "linear flat": whatever a shader writes goes to the screen
   unconverted. THREE.Color reads a hex as sRGB and stores it as linear, so each
   colour is converted back, leaving the uniform holding the sRGB numbers that
   display as its CSS hex. */
const displayColour = (hex: string) => new THREE.Color(hex).convertLinearToSRGB();

const identityGroups = () => Array.from({ length: GROUPS }, () => new THREE.Matrix4());

/* The uniforms are built by plain functions so that their types are inferred
   from what they hold. `Pass.uniforms` and `ShaderMaterial.uniforms` are open
   records of untyped values; the body writes through these typed handles and
   never reads a value back as `any`.

   Anything set to a bare 0 here is a tunable: it is written from the body's own
   properties when the body is built and again on every update, so the numbers
   live in one place. */
function simUniforms(
  seeds: THREE.Texture,
  groupsA: THREE.Matrix4[],
  groupsB: THREE.Matrix4[],
  lastA: THREE.Matrix4[],
  lastB: THREE.Matrix4[]
) {
  return {
    tPos: sampler(),
    tSeed: sampler(seeds),
    tTargetA: sampler(),
    tTargetB: sampler(),
    uGroupA: { value: groupsA },
    uGroupB: { value: groupsB },
    /* The same matrices as they stood at the last step, and whether they can
       be trusted (not on the first frame, nor the frame after a drawing was
       changed). See the simulation's "ride". */
    uGroupLastA: { value: lastA },
    uGroupLastB: { value: lastB },
    uRide: { value: 0 },
    uMix: { value: 0 },
    uSpread: { value: 0 },
    uBurst: { value: 0 },
    uShimmer: { value: 0 },
    uLineShimmer: { value: 0 },
    uTime: { value: 0 },
    uDt: { value: 1 / 60 },
    uReset: { value: 1 },
    tFluid: sampler(),
    tDye: sampler(),
    uFluid: { value: 0 },
    uLocalToClip: { value: new THREE.Matrix4() },
    uFlowToLocal: { value: new THREE.Matrix3() },
    uWind: { value: new THREE.Vector3() },
    uLeash: { value: 0 },
    uFlowGain: { value: 0 },
    uPointGive: { value: 0 },
    uPointerUv: { value: new THREE.Vector2() },
    uPointerFlow: { value: new THREE.Vector2() },
    uPointerSpeed: { value: 0 },
    // Never zero, even with the pointer off: the shader divides by its square.
    uPointerRadius: { value: 0.1 },
    uPointerOn: { value: 0 },
    uAspect: { value: 1 },
  };
}

type SimUniforms = ReturnType<typeof simUniforms>;

function drawUniforms(seeds: THREE.Texture, sim: SimUniforms, side: number, points: number) {
  return {
    tPos: sampler(),
    tSeed: sampler(seeds),
    // Everything the target is worked out from is shared with the simulation,
    // object for object: the page asks "has this grain arrived" of the very
    // numbers the grain is chasing.
    tTargetA: sim.tTargetA,
    tTargetB: sim.tTargetB,
    uGroupA: sim.uGroupA,
    uGroupB: sim.uGroupB,
    uMix: sim.uMix,
    uSpread: sim.uSpread,
    uBurst: sim.uBurst,
    uShimmer: sim.uShimmer,
    uLineShimmer: sim.uLineShimmer,
    uTime: sim.uTime,
    uLeash: sim.uLeash,
    uBody: { value: new THREE.Matrix4() },
    uViewport: { value: new THREE.Vector2(1, 1) },
    // top > bottom is a band no fragment can be inside.
    uDark: { value: Array.from({ length: MAX_DARK_RECTS }, () => new THREE.Vector4(1, 0, 0, 0)) },
    // A zone with no size is switched off.
    uCalm: { value: Array.from({ length: MAX_CALM }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uCalmEdge: { value: Array.from({ length: MAX_CALM }, () => new THREE.Vector2(0, 1)) },
    uCalmDepth: { value: 0 },
    // Nothing shows until the first update has said where the body is.
    uPresence: { value: 0 },
    uSide: { value: side },
    uPoints: { value: points },
    uLine: { value: new THREE.Vector2(1, 1) },
    uKeep: { value: new THREE.Vector2(0, 0) },
    uHaloKeep: { value: new THREE.Vector2(0, 0) },
    uPointOn: { value: new THREE.Vector2(1, 1) },
    uHold: { value: 0 },
    uHoldCount: { value: 0 },
    uSwingA: { value: new Array<number>(GROUPS).fill(0) },
    uSwingB: { value: new Array<number>(GROUPS).fill(0) },
    uGrainPx: { value: 3 },
    uBokehPx: { value: 20 },
    uBlurCapPx: { value: 12 },
    uBodyRadius: { value: 1 },
    uBead: { value: 0 },
    uFocus: { value: 6 },
    uMaxPx: { value: 0 },
    uBokehFalloff: { value: 0 },
    uGain: { value: 0 },
    uLineLight: { value: new THREE.Vector2(1, 1) },
    uLineWide: { value: new THREE.Vector2(1, 1) },
    uExciteTint: { value: 0 },
    uPaperPx: { value: 2 },
    uPaperRange: { value: new THREE.Vector2(1, 4) },
    uPaperAlpha: { value: 0 },
    uEdgePx: { value: 1 },
    uPaperGrow: { value: new THREE.Vector2(1, 1) },
    uPointScale: { value: 0 },
    uPointGrow: { value: 1 },
    // The first pass. The second has a uniform of its own under this name and shares every other.
    uOver: { value: 0 },
    uOverPoint: { value: new THREE.Vector2(0, 0) },
    uPointNear: { value: 0 },
    // The tokens, as they display.
    uLight: { value: displayColour('#f0efec') },
    uLightAccent: { value: displayColour('#c9a37a') },
    uInk: { value: displayColour('#121212') },
    uInkAccent: { value: displayColour('#6b4423') },
  };
}

type DrawUniforms = ReturnType<typeof drawUniforms>;

/** The largest point this context will rasterise, in device px. */
function pointSizeLimit(renderer: THREE.WebGLRenderer): number {
  const gl = renderer.getContext();
  const range: unknown = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
  // A lost context answers null; the default is then left as it is.
  return range instanceof Float32Array && range.length > 1 && range[1] > 0 ? range[1] : Infinity;
}

function isFiniteMatrix(m: THREE.Matrix4): boolean {
  const e = m.elements;
  for (let i = 0; i < 16; i += 1) if (!Number.isFinite(e[i])) return false;
  return true;
}

function isFinitePointer(p: BodyPointer): boolean {
  return (
    Number.isFinite(p.u) &&
    Number.isFinite(p.v) &&
    Number.isFinite(p.flowX) &&
    Number.isFinite(p.flowY) &&
    Number.isFinite(p.radius)
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function readInfo(into: ShapeInfo, from: Partial<ShapeInfo> | null | undefined, count: number): void {
  into.line = from?.line ?? count;
  into.paper = from?.paper ?? 0.1;
  into.bead = from?.bead ?? true;
  into.at = from?.at ?? ORIGIN;
  into.over = from?.over ?? false;
}

export class ParticleBody {
  /** Side of the state texture; the body has `size * size` points. */
  readonly size: number;
  readonly count: number;
  /** The float type the state is held in. */
  readonly type: THREE.TextureDataType;
  readonly points: THREE.Points;
  /** One matrix per rigid group of shape A and of shape B, written by the caller every frame. */
  readonly groupsA: THREE.Matrix4[];
  readonly groupsB: THREE.Matrix4[];

  /** In-focus grain diameter of a point of light, CSS px. */
  grain = 1.6;
  /** Blur diameter, as a fraction of the body's radius on screen, one radius off the focal plane. */
  bokeh = 0.034;
  /** The most blur any grain gets, CSS px. Past this a line stops being a line. */
  blurCap = 6;
  /** Per-shape multiplier on the blur. */
  aperture = 1;
  /** 0..1, multiplies every point's alpha. Under 0.01 the simulation is not stepped and nothing is drawn. */
  presence = 1;
  /** Throw the particles into a loose cloud round the target on the next step. */
  needsReset = true;

  /** How far an excited particle is let off its target, 0..1. */
  leash = 0.8;
  /** 1 = carried exactly with the fluid. */
  flowGain = 0.6;
  /** How staggered a morph is: 0 moves every particle on the same cue. */
  spread = 0.7;
  /** How far a path bows out through the curl field mid-morph, body units. */
  burst = 0.22;
  /** The amplitude of the drift at rest, body units. */
  shimmer = 0.01;
  /** The share of that drift the grains of the line take, 0..1. At 1 a ring of radius 300 px wanders 10 px out of round. */
  lineShimmer = 0.15;
  /** Alpha of a light point on an ink ground. */
  gain = 0.3;
  /**
   * How full a line of light is: about the number of grains deep a line is
   * stacked once each grain's alpha is counted. The grains of a line are lit
   * harder and drawn wider the more thinly they are spread, so that a line adds
   * up to the same stroke of light at any size and any population. Zero lights
   * them like the loose grains.
   */
  lineFill = 1.5;
  /** How much wider than a loose grain a grain of the line may be drawn to get there. */
  lineWide = 4;
  /** Alpha of a printed dot on the paper, and of the point on either ground. */
  inkAlpha = 0.92;
  /** How much bigger than a grain the occasional bead of light is. */
  bead = 3.2;
  /** The largest a point is drawn, device px. Starts at 64, or at the context's own limit if that is lower. */
  maxPx: number;
  /** How quickly a point dims as it defocuses. */
  bokehFalloff = 1.55;

  /** Diameter of a printed dot at the body's centre, CSS px. Depth takes it from three quarters of this to five. */
  paperGrain = 2.1;
  /** The smallest a printed dot gets however far back it is, CSS px. */
  paperMin = 1.4;
  /** And the largest, however far forward. */
  paperMax = 2.2;
  /**
   * Width of the anti-aliased rim of a printed dot, CSS px. A tenth of a pixel
   * on purpose: a dot two pixels wide with a one-pixel rim is all rim, and a
   * line of those is grey, not ink. The price is paid in motion, where a hard
   * dot crossing a pixel flips it outright instead of fading through it;
   * `1 / dpr` gives a rim one device pixel wide, which moves like silk and
   * prints like pencil.
   */
  paperEdge = 0.1;
  /**
   * The close halo the page prints, as a multiple of the line's own share and
   * never more than a fifth of it. Zero: the page prints the line and nothing
   * else, and no stray speck sits beside a ring.
   */
  paperHalo = 0;
  /**
   * How much wider a printed dot may get. Once every line grain is printed
   * and a line is still too thin (a small population in a large drawing), the
   * dots grow to keep the line's weight, up to this.
   */
  paperGrow = 1.6;
  /** How much bigger than a printed dot the grains of the point are. */
  pointScale = 1.25;
  /** How much of the fluid's flow, the pointer's push and the wind the point takes. */
  pointGive = 0.15;
  /** How far a stirred grain is tinted toward the accent, 0..1. Zero: excitement never changes hue. */
  exciteTint = 0;
  /** How much of a loose grain's alpha a calm zone takes away at full relief. */
  calm = 0.66;
  /** Seconds the departing drawing gets to lift and fade after `switchTarget()`. */
  hold = 0.3;

  private readonly seedTexture: THREE.DataTexture;
  private readonly state: PingPong;
  private readonly sim: Pass;
  private readonly simUniforms: SimUniforms;
  private readonly material: THREE.ShaderMaterial;
  private readonly drawUniforms: DrawUniforms;
  private readonly geometry: THREE.BufferGeometry;
  private readonly pointLimit: number;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly infoA: ShapeInfo;
  private readonly infoB: ShapeInfo;
  /** Place every particle exactly on its target on the next step. */
  private needsSeed = false;
  private holdLeft = 0;
  private holdCount = 0;
  /** How many line grains the page is printing as of the last update. */
  private printing = 0;
  /** The group matrices as of the last update, to tell how fast each group is being moved. */
  private readonly lastA = identityGroups();
  private readonly lastB = identityGroups();
  /** False until the matrices above belong to the drawings now bound. */
  private tracking = false;

  private readonly inverse = new THREE.Matrix3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly viewProj = new THREE.Matrix4();
  private readonly localToClip = new THREE.Matrix4();
  private readonly centre = new THREE.Vector3();
  private readonly pointA = new THREE.Vector3();
  private readonly pointB = new THREE.Vector3();
  private readonly compileCamera = new THREE.Camera();
  /** The second pass and its material: the lines in front of the point, drawn over it. */
  private readonly over: THREE.Points;
  private readonly overMaterial: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, { size = 512, seed = 3 }: { size?: number; seed?: number } = {}) {
    const type = renderableFloatType(renderer);
    if (type === null) throw new Error('No renderable float texture type');

    this.renderer = renderer;
    this.size = size;
    this.count = size * size;
    this.type = type;
    this.infoA = { line: this.count, paper: 0.1, bead: true, at: ORIGIN, over: false };
    this.infoB = { line: this.count, paper: 0.1, bead: true, at: ORIGIN, over: false };

    // Four numbers per particle that never change: what makes each one itself.
    const rand = mulberry32(seed);
    const seeds = new Float32Array(this.count * 4);
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = rand();
    this.seedTexture = dataTexture(seeds, size, THREE.FloatType);

    this.state = new PingPong(size, size, { type, filter: THREE.NearestFilter });

    this.groupsA = identityGroups();
    this.groupsB = identityGroups();

    this.simUniforms = simUniforms(this.seedTexture, this.groupsA, this.groupsB, this.lastA, this.lastB);
    this.sim = new Pass(SIM, this.simUniforms);

    /* position.xy is the particle's address in the state texture. The
       addresses are laid down last particle first, because points are drawn in
       the order they are stored and a shape stores its point first: this way
       the dust goes down first, then the halo, then the line, and the point is
       drawn last, on top of whatever crosses it. (A drawing whose lines pass
       in front of its point has those grains drawn after it, by the second
       pass below.) */
    const refs = new Float32Array(this.count * 3);
    for (let k = 0; k < this.count; k += 1) {
      const i = this.count - 1 - k;
      refs[k * 3] = ((i % size) + 0.5) / size;
      refs[k * 3 + 1] = (Math.floor(i / size) + 0.5) / size;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(refs, 3));

    this.drawUniforms = drawUniforms(this.seedTexture, this.simUniforms, size, pointCount(this.count));
    const drawn = (uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        vertexShader: POINTS_VERT,
        fragmentShader: POINTS_FRAG,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The shader writes the numbers that are to be displayed; nothing downstream may remap them.
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      });
    this.material = drawn(this.drawUniforms);

    this.points = new THREE.Points(this.geometry, this.material);
    // The geometry holds texture addresses, not positions, so its bounds mean nothing.
    this.points.frustumCulled = false;

    /* The second pass: the same grains and the same numbers, drawn straight
       after the first, for the lines that stand in front of the point (see
       `front` in the shader). It shares every uniform with the first but the
       one that says which pass it is, and one program serves both. It hangs
       from the first so that whoever shows, hides or moves the body moves
       both, and it is switched off whenever no drawing in play asks for it,
       so a body that does not need it does not pay for it. */
    this.overMaterial = drawn({ ...this.drawUniforms, uOver: { value: 1 } });
    this.over = new THREE.Points(this.geometry, this.overMaterial);
    this.over.frustumCulled = false;
    this.over.renderOrder = 1;
    this.over.visible = false;
    this.points.add(this.over);

    this.pointLimit = pointSizeLimit(renderer);
    this.maxPx = Math.min(64, this.pointLimit);
    this.writeTuning();
  }

  /** A shape array (vec4 per particle) as a texture the body can target. The caller owns it and disposes of it. */
  shape(array: Float32Array): THREE.DataTexture {
    if (array.length !== this.count * 4) throw new Error('shape has the wrong particle count');
    return dataTexture(array, this.size, THREE.FloatType);
  }

  /**
   * The two drawings the body moves between. With one, it simply holds it.
   *
   * Each comes with what the page needs to know to print it. Left out, a
   * drawing is taken to be all line, printed at a tenth, with its point. Safe
   * to call on every frame: nothing is allocated.
   */
  setShapes(
    a: THREE.Texture,
    b?: THREE.Texture | null,
    infoA?: Partial<ShapeInfo> | null,
    infoB?: Partial<ShapeInfo> | null
  ): void {
    const s = this.simUniforms;
    // Another drawing's groups start from wherever they are: that jump is not motion.
    if (s.tTargetA.value !== a || s.tTargetB.value !== (b ?? a)) this.tracking = false;
    s.tTargetA.value = a;
    s.tTargetB.value = b ?? a;
    readInfo(this.infoA, infoA, this.count);
    // The same drawing in both slots is the same drawing, whether or not it was described twice.
    readInfo(this.infoB, infoB ?? (b && b !== a ? null : infoA), this.count);
  }

  /**
   * Say that the drawing was just swapped in place (the body stays where it
   * is and is handed a new target). On the page the old drawing would blink
   * out, because none of its grains has arrived anywhere yet; this gives what
   * was printed `hold` seconds to lift and fade. Call it in the same frame as
   * the `setShapes` that makes the swap, before `update`, in either order.
   */
  switchTarget(): void {
    this.holdLeft = this.hold;
    this.holdCount = this.printing;
  }

  /**
   * Advance the simulation one frame and write the uniforms the points are
   * drawn with. Leaves the renderer's render target as it found it.
   */
  update({
    dt,
    time,
    camera,
    body,
    mix,
    fluid = null,
    pointer = null,
    viewport,
    dpr,
    wind = null,
  }: BodyUpdate): void {
    /* The state feeds itself: a NaN written into it never leaves. A frame
       whose numbers are not numbers is dropped whole, and the body carries on
       from the last good one. */
    const sound =
      Number.isFinite(dt) &&
      dt >= 0 &&
      Number.isFinite(time) &&
      Number.isFinite(mix) &&
      isFiniteMatrix(body) &&
      Number.isFinite(viewport[0]) &&
      Number.isFinite(viewport[1]) &&
      Number.isFinite(dpr);
    if (!sound) return;

    /* The same goes for the camera. Where a particle is on screen decides
       what the fluid and the pointer do to it, so a projection that is not
       made of numbers would reach the state too. */
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.localToClip.multiplyMatrices(this.viewProj, body);
    if (!isFiniteMatrix(this.localToClip)) return;

    const s = this.simUniforms;
    const m = this.drawUniforms;

    this.writeTuning();
    s.uTime.value = time;
    s.uMix.value = mix;

    // How far the body is from the lens decides both focus and how big a
    // viewport-height of fluid velocity is in body units.
    this.centre.setFromMatrixPosition(body).applyMatrix4(camera.matrixWorldInverse);
    const depth = Math.max(0.01, -this.centre.z);
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);

    /* With the body all but absent there is nothing to see move, so the
       simulation is not run at all, and a pending reset waits for the frame
       that does run. The same goes for a body that has been given no drawing
       yet. */
    const drawable = s.tTargetA.value !== null;
    const presence = Number.isFinite(this.presence) ? clamp(this.presence, 0, 1) : 0;
    const shown = drawable && presence >= 0.01;
    if (shown) {
      s.uLocalToClip.value.copy(this.localToClip);

      const heightToWorld = 2 * depth * tanHalfFov;
      this.inverse.setFromMatrix4(body).invert();
      this.right.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(heightToWorld).applyMatrix3(this.inverse);
      this.up.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(heightToWorld).applyMatrix3(this.inverse);
      s.uFlowToLocal.value.set(
        this.right.x, this.up.x, 0,
        this.right.y, this.up.y, 0,
        this.right.z, this.up.z, 0
      );

      if (wind && Number.isFinite(wind.x + wind.y + wind.z)) s.uWind.value.copy(wind).applyMatrix3(this.inverse);
      else s.uWind.value.set(0, 0, 0);

      if (pointer && isFinitePointer(pointer)) {
        /* A flick is capped the way the fluid's strokes are: however fast the
           pointer went, the shove is that of a pointer that covered FLICK in
           this frame. How excited the grains get still follows the real speed. */
        const speed = Math.hypot(pointer.flowX, pointer.flowY);
        const travel = speed * dt;
        const cap = travel > FLICK ? FLICK / travel : 1;
        s.uPointerUv.value.set(pointer.u, pointer.v);
        s.uPointerFlow.value.set(pointer.flowX * cap, pointer.flowY * cap);
        s.uPointerSpeed.value = speed;
        s.uPointerRadius.value = Math.max(pointer.radius, 1e-4);
        s.uPointerOn.value = 1;
      } else {
        s.uPointerOn.value = 0;
      }
      s.uAspect.value = viewport[0] / Math.max(1, viewport[1]);

      s.uDt.value = dt;
      s.tFluid.value = fluid ? fluid.texture : null;
      s.tDye.value = fluid ? fluid.dyeTexture : null;
      s.uFluid.value = fluid ? 1 : 0;
      s.uReset.value = this.needsSeed ? 2 : this.needsReset ? 1 : 0;
      s.uRide.value = this.tracking ? 1 : 0;
      // A drawing that has just been thrown or placed has nothing left over to fade.
      if (this.needsSeed || this.needsReset) this.holdLeft = 0;
      this.needsReset = false;
      this.needsSeed = false;

      this.step(this.renderer);
    }

    const radius = body.getMaxScaleOnAxis();
    const pxPerUnit = viewport[1] / (2 * tanHalfFov) / depth;
    m.tPos.value = this.state.texture;
    m.uBody.value.copy(body);
    m.uFocus.value = depth;
    // Kept off zero for the shader's sake; the blur below still falls to nothing with the body.
    m.uBodyRadius.value = Math.max(radius, 1e-6);
    m.uGrainPx.value = this.grain * dpr;
    m.uBokehPx.value = this.bokeh * this.aperture * radius * pxPerUnit;
    m.uBlurCapPx.value = this.blurCap * dpr;
    m.uPaperPx.value = this.paperGrain * dpr;
    m.uPaperRange.value.set(this.paperMin * dpr, this.paperMax * dpr);
    m.uEdgePx.value = Math.max(this.paperEdge * dpr, 1e-3);
    m.uViewport.value.set(viewport[0], viewport[1]);
    // The body's own threshold: under it nothing was stepped, so nothing is drawn either.
    m.uPresence.value = shown ? presence : 0;

    /* How much of each line the page prints. A dot is a fixed size in pixels,
       so the number of dots a line needs goes with the drawing's area on
       screen; and a smaller population has fewer line grains to choose from,
       so a larger share of them is needed for the same count. */
    const radiusCss = dpr > 0 ? (radius * pxPerUnit) / dpr : 0;
    const scale = (radiusCss / PAPER_RADIUS) ** 2 * (PAPER_COUNT / this.count);
    const keepA = clamp(this.infoA.paper * scale, 0.004, 1);
    const keepB = clamp(this.infoB.paper * scale, 0.004, 1);
    // Never zero: the shader divides by it.
    const lineA = Math.max(1, this.infoA.line);
    const lineB = Math.max(1, this.infoB.line);
    m.uLine.value.set(lineA, lineB);
    m.uKeep.value.set(keepA, keepB);
    m.uHaloKeep.value.set(Math.min(0.2, this.paperHalo * keepA), Math.min(0.2, this.paperHalo * keepB));
    m.uPointOn.value.set(this.infoA.bead ? 1 : 0, this.infoB.bead ? 1 : 0);

    /* The second pass, where a drawing in play lets its lines pass in front
       of its point. The point is where its drawing puts it, carried by its
       own group, and between two drawings it is between the two places. A
       grain is in front of it once it is nearer the lens than the point's
       centre by the point's radius. */
    const wantsOver = this.infoA.over || this.infoB.over;
    this.over.visible = wantsOver;
    m.uOverPoint.value.set(this.infoA.over ? 1 : 0, this.infoB.over ? 1 : 0);
    if (wantsOver) {
      this.pointA.fromArray(this.infoA.at).applyMatrix4(this.groupsA[POINT_GROUP]);
      this.pointB.fromArray(this.infoB.at).applyMatrix4(this.groupsB[POINT_GROUP]);
      this.pointA.lerp(this.pointB, clamp(mix, 0, 1)).applyMatrix4(body).applyMatrix4(camera.matrixWorldInverse);
      m.uPointNear.value = -this.pointA.z - POINT_CLEAR * radius;
    }
    // Where even every grain is not enough, the shortfall is made up in the dots' area.
    const grow = Math.max(1, this.paperGrow);
    m.uPaperGrow.value.set(
      clamp(Math.sqrt(this.infoA.paper * scale), 1, grow),
      clamp(Math.sqrt(this.infoB.paper * scale), 1, grow)
    );
    /* The point has to stay solid. It is 3% of the population inside a ball
       of at most 0.06 of the body's radius: its grains grow once there are
       fewer than about six layers of them across that disc. */
    m.uPointGrow.value = clamp(Math.sqrt((0.46 * radiusCss * radiusCss) / this.count), 1, 2);

    /* The same number serves the light. The paper share says how thinly a
       drawing's line grains are spread: where the page needs a large share of
       them to fill a line with dots, each has that much more of the line to
       light on ink. The extra goes to alpha first and then to width. */
    this.lightLine(this.infoA.paper * scale, m.uLineLight.value, m.uLineWide.value, 'x');
    this.lightLine(this.infoB.paper * scale, m.uLineLight.value, m.uLineWide.value, 'y');

    this.measureSwing(this.groupsA, this.lastA, m.uSwingA.value, dt);
    this.measureSwing(this.groupsB, this.lastB, m.uSwingB.value, dt);
    this.tracking = true;

    if (this.holdLeft > 0) this.holdLeft = Math.max(0, this.holdLeft - dt);
    const held = this.hold > 0 ? clamp(this.holdLeft / this.hold, 0, 1) : 0;
    m.uHold.value = held * held * (3 - 2 * held);
    m.uHoldCount.value = this.holdCount;
    // Remembered for the next swap: by then `setShapes` may already have replaced the drawing.
    const e = clamp(mix, 0, 1);
    const along = e * e * (3 - 2 * e);
    this.printing = keepA * lineA + (keepB * lineB - keepA * lineA) * along;
  }

  /** Dark ground bands, as [top, bottom] in device pixels from the top of the canvas. */
  setDarkRects(rects: ReadonlyArray<readonly [number, number]>): void {
    const u = this.drawUniforms.uDark.value;
    for (let i = 0; i < MAX_DARK_RECTS; i += 1) {
      const r = rects[i];
      if (r) u[i].set(r[0], r[1], 0, 0);
      else u[i].set(1, 0, 0, 0);
    }
  }

  /**
   * Calm zones: the boxes of the lines of type the loose grains keep quiet
   * behind. Each is [centre x, centre y, half width, half height, pad, fall]
   * in device pixels, y from the top of the canvas. Relief is full inside the
   * box grown by `pad` on every side and falls to nothing over the next `fall`
   * pixels. The point takes no notice of them.
   */
  setCalm(zones: ReadonlyArray<readonly [number, number, number, number, number?, number?]>): void {
    const u = this.drawUniforms.uCalm.value;
    const edge = this.drawUniforms.uCalmEdge.value;
    for (let i = 0; i < MAX_CALM; i += 1) {
      const z = zones[i];
      if (z) {
        u[i].set(z[0], z[1], z[2], z[3]);
        edge[i].set(z[4] ?? 0, z[5] ?? 1);
      } else {
        u[i].set(0, 0, 0, 0);
        edge[i].set(0, 1);
      }
    }
  }

  /** Throw the particles into a loose cloud round the target on the next step. The same as setting `needsReset`. */
  reset(): void {
    this.needsReset = true;
    this.needsSeed = false;
  }

  /**
   * Place every particle exactly on its target on the next step, with nothing
   * to see arrive. For a body rebuilt at another size in the middle of a page:
   * the drawing must not fly apart because the population changed.
   */
  seed(): void {
    this.needsSeed = true;
    this.needsReset = false;
  }

  /**
   * Has both programs built ahead of their first use: the simulation, which
   * draws into the state, and the points, which draw into `target` (the canvas
   * if it is left out). Settles when neither will stall a frame.
   */
  compile(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null = null): Promise<void> {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(target);
    // The points belong to someone else's scene; three is content to compile an object on its own.
    const points = renderer.compileAsync(this.points, this.compileCamera);
    renderer.setRenderTarget(previous, face, mip);
    return Promise.all([this.sim.compile(renderer, this.state.write), points]).then(() => undefined);
  }

  /**
   * Does, under the cover, the work a first frame would otherwise stall on:
   * uploads the seeds and whichever drawings are bound, and runs the
   * simulation twice over no time at all, once into each side of the state.
   * Nothing moves, and a pending `reset()` or `seed()` is still pending
   * afterwards.
   */
  warm(renderer: THREE.WebGLRenderer): void {
    const s = this.simUniforms;
    renderer.initTexture(this.seedTexture);
    const a = s.tTargetA.value;
    const b = s.tTargetB.value;
    if (a) renderer.initTexture(a);
    if (b && b !== a) renderer.initTexture(b);

    s.uDt.value = 0;
    s.uReset.value = 0;
    s.uFluid.value = 0;
    s.uPointerOn.value = 0;
    s.tFluid.value = null;
    s.tDye.value = null;
    this.step(renderer);
    this.step(renderer);
  }

  dispose(): void {
    this.state.dispose();
    this.seedTexture.dispose();
    this.sim.dispose();
    this.material.dispose();
    this.overMaterial.dispose();
    this.geometry.dispose();
  }

  /* How fast each group is being moved, in body units per second: the size of
     the change in its matrix since the last frame. For a turn this reads about
     1.4 times the speed of a grain one unit from the axis, which errs on the
     side of keeping a moving line in print. */
  private measureSwing(groups: THREE.Matrix4[], last: THREE.Matrix4[], out: number[], dt: number): void {
    for (let g = 0; g < GROUPS; g += 1) {
      const now = groups[g].elements;
      const then = last[g].elements;
      let sum = 0;
      for (let i = 0; i < 16; i += 1) {
        const d = now[i] - then[i];
        sum += d * d;
      }
      const speed = this.tracking && dt > 0 ? Math.sqrt(sum) / dt : 0;
      out[g] = Number.isFinite(speed) ? speed : 0;
      last[g].copy(groups[g]);
    }
  }

  private lightLine(share: number, light: THREE.Vector2, wide: THREE.Vector2, slot: 'x' | 'y'): void {
    /* What a grain of the line has to carry, over what a loose grain does:
       the line's area per grain (all of them, not only the printed share),
       `lineFill` deep, against the light of one loose grain. */
    const need = (this.lineFill * share * LINE_AREA) / Math.max(1e-6, this.gain * GRAIN_WORTH * this.grain ** 2);
    const boost = Math.max(1, need);
    // A grain cannot be more than opaque: past 0.8 the rest is made up in area.
    const lit = Math.min(Math.sqrt(boost), Math.max(1, 0.8 / Math.max(this.gain, 1e-6)));
    light[slot] = lit;
    wide[slot] = clamp(Math.sqrt(boost / lit), 1, Math.max(1, this.lineWide));
  }

  /* One pass of the simulation with the uniforms as they stand. This runs in
     the middle of someone else's frame, so whatever target was bound goes back
     exactly as it was. */
  private step(renderer: THREE.WebGLRenderer): void {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    this.simUniforms.tPos.value = this.state.texture;
    this.sim.render(renderer, this.state.write);
    this.state.swap();
    renderer.setRenderTarget(previous, face, mip);
  }

  private writeTuning(): void {
    const s = this.simUniforms;
    const m = this.drawUniforms;
    s.uSpread.value = this.spread;
    s.uBurst.value = this.burst;
    s.uShimmer.value = this.shimmer;
    s.uLineShimmer.value = clamp(this.lineShimmer, 0, 1);
    // Past 1 the chase would run backwards and throw an excited particle away from home.
    s.uLeash.value = clamp(this.leash, 0, 1);
    s.uFlowGain.value = this.flowGain;
    s.uPointGive.value = this.pointGive;
    m.uBead.value = this.bead;
    m.uMaxPx.value = Math.min(this.maxPx, this.pointLimit);
    m.uBokehFalloff.value = this.bokehFalloff;
    m.uGain.value = this.gain;
    m.uExciteTint.value = clamp(this.exciteTint, 0, 1);
    m.uPaperAlpha.value = this.inkAlpha;
    m.uPointScale.value = this.pointScale;
    m.uCalmDepth.value = clamp(this.calm, 0, 1);
  }
}
