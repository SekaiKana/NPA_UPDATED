'use client';

/* The render loop writes to cameras, materials and render targets directly. */

'use no memo';

import { Canvas, createPortal, useFrame, useThree, type RootState } from '@react-three/fiber';
import { ShaderGradient } from '@shadergradient/react';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { tierSettings, type DeviceTier } from '@/lib/webgl/capabilities';
import { setGlassEnabled } from '@/lib/webgl/glassStore';
import {
  GROUND_COLUMNS,
  MAX_GROUNDS,
  readGroundShapes,
  type GroundShape,
} from '@/lib/webgl/particles/grounds';
import { failStage, reportStageFrame } from '@/lib/webgl/stageStatus';
import GlassLayer from './GlassLayer';
import ParticleField from './ParticleField';
import ParticleSpray from './ParticleSpray';
import SprayRig from './SprayRig';

/* ShaderGradientCanvas applies this before mounting the gradient. Since we own
   the Canvas, we do it ourselves. These chunks were removed from three in r152
   and no longer exist on 0.183, so it is inert here — kept only to mirror the
   library's own setup exactly. */
function useShaderChunkPatch() {
  useEffect(() => {
    const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
    chunks.uv2_pars_vertex = '';
    chunks.uv2_vertex = '';
    chunks.uv2_pars_fragment = '';
    chunks.encodings_fragment = '';
  }, []);
}

/* -------------------------------------------------------------------------
 * Scenes and cameras
 *
 * Module scope, one of each for the life of the page. They are handed to
 * portals while rendering and written to inside the frame loop, and an object
 * held by a hook may be one or the other but not both: the compiler's lint
 * reads a ref passed during render, or a write to a memoised value, as the
 * mistake it usually is. Nothing here touches the DOM, and the module is only
 * ever loaded in the browser (StageMount imports it with ssr off).
 * ---------------------------------------------------------------------- */

/** The field. The gradient ships a camera rig that would otherwise take over
    whichever camera it is given, so it gets one of its own. */
const gradientScene = new THREE.Scene();
const gradientCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

/**
 * The one perspective camera, shared by the particle body and the spray. On
 * the axis at z = 11, looking at the origin, and it never moves: both of them
 * turn pixels into world units by assuming exactly that.
 */
export const heroCamera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
heroCamera.position.set(0, 0, 11);
heroCamera.lookAt(0, 0, 0);

/**
 * Where the particle body is mounted. It is drawn with `heroCamera`, after
 * the field and before the glass, and only while it has a visible child, so
 * an empty or hidden body costs no pass.
 */
export const bodyScene = new THREE.Scene();

/** The glass quads: pixels under the root orthographic camera, like the field
    quad, but in a scene of their own so they can be drawn over the body. */
const glassScene = new THREE.Scene();

/** The spray and its lights. */
const heroScene = new THREE.Scene();

/* -------------------------------------------------------------------------
 * The field's wash and the ink
 *
 * An ink band is a DOM plate under the canvas (GroundPlates). The canvas has
 * to leave it alone: anything drawn over a plate tints it, and the ink has to
 * measure as the token. So the field quad is told where the ink is, down to
 * the steps of a shutter that is still rising, and draws nothing there.
 *
 * At rest the wash runs up to the ink's edge, as it did when an opaque
 * section covered the canvas. Where the browser scrolls the page itself (a
 * touch, the keyboard, the scrollbar) the DOM moves on the compositor a frame
 * or more ahead of this canvas, and a wash that stopped at where the ink was
 * would lie over where the ink now is, a pale strip along the edge for as long
 * as the finger moved. So for as long as the page is being moved that way the
 * wash stands a couple of frames of travel clear of the ink and comes in
 * softly beyond that, and it settles back to the edge once the page is still.
 * A scroll that Lenis drives arrives in step with the frame and changes
 * nothing.
 *
 * These are module scope so the frame loop can write them (see above); the
 * quad's material holds the same objects.
 * ---------------------------------------------------------------------- */

