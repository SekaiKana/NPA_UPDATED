/**
 * Whether the WebGL Stage is on its way, drawing, absent or broken.
 *
 *   'pending'  not known yet, or the Stage is coming: its chunk is loading, or
 *              it has mounted and has not put a whole frame on the canvas
 *   'ready'    a whole frame is on the canvas, and everything that asked it to
 *              wait (`holdStageReady`) has finished
 *   'none'     this visitor gets no Stage: no WebGL2, or reduced motion
 *   'failed'   the Stage broke: its chunk did not load, it threw while
 *              rendering, or its frame loop threw. It is taken down and the
 *              page carries on with its CSS grounds. There is no way back from
 *              here short of a reload
 *
 * StageMount writes it, the Stage reports its first frame and its failures,
 * and anything that would rather not start before the canvas has something to
 * show (the intro) reads it.
 *
 * A plain module store rather than context, for the same reason as the
 * curtain: it is read from effects on both sides of the canvas, and nothing
 * about it should cost a render unless a component asks for one. Nothing here
 * touches the browser until a function is called, so the module is safe to
 * import on the server.
 */

export type StageStatus = 'pending' | 'ready' | 'none' | 'failed';

type Listener = (status: StageStatus) => void;

let status: StageStatus = 'pending';
const listeners = new Set<Listener>();

/** A whole frame has been drawn since the Stage last started. */
let composed = false;
/** Warm-ups still running, and which mounting of the Stage they belong to. */
let holds = 0;
let life = 0;
let warned = false;

export function getStageStatus(): StageStatus {
  return status;
}

export function setStageStatus(next: StageStatus): void {
  if (status === 'failed' || status === next) return;
  // Anything but 'ready' means the Stage has gone or is starting again, and
  // the frame it was ready on no longer counts.
  if (next !== 'ready') composed = false;
  // A Stage that has gone takes whatever it was waiting on with it: a warm-up
  // cut short may never settle, and must not hold up the Stage that follows.
  if (next === 'none') {
    life += 1;
    holds = 0;
  }
  status = next;
  for (const listener of Array.from(listeners)) listener(next);
}

/** The listener is called with the new status on every change. */
export function subscribeStageStatus(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function settle(): void {
  if (status === 'pending' && composed && holds === 0) setStageStatus('ready');
}

/**
 * The Stage calls this at the end of every frame it has drawn in full. Only
 * the first one after a start does anything.
 */
export function reportStageFrame(): void {
  if (composed) return;
  composed = true;
  settle();
}

/**
 * Keeps the Stage 'pending' until `promise` settles, however many frames it
 * has drawn by then.
 *
 * For work that has to be finished before the canvas is worth showing: the
 * particle body compiles its programs and uploads its first textures under the
 * intro, and the intro should not lift on a frame that drew none of it. Call
 * it when the work starts, from a mount effect, so the hold is in place before
 * the first frame. A promise that rejects releases the hold like one that
 * resolves: a failed warm-up must not leave the page waiting. A hold taken
 * once the Stage is already 'ready' changes nothing.
 */
export function holdStageReady(promise: Promise<unknown>): void {
  const mine = life;
  holds += 1;
  const release = () => {
    if (mine !== life) return;
    holds -= 1;
    settle();
  };
  promise.then(release, release);
}

/**
 * The Stage has broken. Says so once in the console, as a warning rather than
 * an error because the page is still whole without it, and marks the status
 * 'failed', which makes StageMount take the canvas down.
 */
export function failStage(what: string, error?: unknown): void {
  if (!warned) {
    warned = true;
    console.warn(`[stage] ${what}; the page continues without the WebGL stage.`, error);
  }
  setStageStatus('failed');
}
