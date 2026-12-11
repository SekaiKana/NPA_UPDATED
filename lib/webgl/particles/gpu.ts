import * as THREE from 'three';

/**
 * Small GPGPU helpers: a fullscreen pass, float render targets, ping-pong
 * pairs, and data textures holding one vec4 per particle.
 *
 * Everything here draws through `renderer.render` rather than raw GL calls, so
 * three's state cache never falls out of step with the context it is tracking.
 * Nothing here touches `autoClear`: every pass writes every texel of its
 * target, so it comes out the same whether or not the target was cleared first.
 */

/**
 * The best colour-renderable float type this context has, or null.
 *
 * Full floats first. Half floats carry eleven bits of significand, which is
 * coarse enough near 1.0 that the last few thousandths of a particle's approach
 * to its target round away to nothing.
 */
export function renderableFloatType(renderer: THREE.WebGLRenderer): THREE.TextureDataType | null {
  const ext = renderer.extensions;
  if (ext.has('EXT_color_buffer_float')) return THREE.FloatType;
  if (ext.has('EXT_color_buffer_half_float')) return THREE.HalfFloatType;
  return null;
}

/* One triangle that overshoots the viewport, shared by every pass. A triangle
   rather than a quad because a quad has a diagonal, and a diagonal is a seam
   where two rasterisations of the same shader meet. */
const TRI = new THREE.BufferGeometry().setAttribute(
  'position',
  new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
);

const PASS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** One fullscreen fragment pass. `render(renderer, target)` draws it. */
export class Pass {
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly material: THREE.ShaderMaterial;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;

  constructor(
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform> = {},
    options: THREE.ShaderMaterialParameters = {}
  ) {
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      vertexShader: PASS_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      ...options,
    });
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    const mesh = new THREE.Mesh(TRI, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /**
   * Draws into `target`, or onto the canvas if it is null, and leaves that
   * target bound. Callers that run inside someone else's frame put back
   * whatever was bound before them (see `Fluid.step`, `ParticleBody.update`).
   */
  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null = null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  /**
   * Has the pass's program built ahead of its first draw, off the main thread
   * where the browser can (`KHR_parallel_shader_compile`). The promise settles
   * once it can be drawn without a stall.
   *
   * three keys a program to what it is drawn into: the canvas has an output
   * colour space and a tone mapping, a float target has neither. So say where
   * this pass will draw. A program built for the wrong one is never used, and
   * the right one is then built in the middle of the first frame that needs
   * it. Leaves the render target as it found it.
   */
  compile(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null = null): Promise<unknown> {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(target);
    // The choice of program is made in here, before this line returns; only the waiting is asynchronous.
    const ready = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(previous, face, mip);
    return ready;
  }

  /** The triangle is shared and stays; only the material is this pass's own. */
  dispose(): void {
    this.material.dispose();
  }
}

export interface TargetOptions {
  type?: THREE.TextureDataType;
  filter?: THREE.MagnificationTextureFilter;
  format?: THREE.PixelFormat;
}

/** A bare colour target: no depth, no stencil, no mipmaps, clamped at the edges. */
export function makeTarget(
  width: number,
  height: number,
  { type, filter = THREE.NearestFilter, format = THREE.RGBAFormat }: TargetOptions = {}
): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(width, height, {
    type,
    format,
    minFilter: filter,
    magFilter: filter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

/**
 * Two targets that swap roles each step: a shader cannot read the texture it
 * is writing, so every step reads one and writes the other.
 */
export class PingPong {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;

  constructor(width: number, height: number, options?: TargetOptions) {
    this.read = makeTarget(width, height, options);
    this.write = makeTarget(width, height, options);
  }

  swap(): void {
    const t = this.read;
    this.read = this.write;
    this.write = t;
  }

  /** The side holding the latest result. */
  get texture(): THREE.Texture {
    return this.read.texture;
  }

  dispose(): void {
    this.read.dispose();
    this.write.dispose();
  }
}

/** A float data texture holding one vec4 per particle. */
export function dataTexture(
  array: Float32Array,
  size: number,
  type: THREE.TextureDataType = THREE.FloatType
): THREE.DataTexture {
  let data: Float32Array | Uint16Array = array;
  if (type === THREE.HalfFloatType) {
    const half = new Uint16Array(array.length);
    for (let i = 0; i < array.length; i += 1) half[i] = THREE.DataUtils.toHalfFloat(array[i]);
    data = half;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, type);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