/** Where an unused band is parked: far enough off the canvas to touch nothing. */
const NOWHERE = -1e7;
/** How wide the soft edge is while the browser scrolls, as a share of the viewport's height. */
const FIELD_FEATHER = 0.2;
/** How many frames of travel the wash stands clear of the ink, on top of that. */
const CLEAR_FRAMES = 2;
/** The most it stands clear, as a share of the viewport's height. A jump is not a scroll. */
const CLEAR_MAX = 0.5;
/** Seconds for the soft edge to fall to about a third once the page is still. */
const SETTLE = 0.2;

const fieldUniforms = {
  /** Ink bands as (top, bottom), device px from the top of the canvas. */
  uDark: {
    value: Array.from({ length: MAX_GROUNDS }, () => new THREE.Vector2(NOWHERE, NOWHERE)),
  },
  /** Per band and per column: how far below the band's top the ink starts, device px. */
  uStep: { value: new Float32Array(MAX_GROUNDS * GROUND_COLUMNS) },
  /** Size of the drawing buffer, device px. */
  uBuffer: { value: new THREE.Vector2(1, 1) },
  /** 0 at rest, 1 while the browser is scrolling the page itself. */
  uMoving: { value: 0 },
  /** While moving: how far the wash stands clear of the ink, device px. */
  uClear: { value: 0 },
  /** While moving: the width of the soft edge beyond that, device px. */
  uFeather: { value: 1 },
};

/** The ink on this frame, read once and used by the field and by the spray. */
const groundShapes: GroundShape[] = [];
const savedScissor = new THREE.Vector4();

/** The scroll position on the last frame, and what it has set in motion (CSS px). */
let lastScrollY = Number.NaN;
let fieldMoving = 0;
let fieldClear = 0;

/**
 * Reads where the ink is on this frame, tells the field quad, and returns how
 * many bands `groundShapes` now holds.
 */
function placeInk(gl: THREE.WebGLRenderer, height: number, delta: number): number {
  const scrollY = window.scrollY;
  const moved = Number.isNaN(lastScrollY) ? 0 : Math.abs(scrollY - lastScrollY);
  lastScrollY = scrollY;
  /* Lenis marks the root while it is the one moving the page. Anything else
     that moved it was the browser. */
  const browser = moved > 0 && !document.documentElement.classList.contains('lenis-smooth');
  const keep = Math.exp(-Math.max(0, delta) / SETTLE);
  const travel = browser ? moved * CLEAR_FRAMES : 0;
  fieldMoving = browser ? 1 : fieldMoving * keep;
  if (fieldMoving < 0.004) fieldMoving = 0;
  fieldClear =
    fieldMoving === 0 ? 0 : Math.min(height * CLEAR_MAX, Math.max(travel, fieldClear * keep));

  const buffer = gl.getDrawingBufferSize(fieldUniforms.uBuffer.value);
  const perPx = buffer.y / height;
  const feather = height * FIELD_FEATHER;
  const reach = fieldMoving > 0 ? fieldClear + feather : 2;
  const count = readGroundShapes(height, reach, groundShapes);
  const steps = fieldUniforms.uStep.value;
  for (let i = 0; i < MAX_GROUNDS; i += 1) {
    const dark = fieldUniforms.uDark.value[i];
    if (i < count) {
      const shape = groundShapes[i];
      dark.set(shape.top * perPx, shape.bottom * perPx);
      for (let c = 0; c < GROUND_COLUMNS; c += 1) {
        steps[i * GROUND_COLUMNS + c] = shape.steps[c] * perPx;
      }
    } else {
      dark.set(NOWHERE, NOWHERE);
      steps.fill(0, i * GROUND_COLUMNS, (i + 1) * GROUND_COLUMNS);
    }
  }
  fieldUniforms.uMoving.value = fieldMoving;
  fieldUniforms.uClear.value = fieldClear * perPx;
  fieldUniforms.uFeather.value = Math.max(1, feather * perPx);
  return count;
}

function hasVisibleChild(scene: THREE.Scene): boolean {
  const { children } = scene;
  for (let i = 0; i < children.length; i += 1) {
    if (children[i].visible) return true;
  }
  return false;
}

/* -------------------------------------------------------------------------
 * The spray's pass
 * ---------------------------------------------------------------------- */

