'use client';

/* The frame loop writes to the body, its matrices and the fluid directly. */

'use no memo';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { isCovered } from '@/lib/motion/curtain';
import type { DeviceTier } from '@/lib/webgl/capabilities';
import { ParticleBody, shapeInfo, type BodyPointer, type ShapeInfo } from '@/lib/webgl/particles/body';
import {
  CALM_STRIDE,
  createBodyFrame,
  listShapesInUse,
  publishBodyState,
  readCalm,
  resolveBody,
  subscribeAnchors,
  takePulse,
  type BodyFrame,
} from '@/lib/webgl/particles/director';
import { Fluid } from '@/lib/webgl/particles/fluid';
import { renderableFloatType } from '@/lib/webgl/particles/gpu';
import { MAX_GROUNDS, readGrounds, type GroundRect } from '@/lib/webgl/particles/grounds';
import { Governor, LEVELS, LOW_DPR, startingLevel } from '@/lib/webgl/particles/quality';
import { SHAPES, dropShapes, getShape, type ShapeDef, type ShapeKey } from '@/lib/webgl/particles/shapes';
import { holdStageReady } from '@/lib/webgl/stageStatus';
import { EXCITE_TINT } from '@/lib/site/flags';

/**
 * The particle body, on the Stage.
 *
 * One population of grains that holds one drawing at a time and follows the
 * slots the pages register (`ParticleAnchor`). The director says where it is
 * and what it is drawing on this frame; the body simulates and draws; this
 * component is the joinery between them: it turns the director's pixels into a
 * place in the world, tells the body where the ink is, feeds it the pointer
 * and the scroll, and decides when it is there at all.
 *
 * It renders nothing of its own. The points are added to the scene it is
 * given, and the Stage's single draw callback draws that scene with the hero
 * camera, after the field and before the glass.
 */

interface Entry {
  def: ShapeDef;
  texture: THREE.DataTexture;
  info: ShapeInfo;
}

interface Rig {
  body: ParticleBody;
  fluid: Fluid | null;
  scene: THREE.Scene;
  /** Watches frame times and asks for a smaller population when the machine cannot keep up. */
  governor: Governor;
  shapes: Map<ShapeKey, Entry>;
  /** Idle callbacks still to run. */
  pending: Set<number>;
  presence: number;
  /** Seconds since the body last arrived. The drawings' own motion runs on it. */
  time: number;
  energy: number;
  wind: number;
  lastScrollY: number;
  lastSwitch: number;
  lastStation: string | null;
  /** The slot the body is locked to, looked up once per station. */
  slot: Element | null;
  slotFor: string | null;
  cleared: boolean;
  broken: boolean;
  /** The Stage's wrapper, which carries the attributes the capture tool reads. */
  node: HTMLElement | null;
}

const pointer = {
  x: 0,
  y: 0,
  /** Where it was on the last frame that read it. */
  px: 0,
  py: 0,
  at: 0,
  has: false,
  fine: false,
  flowX: 0,
  flowY: 0,
};

/* Scratch, so the frame allocates nothing. */
const frame: BodyFrame = createBodyFrame();
const view = { width: 0, height: 0, scrollY: 0, maxScroll: 0 };
const bodyMatrix = new THREE.Matrix4();
const qA = new THREE.Quaternion();
const qB = new THREE.Quaternion();
const qBody = new THREE.Quaternion();
const qGaze = new THREE.Quaternion();
const eA = new THREE.Euler();
const eB = new THREE.Euler();
const eGaze = new THREE.Euler();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const wind = new THREE.Vector3();
const buffer = new THREE.Vector2();
const bead = new THREE.Vector3();
const grounds: GroundRect[] = [];
const darkRects: Array<[number, number]> = Array.from({ length: MAX_GROUNDS }, () => [0, 0]);
const darkList: Array<[number, number]> = [];
const calmNumbers = new Float32Array(6 * CALM_STRIDE);
const calmZones: Array<[number, number, number, number, number, number]> = Array.from({ length: 6 }, () => [
  0, 0, 0, 0, 0, 0,
]);
const calmList: Array<[number, number, number, number, number, number]> = [];
const push: BodyPointer = { u: 0, v: 0, flowX: 0, flowY: 0, radius: 0 };
const gaze = { x: 0, y: 0 };

const smooth = (t: number) => t * t * (3 - 2 * t);

function entry(rig: Rig, key: ShapeKey): Entry {
  let found = rig.shapes.get(key);
  if (!found) {
    const def = SHAPES[key];
    const sample = getShape(key, rig.body.count);
    found = { def, texture: rig.body.shape(sample.array), info: shapeInfo(def, sample) };
    rig.shapes.set(key, found);
  }
  return found;
}

