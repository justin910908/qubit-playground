/** Time-based helpers without any DOM dependency of their own (tested in tests/platform.test.ts). */

/** The clock an animation runs on; the browser version is in ui/hooks.ts, tests pass a fake one. */
export interface TweenClock {
  now(): number;
  /** Schedule one callback for the next frame; returns an id for `cancel`. */
  request(cb: (now: number) => void): number;
  cancel(id: number): void;
  /** True when the user asked for reduced motion: animations jump straight to the end. */
  reducedMotion(): boolean;
}

/**
 * Starter function for a time-based animation, plus controls.
 *
 *   tween(durationMs, frame, done?)   `frame` receives progress 0 → 1; `done` runs once, after the
 *                                     last frame, only if the animation ran to its end (or was
 *                                     finished with `finish()`).
 *   tween.cancel()                    stop now; no further `frame`, and `done` is NOT called.
 *   tween.finish()                    jump to the end now: `frame(1)`, then `done`.
 *   tween.isRunning()
 *
 * Starting a new animation cancels the one that is running (its `done` is not called). So `done`
 * must never be the only place where state is committed: commit the new state first, then animate
 * only what is drawn.
 */
export interface Tween {
  (durationMs: number, frame: (t: number) => void, done?: () => void): void;
  cancel(): void;
  finish(): void;
  isRunning(): boolean;
}

export function createTween(clock: TweenClock): Tween {
  let handle = 0;
  let active: { frame: (t: number) => void; done: (() => void) | undefined } | null = null;

  const cancel = (): void => {
    if (active) clock.cancel(handle);
    active = null;
  };
  const start = (durationMs: number, frame: (t: number) => void, done?: () => void): void => {
    cancel();
    if (clock.reducedMotion() || !(durationMs > 0)) {
      frame(1);
      done?.();
      return;
    }
    const job = { frame, done };
    active = job;
    const t0 = clock.now();
    const step = (now: number): void => {
      if (active !== job) return; // cancelled, but the frame callback still fired
      const t = Math.min(1, Math.max(0, (now - t0) / durationMs));
      frame(t);
      if (active !== job) return; // frame() itself cancelled or restarted the animation
      if (t < 1) handle = clock.request(step);
      else {
        active = null;
        done?.();
      }
    };
    handle = clock.request(step);
  };
  const finish = (): void => {
    const job = active;
    if (!job) return;
    cancel();
    job.frame(1);
    job.done?.();
  };
  return Object.assign(start, { cancel, finish, isRunning: (): boolean => active !== null });
}

/** A call that is delayed and replaced by later calls; `flush` runs the pending one now. */
export interface Debounced<A> {
  schedule(arg: A): void;
  /** Drop the pending call. */
  cancel(): void;
  /** Run the pending call now (no-op when nothing is pending). */
  flush(): void;
  pending(): boolean;
}

export function createDebounced<A>(fn: (arg: A) => void, delayMs: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: { arg: A } | null = null;
  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    waiting = null;
  };
  const flush = (): void => {
    const w = waiting;
    cancel();
    if (w) fn(w.arg);
  };
  return {
    schedule(arg: A): void {
      cancel();
      waiting = { arg };
      timer = setTimeout(flush, delayMs);
    },
    cancel,
    flush,
    pending: (): boolean => waiting !== null,
  };
}
