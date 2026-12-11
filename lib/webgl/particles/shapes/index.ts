import { blueprint } from './blueprint';
import { cube } from './cube';
import { cycles } from './cycles';
import { dust } from './dust';
import { files } from './files';
import { halo } from './halo';
import { icosa } from './icosa';
import { ledger } from './ledger';
import { armillary, hollow, mark } from './mark';
import { network } from './network';
import { planes } from './planes';
import { plate, plateWhole } from './plate';
import { point } from './point';
import { streams } from './streams';
import { surface } from './surface';
import { target } from './target';
import { workflow } from './workflow';
import type { ShapeArray, ShapeDef, ShapeKey, ShapeSample } from './types';

export { GROUPS, POINT_GROUP, SHAPE_KEYS, pointCount } from './types';
export type { ShapeArray, ShapeDef, ShapeKey, ShapeSample } from './types';

/** Every drawing the body can hold. */
export const SHAPES: Record<ShapeKey, ShapeDef> = {
  armillary,
  mark,
  hollow,
  halo,
  point,
  planes,
  network,
  ledger,
  streams,
  surface,
  cube,
  plate,
  plateWhole,
  target,
  icosa,
  workflow,
  blueprint,
  cycles,
  files,
  dust,
};

const cache = new Map<string, ShapeSample>();
const id = (key: ShapeKey, count: number) => `${key}:${count}`;

/**
 * A shape sampled for a given population.
 *
 * Sampled once and kept: placing a quarter of a million grains takes tens of
 * milliseconds, which is a dropped frame if it happens while something is
 * moving. The Stage samples the first drawing under the cover and has a worker
 * do the rest, handing the results in through `putShape`.
 */
export function getShape(key: ShapeKey, count: number): ShapeSample {
  let sample = cache.get(id(key, count));
  if (!sample) {
    sample = SHAPES[key].sample(count);
    if (sample.array.length !== count * 4) {
      throw new Error(`Shape "${key}" wrote ${sample.array.length / 4} particles for a population of ${count}`);
    }
    cache.set(id(key, count), sample);
  }
  return sample;
}

/** The particles alone. */
export function getShapeArray(key: ShapeKey, count: number): ShapeArray {
  return getShape(key, count).array;
}

export function hasShape(key: ShapeKey, count: number): boolean {
  return cache.has(id(key, count));
}

/** Hand in a shape that was sampled elsewhere (a worker). */
export function putShape(key: ShapeKey, count: number, sample: ShapeSample): void {
  cache.set(id(key, count), sample);
}

/** Forget every sampled shape except the named ones (all of them, if none are named). */
export function dropShapes(keep: readonly ShapeKey[] = []): void {
  for (const entry of [...cache.keys()]) {
    const key = entry.slice(0, entry.indexOf(':')) as ShapeKey;
    if (!keep.includes(key)) cache.delete(entry);
  }
}

/** Drop every sampled shape, e.g. when the population changes size. */
export function clearShapeCache(): void {
  cache.clear();
}
