/**
 * GLSL chunks shared by the simulation shaders.
 */

/**
 * Cheap analytic curl of a sine-sum potential (Bridson-style). The curl of any
 * field has no divergence, so particles carried by it swirl without bunching
 * up or thinning out. No texture lookups.
 */
export const CURL = /* glsl */ `
  vec3 npaPotential(vec3 p) {
    return vec3(
      sin(p.y * 1.31 + 1.7) + sin(p.z * 1.73 + 0.3) * 0.7 + sin(p.x * 2.17 + p.z * 0.9) * 0.35,
      sin(p.z * 1.19 + 2.9) + sin(p.x * 1.61 + 4.1) * 0.7 + sin(p.y * 2.31 + p.x * 0.8) * 0.35,
      sin(p.x * 1.47 + 5.3) + sin(p.y * 1.83 + 0.9) * 0.7 + sin(p.z * 2.03 + p.y * 1.1) * 0.35
    );
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.09;
    vec3 dx = vec3(e, 0.0, 0.0);
    vec3 dy = vec3(0.0, e, 0.0);
    vec3 dz = vec3(0.0, 0.0, e);
    vec3 px0 = npaPotential(p - dx), px1 = npaPotential(p + dx);
    vec3 py0 = npaPotential(p - dy), py1 = npaPotential(p + dy);
    vec3 pz0 = npaPotential(p - dz), pz1 = npaPotential(p + dz);
    float x = (py1.z - py0.z) - (pz1.y - pz0.y);
    float y = (pz1.x - pz0.x) - (px1.z - px0.z);
    float z = (px1.y - px0.y) - (py1.x - py0.x);
    return vec3(x, y, z) / (2.0 * e);
  }
`;

/** Scalar and two-channel hashes, for anything that wants static grain without a texture. */
export const HASH = /* glsl */ `
  float hash11(float n) { return fract(sin(n) * 43758.5453123); }
  vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453123);
  }
`;
