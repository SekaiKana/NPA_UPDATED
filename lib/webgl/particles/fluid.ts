import * as THREE from 'three';
import { Pass, PingPong, makeTarget, type TargetOptions } from './gpu';

/**
 * A compact 2D stable-fluids solver in screen space.
 *
 * The cursor paints velocity into it; the particle simulation reads it back and
 * is carried along, which is what makes the body stir like smoke rather than
 * flinch like a magnet. Velocity is in viewport-heights per second, so the same
 * gesture means the same thing at any resolution.
 *
 *   advect -> vorticity confinement -> divergence -> pressure (Jacobi) -> project
 *
 * `texture` holds xy = velocity. `dyeTexture` holds r = "the cursor has been
 * here", which decays more slowly and is what limits the push to the cursor's
 * wake.
 *
 * The solver runs in the middle of someone else's frame, so every method that
 * renders puts back the render target it found.
 *
 * The field only decays inside `step()`. A caller that stops stepping while the
 * body is hidden must either keep calling `step()` (it costs nothing once the
 * field has died away) or call `clear()` as the body hides. Otherwise the wake
 * that was alive at that moment is kept, and plays out when the body returns.
 */

const NEIGHBOURS = /* glsl */ `
  uniform vec2 uTexel;
  varying vec2 vUv;
  #define L (vUv - vec2(uTexel.x, 0.0))
  #define R (vUv + vec2(uTexel.x, 0.0))
  #define B (vUv - vec2(0.0, uTexel.y))
  #define T (vUv + vec2(0.0, uTexel.y))
`;

const SPLAT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uBase;
  uniform vec2 uA;        // segment start, uv
  uniform vec2 uB;        // segment end, uv
  uniform float uAspect;
  uniform float uRadius;  // in viewport heights
  uniform vec3 uValue;
  void main() {
    vec2 scale = vec2(uAspect, 1.0);
    vec2 pa = (vUv - uA) * scale;
    vec2 ba = (uB - uA) * scale;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
    float d = length(pa - ba * h);
    float w = exp(-(d * d) / (uRadius * uRadius));
    gl_FragColor = vec4(texture2D(uBase, vUv).xyz + uValue * w, 1.0);
  }
`;

const ADVECT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform float uDt;
  uniform float uAspect;
  uniform float uDecay;
  void main() {
    vec2 v = texture2D(uVelocity, vUv).xy;
    vec2 coord = vUv - uDt * v * vec2(1.0 / uAspect, 1.0);
    gl_FragColor = vec4(uDecay * texture2D(uSource, coord).xyz, 1.0);
  }
`;

const CURL = /* glsl */ `
  ${NEIGHBOURS}
  uniform sampler2D uVelocity;
  void main() {
    float l = texture2D(uVelocity, L).y;
    float r = texture2D(uVelocity, R).y;
    float t = texture2D(uVelocity, T).x;
    float b = texture2D(uVelocity, B).x;
    gl_FragColor = vec4(0.5 * (r - l - t + b), 0.0, 0.0, 1.0);
  }
`;

const VORTICITY = /* glsl */ `
  ${NEIGHBOURS}
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float uStrength;
  uniform float uDt;
  void main() {
    float l = texture2D(uCurl, L).x;
    float r = texture2D(uCurl, R).x;
    float t = texture2D(uCurl, T).x;
    float b = texture2D(uCurl, B).x;
    float c = texture2D(uCurl, vUv).x;
    vec2 force = 0.5 * vec2(abs(t) - abs(b), abs(r) - abs(l));
    force /= length(force) + 1e-4;
    force *= uStrength * c;
    force.y *= -1.0;
    vec2 v = texture2D(uVelocity, vUv).xy + force * uDt;
    gl_FragColor = vec4(clamp(v, -8.0, 8.0), 0.0, 1.0);
  }
`;

const DIVERGENCE = /* glsl */ `
  ${NEIGHBOURS}
  uniform sampler2D uVelocity;
  void main() {
    float l = texture2D(uVelocity, L).x;
    float r = texture2D(uVelocity, R).x;
    float t = texture2D(uVelocity, T).y;
    float b = texture2D(uVelocity, B).y;
    gl_FragColor = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
  }
`;