/**
 * Sample the drawings this page uses before they are needed, one per idle
 * moment, and let go of the ones it does not. Placing a quarter of a million
 * grains takes tens of milliseconds, which is a dropped frame if it happens
 * while something is moving.
 */
function tend(rig: Rig): void {
  const wanted = listShapesInUse();
  for (const [key, held] of rig.shapes) {
    if (wanted.includes(key) || key === frame.from || key === frame.to) continue;
    held.texture.dispose();
    rig.shapes.delete(key);
  }
  dropShapes([...rig.shapes.keys(), ...wanted]);

  const idle =
    typeof window.requestIdleCallback === 'function'
      ? (run: () => void) => window.requestIdleCallback(run, { timeout: 1200 })
      : (run: () => void) => window.setTimeout(run, 120);
  for (const key of wanted) {
    if (rig.shapes.has(key)) continue;
    const handle = idle(() => {
      rig.pending.delete(handle);
      // The page may have changed while this waited its turn.
      if (!rig.broken && listShapesInUse().includes(key)) entry(rig, key);
    });
    rig.pending.add(handle);
  }
}

/** A body of `size` squared grains, in the scene and hidden until it is stepped. */
function raise(gl: THREE.WebGLRenderer, scene: THREE.Scene, size: number): ParticleBody {
  const body = new ParticleBody(gl, { size });
  body.points.visible = false;
  // Stirred grains keep their own colour unless the site's switch says otherwise.
  body.exciteTint = EXCITE_TINT;
  scene.add(body.points);
  return body;
}

/**
 * The same drawing with fewer grains, when the machine cannot hold its frame
 * rate. The new body is set down on its drawing at once (`seed`), so a visitor
 * sees the picture thin a little, not start again.
 */
function shrink(rig: Rig, gl: THREE.WebGLRenderer, size: number): void {
  const old = rig.body;
  rig.scene.remove(old.points);
  for (const held of rig.shapes.values()) held.texture.dispose();
  rig.shapes.clear();
  old.dispose();
  // Every sampled drawing was made for the old population.
  dropShapes();
  const next = raise(gl, rig.scene, size);
  next.seed();
  rig.body = next;
  if (rig.node) rig.node.dataset.stageParticles = String(next.count);
}