/* The spray's file is not to be touched, so its mesh is found rather than
   handed over: it is the only InstancedMesh in its scene. */
function findInstancedMesh(root: THREE.Object3D): THREE.InstancedMesh | null {
  if ((root as THREE.InstancedMesh).isInstancedMesh) return root as THREE.InstancedMesh;
  for (const child of root.children) {
    const hit = findInstancedMesh(child);
    if (hit) return hit;
  }
  return null;
}

let sprayMesh: THREE.InstancedMesh | null = null;

/** How far the spray is let in under an ink edge, CSS px. Drawn over the
    plate a ball is dark on dark and this much of it cannot be seen, while a
    sliver of bone between a cut ball and the ink would be. */
const SPRAY_BLEED = 1.5;

/* One strip of bone, in CSS px from the top left. three's scissor is in CSS
   px too, with its origin at the bottom left. */
function drawSprayStrip(
  gl: THREE.WebGLRenderer,
  height: number,
  top: number,
  bottom: number,
  left: number,
  right: number
): void {
  if (bottom - top < 1 || right - left < 1) return;
  gl.setScissor(
    left - SPRAY_BLEED,
    height - bottom - SPRAY_BLEED,
    right - left + 2 * SPRAY_BLEED,
    bottom - top + 2 * SPRAY_BLEED
  );
  gl.render(heroScene, heroCamera);
}

/**
 * Draws the spray, on the bone only.
 *
 * The pass exists only while the spray is in the air, which is half a minute
 * after the reel on the homepage and never anywhere else. The footer used to
 * be opaque and hid any ball that reached it. It is see-through now, and a
 * ball over its plate shows, so the pass is clipped to the bone instead and a
 * ball still vanishes at the ink's edge: one draw per strip of bone on screen,
 * under a scissor. While a shutter is rising the strips follow its columns,
 * because the footer's steps hid the balls column by column too.
 */
function drawSpray(gl: THREE.WebGLRenderer, width: number, height: number, bands: number): void {
  // Found once. A mesh that has been taken out of its scene has been replaced.
  if (sprayMesh === null || sprayMesh.parent === null) sprayMesh = findInstancedMesh(heroScene);
  if (sprayMesh === null || !sprayMesh.visible) return;

  if (bands === 0) {
    gl.render(heroScene, heroCamera);
    return;
  }

  // Top to bottom. The registry answers in the order sections registered.
  for (let i = 1; i < bands; i += 1) {
    const shape = groundShapes[i];
    let j = i - 1;
    while (j >= 0 && groundShapes[j].top > shape.top) {
      groundShapes[j + 1] = groundShapes[j];
      j -= 1;
    }
    groundShapes[j + 1] = shape;
  }

  const scissorWasOn = gl.getScissorTest();
  gl.getScissor(savedScissor);
  gl.setScissorTest(true);

  /* `from` is where the ink above ended. Each band adds the bone down to its
     own top, then whatever its shutter still holds open below that, one strip
     per run of columns standing at the same height. */
  let from = 0;
  for (let i = 0; i < bands; i += 1) {
    const { top, bottom, left, right, steps } = groundShapes[i];
    drawSprayStrip(gl, height, from, Math.min(top, height), 0, width);

    const open = Math.max(from, top);
    const column = (right - left) / GROUND_COLUMNS;
    let c = 0;
    while (c < GROUND_COLUMNS) {
      let end = c + 1;
      while (end < GROUND_COLUMNS && steps[end] === steps[c]) end += 1;
      if (steps[c] > 0) {
        const foot = Math.min(top + steps[c], bottom, height);
        drawSprayStrip(gl, height, open, foot, left + c * column, left + end * column);
      }
      c = end;
    }
    from = Math.max(from, bottom);
  }
  drawSprayStrip(gl, height, from, height, 0, width);

  gl.setScissor(savedScissor);
  gl.setScissorTest(scissorWasOn);
}

/* -------------------------------------------------------------------------
 * The frame
 * ---------------------------------------------------------------------- */

