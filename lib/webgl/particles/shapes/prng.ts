/**
 * Deterministic randomness for the shape samplers.
 *
 * A shape is a drawing, and a drawing should be the same drawing on every
 * visit: the same grains in the same places, so nothing about the arrangement
 * depends on when the page happened to load. `Math.random` is also off limits
 * to anything the React Compiler's lint can see being called during render.
 */

export type Rand = () => number;

/** Mulberry32: small, fast, and well enough distributed for placing points. */
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A standard normal deviate (Box-Muller; one value per call is plenty here). */
export function gaussian(rand: Rand): number {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