export default function ParticleField({
  tier,
  software = false,
  scene,
  camera,
}: {
  tier: DeviceTier;
  software?: boolean;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}) {
  const gl = useThree((state) => state.gl);
  const rigRef = useRef<Rig | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const stageNode = gl.domElement.closest<HTMLElement>('[data-stage-tier]');
    if (tier === 'none' || renderableFloatType(gl) === null) {
      // No float target to simulate into: the page runs without the body.
      root.dataset.body = 'off';
      return;
    }

    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const level = startingLevel(tier, {
      cores: navigator.hardwareConcurrency ?? 4,
      coarse,
      width: window.innerWidth,
      software,
    });
    const body = raise(gl, scene, LEVELS[level]);
    const fluid = tier === 'high' ? new Fluid(gl) : null;
    fluid?.resize(window.innerWidth, window.innerHeight);

    const rig: Rig = {
      body,
      fluid,
      scene,
      /* The canvas keeps its own pixel ratio (R3F sets it again whenever the
         Stage renders), so the governor is told there is none to lower and
         its every step is a smaller population. */
      governor: new Governor(level, { pixelRatio: Math.min(gl.getPixelRatio(), LOW_DPR) }),
      shapes: new Map(),
      pending: new Set(),
      presence: 0,
      time: 0,
      energy: 0,
      wind: 0,
      lastScrollY: window.scrollY,
      lastSwitch: 0,
      lastStation: null,
      slot: null,
      slotFor: null,
      cleared: true,
      broken: false,
      node: stageNode,
    };
    rigRef.current = rig;
    root.dataset.body = 'on';
    if (stageNode) stageNode.dataset.stageParticles = String(body.count);

    /* Everything expensive happens here, under the intro or the route's cover,
       and the Stage is not called ready until it has: the programs are built,
       the first drawing is sampled and uploaded, and one step has run. */
    const first = listShapesInUse()[0];
    holdStageReady(
      Promise.all([body.compile(gl), fluid ? fluid.compile(gl) : Promise.resolve()]).then(() => {
        if (rig.broken || rigRef.current !== rig) return;
        if (first) {
          const held = entry(rig, first);
          rig.body.setShapes(held.texture, held.texture, held.info, held.info);
        }
        rig.body.warm(gl);
      })
    );

    tend(rig);
    const unsubscribe = subscribeAnchors(() => tend(rig));

    pointer.fine = window.matchMedia('(pointer: fine)').matches;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.at = performance.now();
      if (!pointer.has) {
        pointer.px = pointer.x;
        pointer.py = pointer.y;
        pointer.has = true;
      }
    };
    const onLeave = () => {
      pointer.has = false;
    };
    const onResize = () => fluid?.resize(window.innerWidth, window.innerHeight);
    /* A context that comes back comes back empty: the state is all zeros,
       every grain at the centre. Count the body as gone, so the next frame
       throws it into its cloud and it arrives the way it does anywhere else. */
    const canvas = gl.domElement;
    const onRestored = () => {
      rig.presence = 0;
    };
    canvas.addEventListener('webglcontextrestored', onRestored);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    window.addEventListener('resize', onResize);

    return () => {
      rig.broken = true;
      rigRef.current = null;
      unsubscribe();
      canvas.removeEventListener('webglcontextrestored', onRestored);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('resize', onResize);
      const cancel =
        typeof window.cancelIdleCallback === 'function'
          ? (handle: number) => window.cancelIdleCallback(handle)
          : (handle: number) => window.clearTimeout(handle);
      for (const handle of rig.pending) cancel(handle);
      scene.remove(rig.body.points);
      for (const held of rig.shapes.values()) held.texture.dispose();
      rig.body.dispose();
      fluid?.dispose();
      dropShapes();
      publishBodyState({ x: 0, y: 0, radius: 0, presence: 0, inPlace: null, shape: null, beadX: 0, beadY: 0 });
      delete root.dataset.body;
      if (stageNode) {
        stageNode.dataset.stageParticles = '0';
        stageNode.dataset.stageHero = 'off';
      }
    };
  }, [gl, tier, software, scene, camera]);

  /* Priority 0: before the Stage's own callback, which draws. */
  useFrame((state, rawDelta) => {
    const rig = rigRef.current;
    if (!rig || rig.broken) return;
    try {
      step(rig, state.gl, state.size, camera, rawDelta);
    } catch (error) {
      /* An exception here would be thrown again on every frame, from R3F's own
         loop. Say so once, take the body down, and let the rest of the Stage
         carry on. */
      rig.broken = true;
      rig.body.points.visible = false;
      document.documentElement.dataset.body = 'off';
      publishBodyState({ x: 0, y: 0, radius: 0, presence: 0, inPlace: null, shape: null, beadX: 0, beadY: 0 });
      console.warn('[stage] the particle body stopped:', error);
    }
  }, 0);

  return null;
}