/**
 * Every draw call on the site, in order.
 *
 *   A   the field, into its offscreen target
 *       clear the canvas to transparent
 *   B1  the root scene: the field quad, laid over the bone at low opacity
 *       and kept off the ink
 *   C1  the particle body, through the perspective camera
 *   B2  the glass quads, so glass sits over the body
 *   C2  the spray, between the ink bands
 *
 * Outside this function the renderer is left as three expects to find it:
 * no render target, autoClear on.
 */
function drawFrame(
  { gl, scene, camera, size }: RootState,
  delta: number,
  field: THREE.WebGLRenderTarget
): boolean {
  if (size.width <= 0 || size.height <= 0) return false;

  const aspect = size.width / size.height;
  if (gradientCamera.aspect !== aspect) {
    gradientCamera.aspect = aspect;
    gradientCamera.updateProjectionMatrix();
  }
  if (heroCamera.aspect !== aspect) {
    heroCamera.aspect = aspect;
    heroCamera.updateProjectionMatrix();
  }

  gl.setRenderTarget(field);
  gl.render(gradientScene, gradientCamera);
  gl.setRenderTarget(null);

  const bands = placeInk(gl, size.height, delta);

  gl.clear();
  gl.autoClear = false;
  gl.render(scene, camera);
  if (hasVisibleChild(bodyScene)) gl.render(bodyScene, heroCamera);
  if (hasVisibleChild(glassScene)) gl.render(glassScene, camera);
  drawSpray(gl, size.width, size.height, bands);
  gl.autoClear = true;
  return true;
}

/**
 * Every WebGL effect on the site, in a single canvas and a single context.
 *
 * A layer gets a scene of its own where it needs a different camera, or a
 * different place in the order:
 *
 *   1. gradient field → offscreen target, own perspective camera
 *   2. root scene     → screen, orthographic: the field quad
 *   3. particle body  → screen, the hero camera
 *   4. glass panels   → screen, orthographic again. They map to pixels under
 *      the same camera as the field quad and used to share its scene; they
 *      have their own now only because the body is drawn between the two
 *   5. spray          → screen, the hero camera
 *
 * The canvas is transparent wherever nothing is drawn. The bone ground and the
 * ink bands are both DOM, underneath it.
 *
 * Glass samples the offscreen field rather than the framebuffer, which is what
 * lets it refract a live animated background with no feedback loop: the thing
 * liquid-glass-js's html2canvas snapshot could never do.
 */