const PRESSURE = /* glsl */ `
  ${NEIGHBOURS}
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  void main() {
    float l = texture2D(uPressure, L).x;
    float r = texture2D(uPressure, R).x;
    float t = texture2D(uPressure, T).x;
    float b = texture2D(uPressure, B).x;
    float d = texture2D(uDivergence, vUv).x;
    gl_FragColor = vec4((l + r + b + t - d) * 0.25, 0.0, 0.0, 1.0);
  }
`;

const PROJECT = /* glsl */ `
  ${NEIGHBOURS}
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  void main() {
    float l = texture2D(uPressure, L).x;
    float r = texture2D(uPressure, R).x;
    float t = texture2D(uPressure, T).x;
    float b = texture2D(uPressure, B).x;
    vec2 v = texture2D(uVelocity, vUv).xy - 0.5 * vec2(r - l, t - b);
    gl_FragColor = vec4(v, 0.0, 1.0);
  }
`;

const SCALE = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uSource;
  uniform float uScale;
  void main() { gl_FragColor = vec4(texture2D(uSource, vUv).xyz * uScale, 1.0); }
`;

/* Reads nothing, so it also clears a field that has been poisoned: scaling a
   NaN by zero leaves a NaN. */
const ZERO = /* glsl */ `
  void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }
`;

type Sampler = THREE.IUniform<THREE.Texture | null>;
const sampler = (): Sampler => ({ value: null });

/* A pass together with its uniforms under their real types. `Pass.uniforms` is
   an open record whose values are untyped, so everything below writes through
   the typed handle and nothing is ever read back as `any`. */
function stage<U extends Record<string, THREE.IUniform>>(fragmentShader: string, uniforms: U) {
  return { pass: new Pass(fragmentShader, uniforms), uniforms };
}

function createPasses(texel: THREE.Vector2, vorticity: number) {
  // One object, so a resize reaches every pass that looks at its neighbours.
  const uTexel = { value: texel };
  return {
    splat: stage(SPLAT, {
      uBase: sampler(),
      uA: { value: new THREE.Vector2() },
      uB: { value: new THREE.Vector2() },
      uAspect: { value: 1 },
      uRadius: { value: 0.05 },
      uValue: { value: new THREE.Vector3() },
    }),
    advect: stage(ADVECT, {
      uVelocity: sampler(),
      uSource: sampler(),
      uDt: { value: 0.016 },
      uAspect: { value: 1 },
      uDecay: { value: 1 },
    }),
    curl: stage(CURL, { uTexel, uVelocity: sampler() }),
    vorticity: stage(VORTICITY, {
      uTexel,
      uVelocity: sampler(),
      uCurl: sampler(),
      uStrength: { value: vorticity },
      uDt: { value: 0.016 },
    }),
    divergence: stage(DIVERGENCE, { uTexel, uVelocity: sampler() }),
    pressure: stage(PRESSURE, { uTexel, uPressure: sampler(), uDivergence: sampler() }),
    project: stage(PROJECT, { uTexel, uPressure: sampler(), uVelocity: sampler() }),
    scale: stage(SCALE, { uSource: sampler(), uScale: { value: 0.8 } }),
    zero: stage(ZERO, {}),
  };
}

interface Grid {
  width: number;
  height: number;
  velocity: PingPong;
  dye: PingPong;
  pressure: PingPong;
  divergence: THREE.WebGLRenderTarget;
  curl: THREE.WebGLRenderTarget;
}

function makeGrid(width: number, height: number): Grid {
  /* Half floats, filtered. The advection step samples between cells, and
     linear filtering of half floats is core WebGL2, where filtering full
     floats needs an extension of its own. Velocities are clamped to 8
     viewport-heights a second, far inside what a half float holds. */
  const options: TargetOptions = { type: THREE.HalfFloatType, filter: THREE.LinearFilter };
  return {
    width,
    height,
    velocity: new PingPong(width, height, options),
    dye: new PingPong(width, height, options),
    pressure: new PingPong(width, height, options),
    divergence: makeTarget(width, height, options),
    curl: makeTarget(width, height, options),
  };
}

function disposeGrid(grid: Grid): void {
  grid.velocity.dispose();
  grid.dye.dispose();
  grid.pressure.dispose();
  grid.divergence.dispose();
  grid.curl.dispose();
}

export interface FluidOptions {
  /** Grid cells along the viewport's height. */
  resolution?: number;
  /** Jacobi pressure iterations per step. */
  iterations?: number;
  /** Strength of the vorticity confinement: how readily a stroke curls up. */
  vorticity?: number;
  /** How fast the flow dies away, per second (the field keeps exp(-decay) of itself each second). */
  velocityDecay?: number;
  /** The same for the dye, which should outlast the flow a little. */
  dyeDecay?: number;
}

export class Fluid {
  /** Grid cells along the viewport's height. Takes effect at the next `resize`. */
  resolution: number;
  iterations: number;
  vorticity: number;
  velocityDecay: number;
  dyeDecay: number;
  /** Seconds since the last splat. */
  idle = 10;
  /** Nothing has been painted since the grid was made or last cleared: every field is exactly zero. */
  private blank = true;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly texel = new THREE.Vector2(1, 1);
  private readonly passes: ReturnType<typeof createPasses>;
  private aspect = 1;
  private grid: Grid;

  constructor(
    renderer: THREE.WebGLRenderer,
    { resolution = 128, iterations = 14, vorticity = 10, velocityDecay = 2.2, dyeDecay = 1.5 }: FluidOptions = {}
  ) {
    this.renderer = renderer;
    this.resolution = resolution;
    this.iterations = iterations;
    this.vorticity = vorticity;
    this.velocityDecay = velocityDecay;
    this.dyeDecay = dyeDecay;
    this.passes = createPasses(this.texel, vorticity);

    /* A square grid until the first `resize` says what shape the viewport is.
       It costs nothing if that comes first: a render target is only allocated
       on the GPU the first time something is drawn into it. */
    this.grid = makeGrid(Math.max(8, Math.round(resolution)), resolution);
    this.texel.set(1 / this.grid.width, 1 / this.grid.height);
  }

  /** Call with the viewport size in CSS pixels. Rebuilds the grid if its shape changed. */
  resize(width: number, height: number): void {
    const aspect = Math.max(0.2, width / Math.max(1, height));
    const h = this.resolution;
    const w = Math.max(8, Math.round(h * aspect));
    if (this.grid.width === w && this.grid.height === h) return;
    disposeGrid(this.grid);
    this.aspect = aspect;
    this.texel.set(1 / w, 1 / h);
    this.grid = makeGrid(w, h);
    // New targets start out as zeros.
    this.blank = true;
    this.idle = 10;
  }

  /** xy = velocity, in viewport-heights per second. */
  get texture(): THREE.Texture {
    return this.grid.velocity.texture;
  }

  /** r = "the cursor has been here". */
  get dyeTexture(): THREE.Texture {
    return this.grid.dye.texture;
  }

  /**
   * Paint a stroke. Points are in uv (0..1, origin bottom-left); the force is
   * in viewport heights (already scaled by whatever gain the caller wants);
   * `radius` is in viewport heights.
   */
  splat(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    forceX: number,
    forceY: number,
    radius = 0.06,
    dye = 1
  ): void {
    /* The field feeds itself: a NaN painted in once is advected into every
       cell and never decays. So a stroke that is not made of numbers is
       dropped, and the radius the shader divides by is kept off zero. */
    if (!Number.isFinite(ax + ay + bx + by + forceX + forceY + radius + dye)) return;

    const r = this.renderer;
    const previous = r.getRenderTarget();
    const face = r.getActiveCubeFace();
    const mip = r.getActiveMipmapLevel();

    const { velocity, dye: dyeField } = this.grid;
    const { pass, uniforms: u } = this.passes.splat;
    u.uA.value.set(ax, ay);
    u.uB.value.set(bx, by);
    u.uAspect.value = this.aspect;
    u.uRadius.value = Math.max(radius, 1e-4);

    u.uBase.value = velocity.texture;
    u.uValue.value.set(forceX, forceY, 0);
    pass.render(r, velocity.write);
    velocity.swap();

    u.uBase.value = dyeField.texture;
    u.uValue.value.set(dye, 0, 0);
    pass.render(r, dyeField.write);
    dyeField.swap();

    this.idle = 0;
    this.blank = false;
    r.setRenderTarget(previous, face, mip);
  }

  /**
   * Advance the field. Safe to call on every frame whether or not anything is
   * looking: once nothing has been painted for six seconds, or after `clear()`,
   * it returns at once.
   */
  step(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.idle += dt;
    // Nothing has touched it for a while and both fields have decayed to nothing.
    if (this.blank || this.idle > 6) return;

    const r = this.renderer;
    const previous = r.getRenderTarget();
    const face = r.getActiveCubeFace();
    const mip = r.getActiveMipmapLevel();

    const { velocity, dye, pressure, divergence, curl } = this.grid;
    const passes = this.passes;

    passes.curl.uniforms.uVelocity.value = velocity.texture;
    passes.curl.pass.render(r, curl);

    const v = passes.vorticity.uniforms;
    v.uVelocity.value = velocity.texture;
    v.uCurl.value = curl.texture;
    v.uStrength.value = this.vorticity;
    v.uDt.value = dt;
    passes.vorticity.pass.render(r, velocity.write);
    velocity.swap();

    passes.divergence.uniforms.uVelocity.value = velocity.texture;
    passes.divergence.pass.render(r, divergence);

    // Warm start from a damped copy of last frame's pressure.
    passes.scale.uniforms.uSource.value = pressure.texture;
    passes.scale.pass.render(r, pressure.write);
    pressure.swap();

    const p = passes.pressure.uniforms;
    p.uDivergence.value = divergence.texture;
    for (let i = 0; i < this.iterations; i += 1) {
      p.uPressure.value = pressure.texture;
      passes.pressure.pass.render(r, pressure.write);
      pressure.swap();
    }

    const g = passes.project.uniforms;
    g.uPressure.value = pressure.texture;
    g.uVelocity.value = velocity.texture;
    passes.project.pass.render(r, velocity.write);
    velocity.swap();

    const a = passes.advect.uniforms;
    a.uDt.value = dt;
    a.uAspect.value = this.aspect;
    a.uVelocity.value = velocity.texture;
    a.uSource.value = velocity.texture;
    a.uDecay.value = Math.exp(-this.velocityDecay * dt);
    passes.advect.pass.render(r, velocity.write);
    velocity.swap();

    a.uVelocity.value = velocity.texture;
    a.uSource.value = dye.texture;
    a.uDecay.value = Math.exp(-this.dyeDecay * dt);
    passes.advect.pass.render(r, dye.write);
    dye.swap();

    r.setRenderTarget(previous, face, mip);
  }

  /**
   * Stop the field dead: no flow, no dye, no pressure. For the moment the body
   * hides, so that the wake it was carrying is not still there, frozen, when it
   * comes back. Costs nothing when the field is already empty.
   */
  clear(): void {
    this.idle = 10;
    if (this.blank) return;

    const r = this.renderer;
    const previous = r.getRenderTarget();
    const face = r.getActiveCubeFace();
    const mip = r.getActiveMipmapLevel();

    const { velocity, dye, pressure } = this.grid;
    const { pass } = this.passes.zero;
    for (const field of [velocity, dye, pressure]) {
      pass.render(r, field.read);
      pass.render(r, field.write);
    }

    this.blank = true;
    r.setRenderTarget(previous, face, mip);
  }

  /**
   * Has every program of the solver built ahead of its first use. All of them
   * draw into the grid, so they are built for a float target (see
   * `Pass.compile`). Settles when a first stroke will not stall the frame.
   */
  compile(renderer: THREE.WebGLRenderer): Promise<void> {
    const target = this.grid.curl;
    return Promise.all(Object.values(this.passes).map(({ pass }) => pass.compile(renderer, target))).then(
      () => undefined
    );
  }

  dispose(): void {
    disposeGrid(this.grid);
    for (const { pass } of Object.values(this.passes)) pass.dispose();
  }
}