function step(
  rig: Rig,
  gl: THREE.WebGLRenderer,
  size: { width: number; height: number },
  camera: THREE.PerspectiveCamera,
  rawDelta: number
): void {
  const { body, fluid } = rig;
  const dt = Math.min(Math.max(rawDelta, 0), 1 / 30);
  const { width, height } = size;
  if (width <= 0 || height <= 0) return;

  view.width = width;
  view.height = height;
  view.scrollY = window.scrollY;
  view.maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  resolveBody(view, frame);

  /* Is it there at all? Not under a cover, not off screen, and not inside a
     band whose shutter is still rising (it would be drawn in the wrong ink on
     the columns that have not come up yet). */
  let wanted = frame.active && !isCovered() ? frame.presence : 0;
  /* The governor measures the machine's own frame time on frames that draw no
     grains, and can judge nothing until it has. That is half a second at the
     start, under the intro on a first visit. */
  if (rig.governor.base === 0) wanted = 0;
  if (wanted > 0) {
    const reach = frame.radius * 1.6;
    if (frame.x + reach < 0 || frame.x - reach > width || frame.y + reach < 0 || frame.y - reach > height) wanted = 0;
  }
  if (wanted > 0 && frame.station !== null) {
    /* Looked up again when the element has left the page: a route change can
       bring back a slot with the same id, and the old one would go on
       answering with the shutter of a band that is no longer there. */
    if (rig.slotFor !== frame.station || (rig.slot !== null && !rig.slot.isConnected)) {
      rig.slotFor = frame.station;
      rig.slot = document.querySelector(`[data-particle-slot="${CSS.escape(frame.station)}"]`);
    }
    const shutter = rig.slot?.closest<HTMLElement>('[data-shutter]')?.dataset.shutter;
    if (shutter === 'armed' || shutter === 'rising') wanted = 0;
  }

  const before = rig.presence;
  const eased = before + (wanted - before) * (1 - Math.exp(-6 * dt));
  const most = dt / 0.55;
  rig.presence = Math.min(before + most, Math.max(before - most, eased));
  if (wanted === 0 && rig.presence < 0.01) rig.presence = 0;

  /* Scroll, in viewport-heights per second: the wind, and half of what wakes
     the drawing up. Read every frame so a jump while hidden is not a gust. */
  const scrolled = view.scrollY - rig.lastScrollY;
  rig.lastScrollY = view.scrollY;
  const speed = dt > 0 ? scrolled / dt / height : 0;
  rig.wind += (Math.max(-2.5, Math.min(2.5, speed)) - rig.wind) * (1 - Math.exp(-8 * dt));

  const stageNode = rig.node;

  if (rig.presence < 0.01) {
    body.points.visible = false;
    rig.governor.calibrate(rawDelta * 1000);
    if (!rig.cleared) {
      fluid?.clear();
      rig.cleared = true;
      publishBodyState({ x: frame.x, y: frame.y, radius: frame.radius, presence: 0, inPlace: null, shape: null, beadX: frame.x, beadY: frame.y });
      if (stageNode && stageNode.dataset.stageHero !== 'off') stageNode.dataset.stageHero = 'off';
    }
    rig.energy = 0;
    takePulse();
    return;
  }

  if (before < 0.01) {
    // It arrives: out of a loose cloud, on a clock of its own.
    body.reset();
    rig.time = 0;
    rig.energy = 0;
    /* The pointer was not followed while the body was away. Without this the
       first stroke would run from wherever it was then to where it is now,
       right across the screen. */
    pointer.px = pointer.x;
    pointer.py = pointer.y;
  }
  rig.cleared = false;
  rig.time += dt;
  body.points.visible = true;

  const from = entry(rig, frame.from);
  const to = frame.to === frame.from ? from : entry(rig, frame.to);
  body.setShapes(from.texture, to.texture, from.info, to.info);
  if (frame.switchId !== rig.lastSwitch && frame.station === rig.lastStation && before >= 0.01) body.switchTarget();
  rig.lastSwitch = frame.switchId;
  rig.lastStation = frame.station;

  const perPixel = (2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360)) / height;

  /* The pointer, in the frame rather than in its handler so every GL call
     happens inside the loop. A stroke parts the body through the fluid; where
     there is no fluid it pushes the grains directly. */
  const now = performance.now();
  let stirring = false;
  if (pointer.has && pointer.fine) {
    const dx = (pointer.x - pointer.px) / height;
    const dy = -(pointer.y - pointer.py) / height;
    const moved = Math.hypot(dx, dy);
    const fresh = now - pointer.at < 60;
    const near = Math.hypot(pointer.x - frame.x, pointer.y - frame.y) < frame.radius * 1.2;
    if (fresh && moved > 0.0004) {
      stirring = near;
      pointer.flowX = dx / Math.max(dt, 1 / 240);
      pointer.flowY = dy / Math.max(dt, 1 / 240);
      if (fluid) {
        // A flick is capped: the cursor should part the body, not erase it.
        const k = Math.min(1, 0.03 / moved);
        fluid.splat(
          pointer.px / width,
          1 - pointer.py / height,
          pointer.x / width,
          1 - pointer.y / height,
          dx * k * 6,
          dy * k * 6,
          0.045 + Math.min(moved, 0.04),
          Math.min(1, moved * 26)
        );
      }
    } else if (now - pointer.at > 80) {
      pointer.flowX *= 0.8;
      pointer.flowY *= 0.8;
    }
    pointer.px = pointer.x;
    pointer.py = pointer.y;
  }

  // A page may ask the body to answer something (a message sent): a shove outwards from its centre.
  const pulse = takePulse();
  if (pulse > 0 && fluid) {
    const cx = frame.x / width;
    const cy = 1 - frame.y / height;
    const ring = (frame.radius * 0.45) / height;
    for (let k = 0; k < 8; k += 1) {
      const a = (k / 8) * Math.PI * 2;
      const ox = (Math.cos(a) * ring * height) / width;
      const oy = Math.sin(a) * ring;
      fluid.splat(cx + ox * 0.6, cy + oy * 0.6, cx + ox, cy + oy, Math.cos(a) * 0.5 * pulse, Math.sin(a) * 0.5 * pulse, 0.06, 1);
    }
  }

  /* Energy: 0 at rest, towards 1 while the visitor stirs the drawing or the
     page is moving, and back over a couple of seconds. */
  const awake = stirring || Math.abs(rig.wind) > 0.15;
  rig.energy += ((awake ? 1 : 0) - rig.energy) * (1 - Math.exp(-dt / (awake ? 0.2 : 0.7)));

  for (const group of body.groupsA) group.identity();
  for (const group of body.groupsB) group.identity();
  from.def.animate?.(body.groupsA, rig.time, rig.energy);
  to.def.animate?.(body.groupsB, rig.time, rig.energy);
  eA.set(0, 0, 0);
  eB.set(0, 0, 0);
  from.def.tilt?.(rig.time, eA, rig.energy);
  to.def.tilt?.(rig.time, eB, rig.energy);
  qA.setFromEuler(eA);
  qB.setFromEuler(eB);
  const m = smooth(Math.min(1, Math.max(0, frame.mix)));
  qBody.slerpQuaternions(qA, qB, m);

  // It leans a little toward the cursor, where there is one.
  const gx = pointer.has && pointer.fine ? (pointer.x / width) * 2 - 1 : 0;
  const gy = pointer.has && pointer.fine ? (pointer.y / height) * 2 - 1 : 0;
  const lean = 1 - Math.exp(-3 * dt);
  gaze.x += (gx * 0.1 - gaze.x) * lean;
  gaze.y += (gy * 0.07 - gaze.y) * lean;
  eGaze.set(gaze.y, gaze.x, 0);
  qGaze.setFromEuler(eGaze);
  qBody.premultiply(qGaze);

  position.set((frame.x - width / 2) * perPixel, -(frame.y - height / 2) * perPixel, 0);
  scale.setScalar(Math.max(frame.radius, 1) * perPixel);
  bodyMatrix.compose(position, qBody, scale);
  body.aperture = (from.def.aperture ?? 1) * (1 - m) + (to.def.aperture ?? 1) * m;
  body.presence = rig.presence;

  gl.getDrawingBufferSize(buffer);
  const perCss = buffer.y / height;

  // Where the ink is on this frame, in device px from the top.
  const bands = readGrounds(height, grounds);
  darkList.length = 0;
  for (let i = 0; i < bands && i < MAX_GROUNDS; i += 1) {
    darkRects[i][0] = grounds[i].top * perCss;
    darkRects[i][1] = grounds[i].bottom * perCss;
    darkList.push(darkRects[i]);
  }
  body.setDarkRects(darkList);

  // The lines of type the loose grains keep quiet behind.
  const zones = readCalm(calmNumbers);
  calmList.length = 0;
  for (let i = 0; i < zones && i < calmZones.length; i += 1) {
    const zone = calmZones[i];
    for (let k = 0; k < 6; k += 1) zone[k] = calmNumbers[i * CALM_STRIDE + k] * perCss;
    calmList.push(zone);
  }
  body.setCalm(calmList);

  wind.set(0, rig.wind * 0.55 * frame.radius * perPixel, 0);

  let direct: BodyPointer | null = null;
  if (!fluid && pointer.has && pointer.fine) {
    push.u = pointer.x / width;
    push.v = 1 - pointer.y / height;
    push.flowX = pointer.flowX;
    push.flowY = pointer.flowY;
    push.radius = (0.35 * frame.radius) / height;
    direct = push;
  }

  fluid?.step(dt);
  body.update({
    dt,
    time: rig.time,
    camera,
    body: bodyMatrix,
    mix: frame.mix,
    fluid,
    pointer: direct,
    viewport: [buffer.x, buffer.y],
    dpr: gl.getPixelRatio(),
    wind,
  });

  // Where the walnut point is on screen, for anything in the DOM that points at it.
  const at = (m < 0.5 ? from : to).def.bead;
  bead.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0);
  bead.applyMatrix4((m < 0.5 ? body.groupsA : body.groupsB)[7]).applyMatrix4(bodyMatrix);
  publishBodyState({
    x: frame.x,
    y: frame.y,
    radius: frame.radius,
    presence: rig.presence,
    inPlace: frame.inPlace,
    shape: m < 0.5 ? frame.from : frame.to,
    beadX: width / 2 + bead.x / perPixel,
    beadY: height / 2 - bead.y / perPixel,
  });

  if (stageNode) {
    const hero = frame.inPlace !== null ? 'on' : 'off';
    if (stageNode.dataset.stageHero !== hero) stageNode.dataset.stageHero = hero;
  }

  /* Slow for a second and a half with the drawing showing: from the next
     frame it is drawn with fewer grains. Never the other way in a session. */
  if (rig.governor.sample(rawDelta * 1000, rig.presence > 0.5) === 'level') {
    shrink(rig, gl, rig.governor.size);
  }
}