function Composite({
  tier,
  glass,
  software,
  route,
}: {
  tier: DeviceTier;
  glass: boolean;
  software: boolean;
  /** The page the Stage is under. Read outside the canvas, where the page's
      router is, and handed in as a plain value. */
  route: string;
}) {
  const { size, viewport } = useThree();

  // Half-res is plenty: the field is low-frequency colour and the glass blurs
  // it further. This is the single biggest saving on low tier.
  const scale = tier === 'high' ? 0.7 : 0.45;
  const target = useMemo(
    () =>
      new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      }),
    []
  );

  useEffect(() => {
    target.setSize(
      Math.max(1, Math.floor(size.width * scale)),
      Math.max(1, Math.floor(size.height * scale))
    );
  }, [size.width, size.height, scale, target]);

  useEffect(() => () => target.dispose(), [target]);

  /* Composite the field over the bone ground rather than replacing it. Straight
     out of the box the gradient reads as a saturated poster and drags body
     copy under AA. The radial mask holds the centre of the viewport calm —
     exactly where the copy sits — and lets colour pool at the edges. */
  const quadMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uField: { value: target.texture },
          /* Low on purpose. The field is atmosphere, not a picture: pushed any
             higher it stops reading as shadow falling across the ground and
             starts reading as a blurred photograph behind the type. */
          uOpacity: { value: 0.16 },
          uCentreRelief: { value: 0.66 },
          ...fieldUniforms,
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision mediump float;
          uniform sampler2D uField;
          uniform float uOpacity;
          uniform float uCentreRelief;
          /* Device pixels run into the thousands, past what a phone keeps in
             a mediump float, so everything that locates a band is highp. */
          uniform highp vec2 uDark[${MAX_GROUNDS}];
          uniform highp float uStep[${MAX_GROUNDS * GROUND_COLUMNS}];
          uniform highp vec2 uBuffer;
          uniform highp float uClear;
          uniform highp float uFeather;
          uniform float uMoving;
          varying vec2 vUv;

          void main() {
            vec4 field = texture2D(uField, vUv);

            float d = length((vUv - 0.5) * vec2(1.35, 1.0));
            float mask = smoothstep(0.06, 0.74, d);
            mask = mix(1.0 - uCentreRelief, 1.0, mask);

            /* How far this pixel is from the nearest ink, in device pixels,
               measured in its own column of the band: a shutter raises a
               band's edge one column at a time. */
            highp float y = uBuffer.y - gl_FragCoord.y;
            int column = int(clamp(
              floor(gl_FragCoord.x * ${GROUND_COLUMNS}.0 / uBuffer.x),
              0.0,
              ${GROUND_COLUMNS - 1}.0
            ));
            highp float clear = 1.0e6;
            for (int i = 0; i < ${MAX_GROUNDS}; i++) {
              highp float top = uDark[i].x + uStep[i * ${GROUND_COLUMNS} + column];
              clear = min(clear, max(top - y, y - uDark[i].y));
            }

            /* At rest: nothing on the ink, nor on the pixel beside it. The
               plate's edge is the browser's to round, and a row of tinted ink
               shows where a row of bare bone does not. While the browser is
               scrolling: nothing within reach of where the ink may have got
               to, and a soft edge beyond. */
            float still = smoothstep(1.0, 2.0, clear);
            float moving = smoothstep(uClear + 1.0, uClear + 1.0 + uFeather, clear);
            float bone = mix(still, moving, uMoving);

            /* Respect the field's own alpha. The gradient mesh does not fill
               the frame and the target clears to transparent black, so without
               this the uncovered corners composite as a grey smudge instead of
               bare ground. */
            gl_FragColor = vec4(field.rgb, field.a * uOpacity * mask * bone);
          }
        `,
      }),
    [target]
  );

  useEffect(() => () => quadMaterial.dispose(), [quadMaterial]);

  /* Set on the first throw. The error boundary round the Stage cannot see
     inside a frame loop: an exception here is thrown from R3F's own animation
     frame, on every frame, with the canvas frozen on its last picture while
     the page scrolls over it. So the loop catches its own, says so once, and
     never draws again; the status takes the canvas down. */
  const broken = useRef(false);

  /* Priority 1 disables R3F's automatic render, so this single callback owns
     every pass. */
  useFrame((state, delta) => {
    if (broken.current) return;
    try {
      if (drawFrame(state, delta, target)) reportStageFrame();
    } catch (error) {
      broken.current = true;
      state.gl.autoClear = true;
      failStage('the frame loop threw', error);
    }
  }, 1);

  return (
    <>
      {createPortal(
        <ShaderGradient
          control="props"
          type="waterPlane"
          animate="on"
          /* '3d' lights the field with a plain ambientLight. The 'env' path
             fetches HDR maps from the author's personal GitHub Pages host,
             which is not something to ship on a client site. */
          lightType="3d"
          brightness={1.15}
          grain="off"
          /* Every colour here sits DARKER than --ground on purpose. Lighter
             values wash the bone out toward white and the palette loses the
             material quality that made a mid-tone ground worth choosing;
             darker ones read as shadow falling across paper. */
          color1="#b5b0a5"
          color2="#a8927a"
          color3="#d0cac0"
          uSpeed={0.13}
          uStrength={1.5}
          uDensity={1.1}
          uFrequency={4.2}
          uAmplitude={0}
          positionX={0}
          positionY={0}
          positionZ={0}
          rotationX={50}
          rotationY={0}
          rotationZ={-60}
          cDistance={3.4}
          cPolarAngle={90}
          cAzimuthAngle={180}
          cameraZoom={1}
          reflection={0.1}
        />,
        gradientScene,
        { camera: gradientCamera }
      )}

      {/* Under an orthographic camera the frustum is sized in pixels, so a
          literal 2x2 plane would be two pixels wide. */}
      <mesh material={quadMaterial} scale={[viewport.width, viewport.height, 1]}>
        <planeGeometry args={[1, 1]} />
      </mesh>

      {/* The particle body. It puts its points into `bodyScene` itself and
          steps them at priority 0, ahead of the draw above. */}
      <ParticleField tier={tier} software={software} scene={bodyScene} camera={heroCamera} />

      {glass && createPortal(<GlassLayer background={target.texture} />, glassScene)}

      {/* Mounted on every route, and a new one for each. Only the homepage
          has the section the spray fires on, so anywhere else it is one
          hidden mesh and no pass. It is keyed by the route because a burst
          lasts about half a minute and must not outlive the page that fired
          it: when the spray shared the cluster's mounting, leaving the
          homepage took it down under the page cut, and a burst that was left
          in the air went on crossing whichever page came next. The key puts
          that back. The new route gets a spray of its own, hidden and armed,
          while the shutters still cover the screen. */}
      {tier === 'high' &&
        createPortal(
          <>
            <SprayRig />
            {/* Same scene, same lights, same shadow map as the cluster.
                The original spray, as the client asked for it back (Sept
                2026): its look and timing are untouched. It fires after the
                process reel, at the client's request (Oct 2026): anchored to
                the section that follows the reel, and fired as soon as that
                section's top is a fifth of the way up the screen, which is the
                moment the reel's last frame starts to scroll away. Waiting
                for the reel to clear the screen entirely read as late. */}
            {/* The cluster has since gone. Its lights are SprayRig now, and
                there is no shadow map: none of its shadows ever reached a
                ball (see SprayRig). The spray itself is as it was. */}
            <ParticleSpray key={route} anchor="#approach" triggerAt={-0.8} />
          </>,
          heroScene,
          { camera: heroCamera }
        )}
    </>
  );
}

export default function Stage({
  tier,
  software = false,
}: {
  tier: DeviceTier;
  /** WebGL is running on the CPU: see `tierSettings`. */
  software?: boolean;
}) {
  useShaderChunkPatch();
  const settings = tierSettings(tier, software);
  // For the spray, which belongs to the page it was fired on (see Composite).
  const route = usePathname();

  /* Pause when the tab is hidden. The stage is fixed and full-viewport, so it
     is always "in view" — tab visibility is the signal that actually means
     nobody is looking. */
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  /* Tell the DOM glass panels which treatment to use. Flipped off on unmount
     so panels never sit transparent waiting on a canvas that isn't there. */
  useEffect(() => {
    setGlassEnabled(settings.glassWebGL);
    return () => setGlassEnabled(false);
  }, [settings.glassWebGL]);

  return (
    <div
      aria-hidden="true"
      /* Read by the capture tool. `hero` and `particles` are kept up to date
         by ParticleField: whether the body is in place on a slot, and how
         many grains it is. */
      data-stage-frameloop={visible ? 'always' : 'never'}
      data-stage-tier={tier}
      data-stage-glass={settings.glassWebGL ? 'on' : 'off'}
      data-stage-hero="off"
      data-stage-particles="0"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <Canvas
        dpr={settings.pixelDensity}
        frameloop={visible ? 'always' : 'never'}
        /* Nothing on the canvas casts a shadow. The sphere cluster did, into
           a variance map; the spray never has: when it fired, the cluster's
           key light was some 65 world units up the page and its shadow
           frustum never reached a ball. Unshadowed is the look the client
           approved. */
        shadows={false}
        /* linear + flat: nothing is converted or tone-mapped on its way to
           the screen. The field and the glass write display values and never
           notice. The spray is a built-in material drawn straight to the
           canvas, and these two flags are why its balls come out the
           near-black brown the client approved. Change either and the spray
           is re-graded. */
        linear
        flat
        orthographic
        camera={{ position: [0, 0, 1], zoom: 1 }}
        gl={{
          alpha: true,
          antialias: tier === 'high',
          powerPreference: tier === 'high' ? 'high-performance' : 'default',
        }}
        style={{ pointerEvents: 'none' }}
      >
        <Composite tier={tier} glass={settings.glassWebGL} software={software} route={route} />
      </Canvas>
    </div>
  );
}
